# Estalon: editing an approved image (Desk #1196, migration 216), in a real browser against a stand-in server that behaves like the real one.
# Run: python3 checks/check_estalon_edit_approved_screens.py [folder for pictures]
import asyncio, http.server, threading, functools, sys, os, re
from playwright.async_api import async_playwright
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = sys.argv[1] if len(sys.argv) > 1 else None
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8768), functools.partial(H, directory=R)); threading.Thread(target=srv.serve_forever, daemon=True).start()
STUB = r'''
const pic=(c,bg)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200" viewBox="0 0 90 120"><rect width="90" height="120" fill="${bg||'#ececef'}"/><path d="M32 28c4 6 22 6 26 0l16 9 7 32-9 3-6-17v45H24V55l-6 17-9-3 7-32z" fill="${c}"/><path d="M34 27c1 12 21 12 22 0" fill="none" stroke="#0003" stroke-width="2"/></svg>`);
const CO=[{wid:'orca',name:'Orca',covers:[],review:0,batches:1},{wid:'shop',name:'My Shop',covers:[],review:0,batches:1},{wid:'sq',name:'Square',covers:[],review:0,batches:1}];
const user={id:'u1',email:'z@x'}, session={user,access_token:'t'};
const im=(run,slot,state,c)=>({run,slot,url:pic(c),status:'approved',file:run,v:1,pos:run,state,changes_left:5});
const it=(id,code,images)=>({id,n:1,code,status:'generating',details:{},styles:['hero'],photos:[],planned:images.length,making:0,redoing:0,deleted:[],images});
const b=(id,ch,items)=>({id,key:'k'+id,created_at:'2026-12-28T10:00:00Z',status:'review',channel:ch,wa:'9613000000',items});
const D={orca:[b(1,'store',[it(10,'2612199',[im(1,'main','delivered','#3c4a5e'),im(2,'worn','delivered','#6d5443'),im(3,'closeup','delivered','#8a8f98'),im(4,'colour','delivered','#7a1f2b')]),it(11,'2612200',[im(5,'main','review','#2f5d50'),im(6,'worn','sending','#444')])])],
 shop:[b(2,'store',[it(20,'HD-20',[im(21,'main','delivered','#3c4a5e')])])], sq:[b(3,'whatsapp',[it(30,'SQ-30',[im(31,'hero','delivered','#222'),im(32,'closeup','approved','#555')])])]};
window.CALLS=[]; let next=100;
const find=(run)=>{for(const l of Object.values(D))for(const x of l)for(const i of x.items)for(const m of i.images)if(m.run===run)return[m,i,x]};
window.READY=()=>{for(const l of Object.values(D))for(const x of l)for(const i of x.items){i.images=i.images.map(m=>m.state!=='redoing'?m:{...m,run:next++,url:pic('#1c7a5a'),state:'review',status:'review',v:m.v+1,note:null,changes_left:4});i.redoing=0;}};
const api={
 v2_estalon_companies:()=>({home:'orca',admin:true,group:'G',companies:CO}), v2_estalon_dest_info:()=>({wa:null,last:'store',numbers:[]}),
 v2_estalon_batches:(a,co)=>JSON.parse(JSON.stringify({wid:co,store:co,cap:null,batches:D[co]})),
 v2_estalon_shop:(a,co)=>co==='orca'?({live:true,approve:true,name:'Orca website',items:{10:{state:'live',price:49,stock:216,url:'https://orcafashion.com/products/x'},11:{state:'found'}}}):({live:false,fixed:false}),
 v2_estalon_links:(a,co)=>({products:co==='orca'?[{code:'2612199',at:'2026-12-28T10:00:00Z',links:[{id:1,place:'website',url:'https://orcafashion.com/products/shirt-2612199',live:true}].concat(window.SOCIAL?[{id:2,place:'instagram',url:'https://instagram.com/p/abc',live:true,hand:true}]:[])}]:[]}), v2_estalon_colours:()=>({products:[]}), v2_estalon_cats:()=>null,
 v2_estalon_ask_change:(a)=>{const[m,i]=find(a.p_run);if(window.BUSY)throw{message:'on_its_way'};if(m.state==='delivered'||m.state==='approved'||m.state==='sending')m.old={run:m.run,url:m.url,live:m.state==='delivered',was:{...m}};m.state='redoing';m.status='changes';m.note=a.p_text;i.redoing=1;return{ok:true}},
 v2_estalon_review:(a)=>{for(const r of a.p_runs){const[m,,x]=find(r);m.state=x.channel==='store'?'delivered':'approved';m.status='approved';m.old=null}return{ok:true,approved:a.p_runs.length}},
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
        br = await pw.chromium.launch(executable_path='/usr/bin/google-chrome')
        for w in (320, 390, 1280):
            ctx = await br.new_context(viewport={'width': w, 'height': 844}, service_workers='block', device_scale_factor=2 if w == 390 else 1); p = await ctx.new_page(); errs = []
            p.on('pageerror', lambda e: errs.append(str(e)))
            await p.route('**/supabase-js.umd.js', lambda r: r.fulfill(content_type='text/javascript', body=STUB))
            await p.route('https://**', lambda r: r.fulfill(status=200, content_type='application/json', body='null'))
            async def shot(n):
                await p.wait_for_timeout(350)
                if OUT and w == 390: await p.screenshot(path=f'{OUT}/{n}.png')
                chk(f'{w} {n}: nothing sticks out', await p.evaluate('document.documentElement.scrollWidth<=innerWidth'))
                o = await p.evaluate('''[...document.querySelectorAll('.rvw-acts .btn, .rvw-note .btn, .it-btn, .sheet .btn')].filter(e=>e.offsetParent&&(e.scrollWidth>e.clientWidth+1||e.getBoundingClientRect().right>innerWidth+1)).map(e=>e.textContent)'''); chk(f'{w} {n}: every button fits its words', not o, o)
            txt = lambda q='body': p.inner_text(q)
            calls = lambda fn: p.evaluate(f'CALLS.filter(c=>c[0]==="{fn}").map(c=>c[1])')
            async def company(name, i):
                await p.evaluate('location.hash="#/companies"'); await p.wait_for_timeout(300); await p.get_by_text(name, exact=True).first.click(); await p.wait_for_timeout(500); await p.evaluate(f'location.hash="#/b/{i}"'); await p.wait_for_timeout(500)
            await p.goto('http://127.0.0.1:8768/estalon/'); await p.wait_for_timeout(700); await p.get_by_text('Orca', exact=True).first.click(); await p.wait_for_timeout(500); await p.evaluate('location.hash="#/b/1"'); await p.wait_for_timeout(500)
            item = p.locator('.detail-item').first
            chk(f'{w} the button is inside the item', await item.get_by_role('button', name='Edit images', exact=True).count() == 1, await txt())
            row = await item.locator('.it-btn').all_inner_texts(); chk(f'{w} one row: Copy link, Open, Edit images', [x.strip() for x in row] == ['Copy link', 'Open', 'Edit images'], row)
            g = await item.evaluate('''e=>{const r=x=>e.querySelector(x).getBoundingClientRect(),b=[...e.querySelectorAll('.it-btn')].map(x=>x.getBoundingClientRect());return [new Set(b.map(x=>x.top)).size, new Set(b.map(x=>Math.round(x.width))).size, b[0].top>=r('.row').bottom, b[0].bottom<=r('.grid-imgs').top]}'''); chk(f'{w} same line, same size, under the code, over the images', g == [1, 1, True, True], g)
            chk(f'{w} the old link box is gone', await item.locator('.l-box').count() == 0 and await item.locator('.it-btn[href]').get_attribute('href') == 'https://orcafashion.com/products/shirt-2612199')
            await p.evaluate('navigator.clipboard.writeText=async(t)=>{window.COPIED=t}'); await item.get_by_role('button', name='Copy link').click(); await p.wait_for_timeout(150); chk(f'{w} copies the page', await p.evaluate('window.COPIED') == 'https://orcafashion.com/products/shirt-2612199' and 'Link copied' in await txt('#toast'))
            await p.wait_for_timeout(2700); await shot('1-button')
            await item.get_by_role('button', name='Edit images', exact=True).click(); await p.wait_for_timeout(200)
            chk(f'{w} edit mode', 'Tap the image to edit' in await txt() and await item.locator('.rv-pen').count() == 4); await shot('2-pick')
            chk(f'{w} only this item', await p.locator('.detail-item').nth(1).locator('.rv-pen').count() == 0)
            await item.locator('.rv-tile').nth(1).click(); await p.wait_for_timeout(300)
            t = await txt('.sheet'); chk(f'{w} the sheet', 'Edit this image' in t and 'stays until you approve the new one' in t and 'Draw on the image' in t, t)
            await p.locator('.sheet textarea').fill('Make the collar black'); await shot('3-edit')
            await p.get_by_role('button', name='Send change').click(); await p.wait_for_timeout(500)
            chk(f'{w} asked for that image', (await calls('v2_estalon_ask_change'))[-1]['p_run'] == 2); chk(f'{w} it says redoing', 'Redoing' in await item.inner_text()); chk(f'{w} can go on with the next', await item.locator('.rv-pen').count() == 3); await shot('4-making')
            await item.get_by_role('button', name='Done').click()
            await item.locator('.rv-tile').nth(1).click(); await p.wait_for_timeout(300); chk(f'{w} while it is made', 'The old one stays live until you approve the new one.' in await txt('.rvw'), await txt('.rvw'))
            await p.evaluate('READY()'); await p.evaluate('document.dispatchEvent(new Event("visibilitychange"))'); await p.wait_for_timeout(500)
            t = await txt('.rvw'); chk(f'{w} the new version', all(x in t for x in ('New version', 'The old one is still live.', 'Keep the old one', 'Replace it', 'Edit again')) and not await p.locator('.rvw-del').is_visible(), t); await shot('5-new')
            await p.get_by_role('button', name='Replace it').click(); await p.wait_for_timeout(600)
            chk(f'{w} replaced', (await calls('v2_estalon_review'))[-1]['p_runs'] == [100]); await p.locator('.rvw [aria-label=Close]').click(); await p.wait_for_timeout(200)
            chk(f'{w} the grid shows the new one', await item.locator('.rv-tile').count() == 4 and await item.locator('[data-run="100"]').count() == 1); await shot('6-replaced')
            # from the open image, then keep the old one
            await item.locator('.rv-tile').first.click(); await p.wait_for_timeout(250); await shot('7-open'); await p.locator('.rvw').get_by_role('button', name='Edit', exact=True).click(); await p.locator('.sheet textarea').fill('x'); await p.get_by_role('button', name='Send change').click(); await p.wait_for_timeout(400)
            await p.evaluate('READY()'); await p.evaluate('document.dispatchEvent(new Event("visibilitychange"))'); await p.wait_for_timeout(500); await p.get_by_role('button', name='Keep the old one').click(); await p.wait_for_timeout(600)
            chk(f'{w} kept the old one', (await calls('v2_estalon_keep_old'))[-1]['p_run'] == 101 and await p.locator('[data-run="1"]').count() == 1 and 'The old one is still live' not in await txt('.rvw'))
            await p.evaluate('window.BUSY=1'); await p.locator('.rvw').get_by_role('button', name='Edit', exact=True).click(); await p.locator('.sheet textarea').fill('x'); await p.get_by_role('button', name='Send change').click(); await p.wait_for_timeout(300)
            chk(f'{w} plain words when it is being sent', "It's being sent right now" in await txt('#toast'), await txt('#toast')); await p.evaluate('window.BUSY=0'); await p.locator('.rvw [aria-label=Close]').click()
            two = p.locator('.detail-item').nth(1); chk(f'{w} approved but waiting for another image: editable too', await two.get_by_role('button', name='Edit images', exact=True).count() == 1)
            await company('My Shop', 2); await p.get_by_role('button', name='Edit images', exact=True).click(); await p.wait_for_timeout(250); chk(f'{w} one image: straight to the edit', 'in your store stays until' in await txt('.sheet'), await txt('.sheet')); await p.mouse.click(5, 5)
            await company('Square', 3); await p.get_by_role('button', name='Edit images', exact=True).click(); await p.locator('.rv-tile').first.click(); await p.wait_for_timeout(250); chk(f'{w} WhatsApp says what really happens', "can't swap a photo that was already sent" in await txt('.sheet'), await txt('.sheet')); await shot('8-whatsapp')
            chk(f'{w} WhatsApp has only what it needs', [x.strip() for x in await p.locator('.it-btn').all_inner_texts()] == ['Done'])
            chk(f'{w} no errors', not errs, errs); await ctx.close()
        await br.close()
    print(f'{ok} ok, {len(bad)} bad'); [print('  BAD', x) for x in bad]; sys.exit(1 if bad else 0)
asyncio.run(main())
