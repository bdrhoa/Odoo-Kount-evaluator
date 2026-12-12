def sql(query):
 return json.loads(dc('exec','-T','db','psql','-XAt','-v','ON_ERROR_STOP=1','-U','odoo','-d','reference','-c','select row_to_json(q) from ('+query+') q',text=True,capture_output=True).stdout)
def snapshot():
 return sql("""select (select count(*) from payment_transaction) transactions,
 (select count(*) from stock_picking) pickings,
 (select json_agg(json_build_array(code,state,capture_manually,allow_express_checkout,allow_tokenization)) from payment_provider where state!='disabled') providers,
 (select count(*) from ir_module_module where state='installed' and name ilike '%kount%') modules,
 (select count(*) from ir_config_parameter where key ilike '%kount%') settings,
 (select count(*) from ir_cron where active and cron_name ilike '%kount%') jobs""")
before=snapshot()
print(before,flush=True)
sessions=[json.loads(x) for x in run('node',str(root/'browser.mjs'),text=True,stdout=s.PIPE).stdout.splitlines()]
ids=','.join(str(int(x['line'])) for x in sessions)
def orders():
 return sql(f"""select json_agg(json_build_array(l.id,o.id,o.state,o.amount_total) order by l.id) carts
 from sale_order_line l join sale_order o on o.id=l.order_id where l.id in ({ids})""")['carts']
after=snapshot()
carts=orders()
dc('restart','web')
dc('up','--pull','never','-d','--wait','web')
result=dict(project=project,revision=rev,before=before,after=after,sessions=sessions,carts=carts,restart=orders(),final=snapshot())
print(result,flush=True)
with open(root/(project+'.json'),'x') as out:json.dump(result,out,indent=2)
