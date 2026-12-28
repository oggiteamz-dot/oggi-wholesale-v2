# Estalon: published links (Desk #1106) and plus size (Desk #1107), in a real browser against a stand-in server. Run: python3 checks/check_estalon_links_and_body.py [folder for pictures]
import asyncio, http.server, threading, functools, sys, os
from playwright.async_api import async_playwright
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = sys.argv[1] if len(sys.argv) > 1 else None
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8766), functools.partial(H, directory=R)); threading.Thread(target=srv.serve_forever, daemon=True).start()
STUB = r'''
const CO=[{wid:'orca',name:'Orca',covers:[],review:1,batches:2},{wid:'desic',name:'DESIC',covers:[],review:0,batches:0}];
window.CALLS=[]; const user={id:'u1',email:'z@x'}, session={user,access_token:'t'};
const im=(run,slot,state)=>({run,slot,url:'/estalon/icon-512.png',status:state==='review'?'review':'approved',file:run,v:1,pos:run,state,changes_left:5});
const B=[{id:2,key:'k2',created_at:'2026-12-24T10:00:00Z',status:'review',channel:'social',items:[{id:22,n:1,code:'2611555',status:'review',details:{},styles:['hero'],photos:[],planned:1,making:0,redoing:0,deleted:[],images:[im(5,'worn','delivered')]}]},
 {id:1,key:'k1',created_at:'2026-12-20T10:00:00Z',status:'review',channel:'store',items:[{id:11,n:1,code:'2612199',status:'review',details:{},styles:['hero'],photos:[],planned:2,making:0,redoing:0,deleted:[],images:[im(1,'main','delivered'),im(2,'worn','delivered')]}]}];
let id=10; const L={orca:[{code:'2611555',at:'2026-12-24T10:00:00Z',item:22,batch:2,photo:'/estalon/icon-192.png',links:[]},
 {code:'2612199',at:'2026-12-22T10:00:00Z',item:11,batch:1,photo:'/estalon/icon-192.png',links:[{id:1,place:'website',url:'https://orcafashion.com/products/loafer-shoes-2612199',live:true,hand:false,by:'Estalon',at:'2026-12-22T10:00:00Z'}]},
 {code:'2610001',at:'2026-12-21T10:00:00Z',item:9,batch:1,photo:null,links:[{id:2,place:'website',url:'https://orcafashion.com/products/old-2610001',live:false,hand:false,by:'Estalon',at:'2026-12-21T10:00:00Z'}]}],desic:[]};
const api={
 v2_estalon_companies:()=>({home:'orca',admin:true,group:'Orca',companies:CO}),
 v2_estalon_dest_info:()=>({wa:null,wa_target:null,last:'store',numbers:[]}),
 v2_estalon_batches:(a,co)=>({wid:co,store:co,cap:null,batches:co==='orca'?B:[]}),
 v2_estalon_shop:(a,co)=>co==='orca'?({live:true,approve:true,name:'Orca website',items:{11:{state:'live',price:49,stock:216,url:L.orca[1].links[0].url}}}):({live:false}),
 v2_estalon_links:(a,co)=>({products:JSON.parse(JSON.stringify(L[co]))}),
 v2_estalon_link_add:(a,co)=>{if(!/\./.test(a.p_url))throw new Error('bad_link');const p=L[co].find(x=>x.code===a.p_code);const place=/instagram/.test(a.p_url)?'instagram':'other';p.links.push({id:++id,place,url:a.p_url,live:true,hand:true,by:'Zahed',at:'2026-12-24T12:00:00Z'});return {ok:true,place,url:a.p_url,again:false};},
 v2_estalon_link_remove:(a,co)=>{for(const p of L[co])p.links=p.links.filter(l=>l.id!==a.p_id);return {ok:true};},
 v2_estalon_colours:()=>({products:[]}), v2_estalon_cats:()=>null,
 v2_estalon_add_item:()=>({ok:true,batch:3,n:1}),
};
function rpc(fn,args){let co='orca';const q={setHeader(k,v){co=v||co;return q},then(a,b){return new Promise(r=>setTimeout(r,20)).then(()=>{CALLS.push([fn,args,co]);try{return {data:api[fn]?api[fn](args||{},co):null,error:null}}catch(e){return {data:null,error:e}}}).then(a,b)}};return q;}
const role={wid:'orca',role:'wholesaler',wholesaler_name:'Orca'};
const from=()=>{const q=new Proxy(function(){},{get:(t,k)=>k==='then'?(a,b)=>Promise.resolve({data:role,error:null}).then(a,b):()=>q});return q;};
window.supabase={createClient:()=>({rpc,from,schema:()=>({rpc,from}),auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}}),onAuthStateChange:(f)=>{setTimeout(()=>f('INITIAL_SESSION',session),10);return{data:{subscription:{unsubscribe(){}}}}},signOut:async()=>({})}})};
'''
ok, bad = 0, []
def chk(n, c):
    global ok
    if c: ok += 1
    else: bad.append(n)
async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path='/usr/bin/google-chrome')
        for w in (320, 390, 768, 1440):
            ctx = await br.new_context(viewport={'width': w, 'height': 844}, service_workers='block', permissions=['clipboard-read', 'clipboard-write'], accept_downloads=True); p = await ctx.new_page(); errs = []
            p.on('pageerror', lambda e: errs.append(str(e)))
            await p.route('**/supabase-js.umd.js', lambda r: r.fulfill(content_type='text/javascript', body=STUB))
            await p.route('https://**', lambda r: r.fulfill(status=200, content_type='application/json', body='null'))
            async def shot(n):
                if OUT and w == 390: await p.screenshot(path=f'{OUT}/{n}.png')
            async def wide(n): chk(f'{w} {n}: nothing sticks out', await p.evaluate('document.documentElement.scrollWidth<=innerWidth'))
            go = lambda x: p.evaluate(f'location.hash="{x}"')
            await p.goto('http://127.0.0.1:8766/estalon/'); await p.wait_for_timeout(700)
            await p.get_by_text('Orca', exact=True).first.click(); await p.wait_for_timeout(700)
            t = await p.inner_text('#app'); chk(f'{w} tile on home', 'Links' in t and '1 published link · 1 post without a link' in t); await wide('home'); await shot('home')
            await p.locator('.c-home', has_text='Links').click(); await p.wait_for_timeout(300)
            t = await p.inner_text('#app'); chk(f'{w} list', all(x in t for x in ('2612199', 'orcafashion.com/products/loafer', 'Hidden on the website now', 'No link yet 1', 'Website 2'))); await wide('links'); await shot('links')
            await p.locator('.l-prod', has_text='2612199').get_by_text('Copy', exact=True).click(); await p.wait_for_timeout(80)
            chk(f'{w} copy', await p.evaluate('navigator.clipboard.readText()') == 'https://orcafashion.com/products/loafer-shoes-2612199')
            await p.locator('.l-prod', has_text='2611555').get_by_text('Add post link').click(); await p.wait_for_timeout(100)
            await p.fill('.sheet input', 'hello'); await p.click('text=Save link'); await p.wait_for_timeout(100); chk(f'{w} not a link', "isn't a link" in await p.inner_text('.err-line'))
            await shot('add'); await p.fill('.sheet input', 'https://www.instagram.com/p/ABC123/'); await p.click('text=Save link'); await p.wait_for_timeout(250)
            t = await p.inner_text('#app'); chk(f'{w} added', 'instagram.com/p/ABC123' in t and 'Social media 1' in t and await p.locator('.scrim').count() == 0)
            await p.locator('.l-filters .chip', has_text='Social').click(); chk(f'{w} filter', await p.locator('.l-prod').count() == 1)
            await p.locator('.l-filters .chip', has_text='All').click(); await p.fill('input[type=search]', '2199'); chk(f'{w} search', await p.locator('.l-prod').count() == 1); await p.fill('input[type=search]', '')
            async with p.expect_download() as d: await p.click('text=Download list')
            csv = open(await (await d.value).path(), encoding='utf-8-sig').read(); chk(f'{w} list file', '"2612199","Website","https://orcafashion.com' in csv and '"Instagram"' in csv and 'old-2610001' not in csv)
            await p.click('[aria-label="Remove this link"]'); await p.click('.sheet >> text=Remove >> nth=1'); await p.wait_for_timeout(250); chk(f'{w} removed', 'ABC123' not in await p.inner_text('#app'))
            await go('#/b/1'); await p.wait_for_timeout(250); t = await p.inner_text('#app'); chk(f'{w} link in batch', 'orcafashion.com/products/loafer' in (await p.locator('.it-btn[href]').first.get_attribute('href')) and 'Copy link' in t and 'Add post link' not in t); await wide('batch'); await shot('batch')
            await go('#/b/2'); await p.wait_for_timeout(250); chk(f'{w} social batch asks', 'Add post link' in await p.inner_text('#app')); await shot('social')
            # plus size
            await go('#/'); await p.wait_for_timeout(200); await p.get_by_text('Create new batch').click(); await p.wait_for_timeout(300)
            await p.get_by_text('Continue', exact=True).click(); await p.wait_for_timeout(400)
            if await p.locator('#bodyBox').count():      # only when the plus size part (198) is in the app
                on = lambda: p.locator('#bodyBox .chip.on').inner_text()
                note = p.locator('textarea.field').first
                sent = lambda: p.evaluate('(async()=>{const r=indexedDB.open("estalon-app",1);const db=await new Promise(o=>r.onsuccess=()=>o(r.result));const v=await new Promise(o=>{const q=db.transaction("kv").objectStore("kv").get("drafts:u1");q.onsuccess=()=>o(q.result)});return v[0].products.at(-1).body||""})()')
                chk(f'{w} regular first', await on() == 'Regular')
                for words, want in (('over size tshirt', 'Regular'), ('Oversized fit', 'Regular'), ('big size logo print', 'Regular'), ('Big Size', 'Plus size'), ('plus-size, cotton', 'Plus size'), ('مقاسات كبيرة', 'Plus size'), ('cotton', 'Regular')):
                    await note.fill(words); chk(f'{w} words {words}', await on() == want)
                await p.locator('#bodyBox .chip', has_text='Plus size').click(); await p.wait_for_timeout(400); chk(f'{w} picked', await on() == 'Plus size' and await sent() == 'plus')
                await p.locator('#bodyBox').scroll_into_view_if_needed(); await wide('form'); await shot('form')
                await note.fill('Big Size'); await p.locator('#bodyBox .chip', has_text='Regular').click(); chk(f'{w} his choice wins', await on() == 'Regular')
                await p.get_by_text('Kids', exact=True).first.click(); await p.wait_for_timeout(100); chk(f'{w} not for kids', not await p.locator('#bodyBox').is_visible())
            # another company sees nothing of this one
            await go('#/companies'); await p.wait_for_timeout(300); await p.get_by_text('DESIC', exact=True).first.click(); await p.wait_for_timeout(500); await go('#/links'); await p.wait_for_timeout(300)
            chk(f'{w} other company', '2612199' not in await p.inner_text('#app'))
            chk(f'{w} no errors {errs}', not errs); await ctx.close()
        await br.close()
    print(ok, 'ok'); [print('BAD', b) for b in bad]; sys.exit(1 if bad else 0)
asyncio.run(main())
