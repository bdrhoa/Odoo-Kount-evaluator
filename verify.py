"""Compare traced source against the image without importing or executing Odoo."""
from pathlib import Path
import subprocess as s, sys, json, hashlib

app = Path(sys.argv[1])
base = app / "upstream/odoo/addons"
image = (
    "odoo:19.0@sha256:bbd1adfd309c51fe0f37bb5393cd7af7daf4b0618abffefea7809659a33d73a0"
)
assert (app / "upstream/image").read_text().strip() == image
mods = "payment payment_custom payment_demo sale account_payment website_sale website_sale_stock delivery sale_stock stock".split()
script = """from pathlib import Path
import hashlib,json,sys
root=Path('/usr/lib/python3/dist-packages/odoo/addons')
print(json.dumps({str(f.relative_to(root)):hashlib.sha256(f.read_bytes()).hexdigest() for m in sys.argv[1:] for f in (root/m).rglob('*') if f.is_file() and f.suffix in ('.js','.py','.xml')}))"""
files = json.loads(
    s.check_output(
        [
            "docker",
            "run",
            "--pull",
            "never",
            "--rm",
            "--network",
            "none",
            "--entrypoint",
            "python3",
            image,
            "-c",
            script,
            *mods,
        ]
    )
)
assert files
for path, digest in files.items():
    if hashlib.sha256((base / path).read_bytes()).hexdigest() != digest:
        raise ValueError(path)
for name in ["profile.json", "alternative.json"]:
    for w in json.load(open(name))["workflows"]:
        for src in w["evidence"].values():
            assert src["locator"] in (app / src["path"]).read_text()
print(json.dumps(dict(image=image, verified=len(files), modules=mods)))
