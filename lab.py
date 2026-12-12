import signal

signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
import subprocess as s, tempfile, os, secrets, re, json, pathlib, sys

P = pathlib.Path
root = P(__file__).resolve().parent
app = P(sys.argv[1]).resolve()


def git(*args):
    return s.check_output(
        ["git", "--no-optional-locks", *args], cwd=app, text=True
    ).strip()


rev = git("rev-parse", "HEAD")
extra_modules = sys.argv[2:]
for mod in extra_modules:
    if (
        not re.fullmatch("[a-zA-Z][a-zA-Z0-9_]*", mod)
        or not (app / "addons" / mod / "__manifest__.py").is_file()
    ):
        raise ValueError("review module name")

assert not git("status", "--porcelain")
os.umask(0o077)
project = "audit" + secrets.token_hex(8)
with tempfile.TemporaryDirectory(prefix=project) as d:
    env = {k: os.environ[k] for k in ["PATH", "HOME", "TMPDIR"] if k in os.environ}
    for key in ["DB_PASSWORD", "ADMIN_PASSWORD", "SHOPPER_PASSWORD"]:
        env[key] = secrets.token_hex(20)

    def run(*args, **kw):
        return s.run(args, cwd=d, env=env, check=True, timeout=360, **kw)

    def dc(*args, **kw):
        return run("docker", "compose", "-p", project, *args, **kw)

    run(
        "tar",
        "xf",
        "-",
        input=s.check_output(
            [
                "git",
                "archive",
                rev,
                "addons",
                "scripts",
                "config",
                "docker-compose.yml",
            ],
            cwd=app,
        ),
    )
    for folder in ("addons", "scripts", "config"):
        for f in [P(d) / folder, *(P(d) / folder).rglob("*")]:
            if f.is_symlink():
                raise ValueError("review symlink")
            f.chmod(0o755 if f.is_dir() else 0o644)
    file = P(d) / "docker-compose.yml"
    assert (
        git("rev-parse", "HEAD:docker-compose.yml")
        == "5d5ee5f894c3eab92544e27e0909df843701adea"
    )
    content = file.read_text()
    image = re.search("image: (odoo:.*)", content)[1]
    content = content.replace(
        "    ports:" + chr(10) + '      - "127.0.0.1:${PORT:-8069}:8069"', ""
    )
    extra = f"""
  relay:
    image: {image}
    networks: [default, ingress]
    entrypoint: ["python3","-c",{json.dumps((root/'relay.py').read_text())}]
    ports: ["127.0.0.1::8069"]
"""
    file.write_text(
        content.replace("\nvolumes:", extra + "\nvolumes:")
        + "\nnetworks:\n  ingress: {}\n  default:\n    internal: true\n"
    )
    print(project, rev, flush=True)
    try:
        dc("up", "--pull", "never", "-d", "--wait", "db")

        def web(*a, **kw):
            dc("run", "--pull", "never", "--rm", "-T", "web", "odoo", *a, **kw)

        web(
            "-d",
            "reference",
            "--stop-after-init",
            "--without-demo",
            "-i",
            "website_sale_stock,sale_management,payment_demo,delivery,auth_signup,l10n_us"
            + "".join("," + m for m in extra_modules),
            "--log-level=error",
        )
        web(
            "shell",
            "-d",
            "reference",
            "--no-http",
            "--log-level=error",
            input=(P(d) / "scripts/seed.py").read_bytes(),
        )
        dc("up", "--pull", "never", "-d", "--wait", "web", "relay")
        addr = dc(
            "port", "relay", "8069", capture_output=True, text=True
        ).stdout.strip()
        assert re.fullmatch(r"127\.0\.0\.1:\d+", addr)
        env["BASE"] = "http://" + addr

        print(addr, flush=True)

        def sql(query):
            return json.loads(
                dc(
                    "exec",
                    "-T",
                    "db",
                    "psql",
                    "-XAt",
                    "-v",
                    "ON_ERROR_STOP=1",
                    "-U",
                    "odoo",
                    "-d",
                    "reference",
                    "-c",
                    "select row_to_json(q) from (" + query + ") q",
                    text=True,
                    capture_output=True,
                ).stdout
            )

        def snapshot():
            return sql(
                """select (select count(*) from delivery_carrier where active and allow_cash_on_delivery) codCarriers,
 (select json_agg(json_build_array(code,custom_mode,is_published) order by code) from payment_provider where state!='disabled') modes,
 (select count(*) from payment_transaction) transactions,
   (select count(*) from stock_picking) pickings,
   (select json_agg(json_build_array(code,state,capture_manually,allow_express_checkout,allow_tokenization) order by code) from payment_provider where state!='disabled') providers,
   (select count(*) from ir_module_module where state='installed' and name ilike '%kount%') modules,
   (select count(*) from ir_config_parameter where key ilike '%kount%') settings,
   (select count(*) from ir_cron where active and cron_name ilike '%kount%') jobs"""
            )

        before = snapshot()
        print(before, flush=True)
        sessions = [
            json.loads(x)
            for x in run(
                "node", str(root / "browser.mjs"), text=True, stdout=s.PIPE
            ).stdout.splitlines()
        ]
        ids = ",".join(str(int(x["line"])) for x in sessions)

        def orders():
            return sql(
                f"""select json_agg(json_build_array(l.id,o.id,o.state,o.amount_total) order by l.id) carts
   from sale_order_line l join sale_order o on o.id=l.order_id where l.id in ({ids})"""
            )["carts"]

        after = snapshot()
        carts = orders()
        dc("restart", "web")
        dc("up", "--pull", "never", "-d", "--wait", "web")
        installed = sql(
            "select array_agg(name order by name) names from ir_module_module where state='installed'"
        )["names"]
        if not set(extra_modules) <= set(installed):
            raise ValueError("module not installed")
        for mod in installed:
            if not re.fullmatch("[a-zA-Z0-9_]+", mod):
                raise ValueError()
        script = "from pathlib import Path\nimport hashlib,sys,json\nbase=Path('/usr/lib/python3/dist-packages/odoo/addons')\nfiles=[p for folder in [base,Path('/mnt/extra-addons')] for m in sys.argv[1:] for p in (folder/m).rglob('*') if p.suffix in ('.py','.xml','.js') and p.is_file()]\nprint(json.dumps({str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in files if b'kount' in p.read_bytes().lower()}))"
        matches = json.loads(
            dc(
                "exec",
                "-T",
                "web",
                "python3",
                "-c",
                script,
                *installed,
                capture_output=True,
                text=True,
            ).stdout
        )
        evidence = {}
        for name, pattern in dict(
            environment="KOUNT_ENVIRONMENT|login-uat.equifax|api-sandbox.kount",
            reviewer="webhook|rsa.pss",
            retry="KOUNT_MAX_RETRIES|KOUNT_FALLBACK_DECISION",
            recovery="ir.cron|reconcil",
            collector="kount|deviceSession",
            gate="button_validate|_action_confirm|_check_amount_and_confirm_order",
        ).items():
            evidence[name] = [
                str(p.relative_to(d))
                for p in (P(d) / "addons").rglob("*")
                if p.suffix in (".js", ".py", ".xml", ".ts")
                and re.search(pattern, p.read_text(errors="ignore"), re.I)
            ]
        result = dict(
            signals=evidence,
            installed=installed,
            matches=matches,
            branch=git("branch", "--show-current"),
            project=project,
            revision=rev,
            before=before,
            after=after,
            sessions=sessions,
            carts=carts,
            restart=orders(),
            final=snapshot(),
        )
        if git("rev-parse", "HEAD") != rev or git("status", "--porcelain"):
            raise ValueError("checkout changed")
        print(project + ".json", flush=True)
        with open(root / (project + ".json"), "x") as out:
            json.dump(result, out, indent=2)
    finally:
        dc("down", "-v", "--remove-orphans")
