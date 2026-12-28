# Estalon: a company with its own Shopify store (Desk #1179, migration 215), in a real browser against a stand-in server. Orca beside it must read as before.
# Run: python3 checks/check_estalon_own_site.py [folder for pictures]
import asyncio, http.server, threading, functools, sys, os, re
from playwright.async_api import async_playwright
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = sys.argv[1] if len(sys.argv) > 1 else None
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8767), functools.partial(H, directory=R)); threading.Thread(target=srv.serve_forever, daemon=True).start()
STUB = r'''
const CO=[{wid:'orca',name:'Orca',covers:[],review:0,batches:1},{wid:'desic',name:'DESIC',covers:[],review:2,batches:6}];
const user={id:'u1',email:'z@x'}, session={user,access_token:'t'};
const im=(run,slot,state)=>({run,slot,url:'/estalon/icon-512.png',status:state==='review'?'review':'approved',file:run,v:1,pos:run,state,changes_left:5});
const it=(id,code,images)=>({id,n:1,code,status:'generating',details:{},styles:['hero'],photos:[],planned:images.length,making:0,redoing:0,deleted:[],images});
const b=(id,code,images)=>({id,key:'k'+id,created_at:'2026-12-28T1'+(id%10)+':00:00Z',status:'review',channel:'store',items:[it(id*10,code,images)]});
const go=['sending','sending'],ok=['delivered','delivered']; const ims=(n,s)=>s.map((x,i)=>im(n+i,i?'worn':'main',x));
const D=[b(11,'DS-WAIT',ims(1,['review','sending'])),b(12,'DS-GOING',ims(3,go)),b(13,'DS-DRAFT',ims(5,ok)),b(14,'DS-PRICE',ims(7,ok)),b(15,'DS-LIVE',ims(9,ok)),b(16,'DS-TAKEN',ims(11,go))];
const O=[b(1,'2612199',ims(21,ok))];
const site=()=>({name:'DESIC website',draft:!window.LIVE,ready:!window.NOKEY,items:{110:{},120:{},130:{state:'draft',price:'84',url:'https://admin.shopify.com/store/x/products/1'},140:{state:'draft',why:'add the price, add the sizes',url:'https://admin.shopify.com/store/x/products/2'},
 150:{state:'live',price:'79',url:'https://desic.example/products/a'},160:{state:'problem',why:'the code DS-TAKEN is already on the website ("Track Set"). Nothing was changed there. Use another code, or remove that product first'}}});
const api={
 v2_estalon_companies:()=>({home:'orca',admin:true,group:'Orca',companies:CO}),
 v2_estalon_dest_info:()=>({wa:null,wa_target:null,last:'store',numbers:[]}),
 v2_estalon_batches:(a,co)=>({wid:co,store:co,cap:null,batches:co==='orca'?O:D}),
 v2_estalon_shop:(a,co)=>co==='orca'?({live:true,approve:true,name:'Orca website',items:{10:{state:'live',price:49,stock:216,url:'https://orcafashion.com/products/x'}}}):({live:false,fixed:true,site:site()}),
 v2_estalon_links:()=>({products:[]}), v2_estalon_colours:()=>({products:[]}), v2_estalon_cats:()=>null, v2_estalon_add_item:()=>({ok:true,batch:3,n:1}),
};
function rpc(fn,args){let co='orca';const q={setHeader(k,v){co=v||co;return q},then(a,b){return new Promise(r=>setTimeout(r,20)).then(()=>{try{return {data:api[fn]?api[fn](args||{},co):null,error:null}}catch(e){return {data:null,error:e}}}).then(a,b)}};return q;}
const role={wid:'orca',role:'wholesaler',wholesaler_name:'Orca'};
const from=()=>{const q=new Proxy(function(){},{get:(t,k)=>k==='then'?(a,b)=>Promise.resolve({data:role,error:null}).then(a,b):()=>q});return q;};
window.supabase={createClient:()=>({rpc,from,schema:()=>({rpc,from}),auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}}),onAuthStateChange:(f)=>{setTimeout(()=>f('INITIAL_SESSION',session),10);return{data:{subscription:{unsubscribe(){}}}}},signOut:async()=>({})}})};
'''
ok, bad = 0, []
def chk(n, c, got=''):
    global ok
    if c: ok += 1
    else: bad.append(f'{n} {got}')
async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path='/usr/bin/google-chrome')
        for w, flags in ((320, ''), (390, ''), (1440, ''), (391, 'window.NOKEY=1;'), (392, 'window.LIVE=1;')):
            ctx = await br.new_context(viewport={'width': w, 'height': 844}, service_workers='block'); p = await ctx.new_page(); errs = []
            p.on('pageerror', lambda e: errs.append(str(e)))
            await p.route('**/supabase-js.umd.js', lambda r: r.fulfill(content_type='text/javascript', body=flags + STUB))
            await p.route('https://**', lambda r: r.fulfill(status=200, content_type='application/json', body='null'))
            shot = lambda n: p.screenshot(path=f'{OUT}/{w}-{n}.png') if OUT and w in (390, 391) else asyncio.sleep(0)
            async def wide(n): chk(f'{w} {n}: nothing sticks out', await p.evaluate('document.documentElement.scrollWidth<=innerWidth'))
            async def at(i):
                await p.evaluate(f'location.hash="#/b/{i}"'); await p.wait_for_timeout(300); await wide(f'batch {i}'); await shot(f'b{i}'); return re.sub(r'\s+', ' ', await p.inner_text('#app'))
            await p.goto('http://127.0.0.1:8767/estalon/'); await p.wait_for_timeout(700)
            await p.get_by_text('Orca', exact=True).first.click(); await p.wait_for_timeout(600)
            t = await at(1); chk(f'{w} Orca as before', 'Live · $49 · 216 in stock' in t and 'Orca website' in t and 'DESIC' not in t and 'Live on the website' in t, t)
            await p.evaluate('location.hash="#/companies"'); await p.wait_for_timeout(300); await p.get_by_text('DESIC', exact=True).first.click(); await p.wait_for_timeout(700)
            nokey, live = 'NOKEY' in flags, 'LIVE' in flags
            t = await at(11); chk(f'{w} waits for the other image', '1 to review' in t and 'Going to DESIC website' in t and 'once none of its images are waiting' in t and ('as a draft once' in t) != live and 'Orca' not in t, t); chk(f'{w} approved one says approved', 'Approved' in t or 'approved' in t, t)
            t = await at(12); chk(f'{w} on its way', ('Waiting for the website to be connected' if nokey else 'Going onto the website') in t, t)
            t = await at(13); chk(f'{w} draft', 'Draft on the website · $84' in t and 'Open' in t and 'All approved' in t and 'All in your store' not in t, t)
            t = await at(14); chk(f'{w} says what is missing', 'Draft on the website: add the price, add the sizes' in t, t)
            t = await at(15); chk(f'{w} live', 'Live · $79' in t, t)
            t = await at(16); chk(f'{w} code taken', 'is already on the website ("Track Set")' in t, t)
            await p.evaluate('location.hash="#/"'); await p.wait_for_timeout(250); await wide('home'); await shot('home')
            await p.get_by_text('Create new batch').click(); await p.wait_for_timeout(300); t = await p.inner_text('#app')
            chk(f'{w} where to', 'DESIC website' in t and ('put on the website as a draft' in t) != live and 'My store' not in t, t); await shot('dest')
            await p.get_by_text('Continue', exact=True).click(); await p.wait_for_timeout(400); t = await p.inner_text('#app')
            tl = t.lower(); chk(f'{w} form asks price and sizes', 'price on the website' in tl and 'what a customer pays on the desic website' in tl and 'sizes' in tl and 'wholesale price' not in tl and '7-digit' not in tl, t); await wide('form')
            await p.get_by_text('Price on the website').scroll_into_view_if_needed(); await shot('form')
            # a batch of DESIC for Drive is not about the website
            await p.evaluate('location.hash="#/companies"'); await p.wait_for_timeout(200); await p.get_by_text('Orca', exact=True).first.click(); await p.wait_for_timeout(500)
            await p.get_by_text('Create new batch').click(); await p.wait_for_timeout(300); t = await p.inner_text('#app'); chk(f'{w} back in Orca', 'Orca website' in t and 'with the price, sizes and stock from your system' in t and 'DESIC website' not in t, t)
            await p.get_by_text('Continue', exact=True).click(); await p.wait_for_timeout(400); t = await p.inner_text('#app'); chk(f'{w} Orca form as before', '7-digit item code' in t and 'price on the website' not in t.lower(), t)
            chk(f'{w} no errors', not errs, errs); await ctx.close()
        await br.close()
    print(ok, 'ok'); [print('BAD', b[:700]) for b in bad]; sys.exit(1 if bad else 0)
asyncio.run(main())
