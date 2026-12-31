# Estalon: editing an item's code, category and note (migration 220), in a real browser against a stand-in server that behaves like the real one.
# Run: python3 checks/check_estalon_edit_item_screens.py [folder for pictures]
import asyncio, http.server, threading, functools, sys, os, re
from playwright.async_api import async_playwright
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = sys.argv[1] if len(sys.argv) > 1 else None
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8771), functools.partial(H, directory=R)); threading.Thread(target=srv.serve_forever, daemon=True).start()
STUB = r'''
const pic=(c,bg)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200" viewBox="0 0 90 120"><rect width="90" height="120" fill="${bg||'#ececef'}"/><path d="M32 28c4 6 22 6 26 0l16 9 7 32-9 3-6-17v45H24V55l-6 17-9-3 7-32z" fill="${c}"/><path d="M34 27c1 12 21 12 22 0" fill="none" stroke="#0003" stroke-width="2"/></svg>`);
const CO=[{wid:'orca',name:'Orca',covers:[],review:0,batches:1},{wid:'shop',name:'My Shop',covers:[],review:0,batches:1},{wid:'sq',name:'Square',covers:[],review:0,batches:1}];
const user={id:'u1',email:'z@x'}, session={user,access_token:'t'};
const im=(run,slot,state,c)=>({run,slot,url:pic(c),status:'approved',file:run,v:1,pos:run,state,changes_left:5});
const it=(id,code,images)=>({id,n:1,code,status:'generating',details:{},styles:['hero'],photos:[],planned:images.length,making:0,redoing:0,deleted:[],images});
const b=(id,ch,items)=>({id,key:'k'+id,created_at:'2026-12-28T10:00:00Z',status:'review',channel:ch,wa:'9613000000',items});
const D={orca:[b(4,'store',[it(40,'2612199',[im(41,'main','delivered','#3c4a5e')])]),b(1,'store',[it(10,'2612199',[im(1,'main','delivered','#3c4a5e'),im(2,'worn','delivered','#6d5443'),im(3,'closeup','delivered','#8a8f98'),im(4,'colour','delivered','#7a1f2b')]),it(11,'2612200',[im(5,'main','review','#2f5d50'),im(6,'worn','sending','#444')]),{...it(12,'9999991',[]),status:'failed',error:'code_not_found'},{...it(13,'2609326',[im(7,'main','delivered','#955')])}])],
 shop:[b(2,'store',[it(20,'HD-20',[im(21,'main','delivered','#3c4a5e')])])], sq:[b(3,'whatsapp',[it(30,'SQ-30',[im(31,'hero','delivered','#222'),im(32,'closeup','approved','#555')])])]};
window.CALLS=[]; let next=100;
const find=(run)=>{for(const l of Object.values(D))for(const x of l)for(const i of x.items)for(const m of i.images)if(m.run===run)return[m,i,x]};
window.READY=()=>{for(const l of Object.values(D))for(const x of l)for(const i of x.items){i.images=i.images.map(m=>m.state!=='redoing'?m:{...m,run:next++,url:pic('#1c7a5a'),state:'review',status:'review',v:m.v+1,note:null,changes_left:4});i.redoing=0;}};
const OFF={}, all=(co)=>D[co].flatMap(x=>x.items);
const api={
 v2_estalon_companies:()=>({home:'orca',admin:true,group:'G',companies:CO}), v2_estalon_dest_info:()=>({wa:null,last:'store',numbers:[]}),
 v2_estalon_batches:(a,co)=>JSON.parse(JSON.stringify({wid:co,store:co,cap:null,batches:D[co].map(x=>({...x,items:x.items.filter(i=>!OFF[i.id])})).filter(x=>x.items.length),archived:all(co).filter(i=>OFF[i.id]).map(i=>({id:i.id,code:i.code,url:i.images[0].url,at:'2026-12-30T10:00:00Z'}))})),
 v2_estalon_shop:(a,co)=>co==='orca'?({live:true,approve:true,name:'Orca website',items:{40:{state:'live',price:49,stock:216},10:{state:'live',price:49,stock:216,url:'https://orcafashion.com/products/x'},11:{state:'found'},12:{state:'problem',why:"this code is not in Orca's system"},13:{state:'hidden',why:'the same code is on 4 items here'}}}):({live:false,fixed:false}),
 v2_estalon_links:(a,co)=>({products:co==='orca'?[{code:'2612199',at:'2026-12-28T10:00:00Z',links:[{id:1,place:'website',url:'https://orcafashion.com/products/shirt-2612199',live:true}].concat(window.SOCIAL?[{id:2,place:'instagram',url:'https://instagram.com/p/abc',live:true,hand:true}]:[])}]:[]}), v2_estalon_colours:()=>({products:[]}), v2_estalon_cats:()=>null,
 v2_estalon_ask_change:(a)=>{const[m,i]=find(a.p_run);if(window.BUSY)throw{message:'on_its_way'};if(m.state==='delivered'||m.state==='approved'||m.state==='sending')m.old={run:m.run,url:m.url,live:m.state==='delivered',was:{...m}};m.state='redoing';m.status='changes';m.note=a.p_text;i.redoing=1;return{ok:true}},
 v2_estalon_review:(a)=>{for(const r of a.p_runs){const[m,,x]=find(r);m.state=x.channel==='store'?'delivered':'approved';m.status='approved';m.old=null}return{ok:true,approved:a.p_runs.length}},
 v2_estalon_item_off:(a)=>{if(window.BUSY)throw{message:window.BUSY};const co=Object.keys(D).find(c=>all(c).some(i=>i.id===a.p_item)),me=all(co).find(i=>i.id===a.p_item);if(a.p_mode==='hidden'){all(co).filter(i=>i.code===me.code).forEach(i=>i.off=true);return{ok:true,items:[me.id],site:'off'}}
  const l=all(co).filter(i=>i.id===me.id||(a.p_all&&i.code===me.code));l.forEach(i=>OFF[i.id]=co);return{ok:true,items:l.map(i=>i.id),site:all(co).some(i=>i.code===me.code&&!OFF[i.id])?'kept':'off'}},
 v2_estalon_item_on:(a)=>{for(const id of a.p_items){if(OFF[id])delete OFF[id];else for(const c in D){const me=all(c).find(i=>i.id===id);if(me)all(c).filter(i=>i.code===me.code).forEach(i=>i.off=false)}}return{ok:true,back:a.p_items.length,site:'on'}},
 v2_estalon_item_edit:(a)=>{const i=all('orca').find(z=>z.id===a.p_item);if(a.p.code==='2612199'&&i.code!=='2612199'&&!a.p.sure)throw{message:'code_used'};const moved=i.code!==a.p.code;i.code=a.p.code;if(i.status==='failed'){i.status='queued';i.error=null;return{ok:true,code:i.code,did:'queued'}}if(moved){i.details={recode:{}};return{ok:true,code:i.code,did:'reprint'}}return{ok:true,code:i.code,did:'saved'}},
 v2_estalon_keep_old:(a)=>{const[m,i]=find(a.p_run);const w=m.old.was;i.images=i.images.map(z=>z===m?{...w,old:null}:z);return{ok:true}},
};
function rpc(fn,args){let co='orca';const q={setHeader(k,v){co=v||co;return q},then(a,c){window.CALLS.push([fn,args]);return new Promise(r=>setTimeout(r,20)).then(()=>{try{return {data:api[fn]?api[fn](args||{},co):null,error:null}}catch(e){return {data:null,error:e}}}).then(a,c)}};return q;}
const from=()=>{const q=new Proxy(function(){},{get:(t,k)=>k==='then'?(a,c)=>Promise.resolve({data:{wid:'orca',role:'wholesaler',wholesaler_name:'Orca'},error:null}).then(a,c):()=>q});return q;};
window.supabase={createClient:()=>({rpc,from,schema:()=>({rpc,from}),auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}}),onAuthStateChange:(f)=>{setTimeout(()=>f('INITIAL_SESSION',session),10);return{data:{subscription:{unsubscribe(){}}}}},signOut:async()=>({})}})};
'''
ok, bad = 0, []
def chk(n, c, got=''):
    global ok
    if c: ok += 1
    else: bad.append(f'{n}  <<{str(got)[:300]}>>')
async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch()
        for w in (320, 390, 1280):
            ctx = await br.new_context(viewport={'width': w, 'height': 844}, service_workers='block', device_scale_factor=2 if w == 390 else 1); p = await ctx.new_page(); errs = []
            p.on('pageerror', lambda e: errs.append(str(e)))
            await p.route('**/supabase-js.umd.js', lambda r: r.fulfill(content_type='text/javascript', body=STUB))
            await p.route('https://**', lambda r: r.fulfill(status=200, content_type='application/json', body='null'))
            async def shot(n):
                await p.wait_for_timeout(350)
                if OUT and w == 390: await p.screenshot(path=f'{OUT}/{n}.png')
                chk(f'{w} {n}: nothing sticks out', await p.evaluate('document.documentElement.scrollWidth<=innerWidth'))
                o = await p.evaluate("""[...document.querySelectorAll('.it-btn, .it-remove, .rm-pick, .sheet .btn')].filter(e=>e.offsetParent&&(e.scrollWidth>e.clientWidth+1||e.getBoundingClientRect().right>innerWidth+1)).map(e=>e.textContent)"""); chk(f'{w} {n}: every button fits', not o, o)
            txt = lambda q='body': p.inner_text(q)
            last = lambda fn: p.evaluate(f'CALLS.filter(c=>c[0]==="{fn}").at(-1)?.[1]')
            btn = lambda n, **k: p.get_by_role('button', name=n, **k)
            async def at(i): await p.evaluate(f'location.hash="#/b/{i}"'); await p.wait_for_timeout(450)
            async def undo(): await p.locator('#toast').get_by_role('button', name='Undo').click(); await p.wait_for_timeout(450)
            await p.goto('http://127.0.0.1:8771/estalon/'); await p.wait_for_timeout(700); await p.get_by_text('Orca', exact=True).first.click(); await p.wait_for_timeout(500); await at(1)
            card = lambda k: p.locator('.detail-item').nth(k)
            t = await card(2).inner_text(); chk(f'{w} unknown code says so', 'No images made' in t and 'Fix the code' in t, t)
            t = await card(3).inner_text(); chk(f'{w} hidden one can be fixed', 'Fix the code' in t and 'same code is on 4' in t, t)
            chk(f'{w} a good one: only Edit', 'Fix the code' not in await card(0).inner_text() and await btn('Edit 2612199').count() == 1)
            await card(2).scroll_into_view_if_needed(); await shot('1-batch')
            await card(2).get_by_role('button', name='Fix the code').click(); await shot('2-sheet'); t = await txt('.sheet'); chk(f'{w} sheet', all(x in t for x in ('Item code', 'Category', 'Additional info', 'Save and make the images')), t)
            code = p.get_by_label('Item code'); await code.fill(''); await btn('Save and make the images').click(); chk(f'{w} empty code', 'Type the code first' in await txt('.sheet'))
            await code.fill('2612199'); await btn('Save and make the images').click(); await p.wait_for_timeout(200); t = await txt('.sheet'); chk(f'{w} used code warns', 'already has this code' in t and 'Use this code anyway' in t, t); await shot('3-used')
            await code.fill('2612345'); await btn('Save and make the images').click(); await p.wait_for_timeout(500)
            chk(f'{w} sent', await last('v2_estalon_item_edit') == {'p_item': 12, 'p': {'code': '2612345', 'note': ''}}, await last('v2_estalon_item_edit')); chk(f'{w} back in the queue', 'back in the queue' in await txt('#toast')); t = await card(2).inner_text(); chk(f'{w} working on it', '2612345' in t and 'Fix the code' not in t, t)
            await card(3).get_by_role('button', name='Fix the code').click(); await code.fill('2609327'); chk(f'{w} images stay', 'The images stay' in await txt('.sheet')); await btn('Save', exact=True).click(); await p.wait_for_timeout(500); t = await card(3).inner_text(); chk(f'{w} printing', 'Printing the new code' in t and 'Edit' not in t.split('\n'), t); await shot('4-printing')
            chk(f'{w} no errors', not errs, errs); await ctx.close()
        await br.close()
asyncio.run(main()); print(ok, 'good,', len(bad), 'bad'); [print('BAD', x) for x in bad]; sys.exit(1 if bad else 0)
