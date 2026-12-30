# Estalon: hiding and archiving an item (Desk #1281, migration 219), in a real browser against a stand-in server that behaves like the real one.
# Run: python3 checks/check_estalon_hide_archive_screens.py [folder for pictures]
import asyncio, http.server, threading, functools, sys, os, re
from playwright.async_api import async_playwright
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = sys.argv[1] if len(sys.argv) > 1 else None
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8769), functools.partial(H, directory=R)); threading.Thread(target=srv.serve_forever, daemon=True).start()
STUB = r'''
const pic=(c,bg)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200" viewBox="0 0 90 120"><rect width="90" height="120" fill="${bg||'#ececef'}"/><path d="M32 28c4 6 22 6 26 0l16 9 7 32-9 3-6-17v45H24V55l-6 17-9-3 7-32z" fill="${c}"/><path d="M34 27c1 12 21 12 22 0" fill="none" stroke="#0003" stroke-width="2"/></svg>`);
const CO=[{wid:'orca',name:'Orca',covers:[],review:0,batches:1},{wid:'shop',name:'My Shop',covers:[],review:0,batches:1},{wid:'sq',name:'Square',covers:[],review:0,batches:1}];
const user={id:'u1',email:'z@x'}, session={user,access_token:'t'};
const im=(run,slot,state,c)=>({run,slot,url:pic(c),status:'approved',file:run,v:1,pos:run,state,changes_left:5});
const it=(id,code,images)=>({id,n:1,code,status:'generating',details:{},styles:['hero'],photos:[],planned:images.length,making:0,redoing:0,deleted:[],images});
const b=(id,ch,items)=>({id,key:'k'+id,created_at:'2026-12-28T10:00:00Z',status:'review',channel:ch,wa:'9613000000',items});
const D={orca:[b(4,'store',[it(40,'2612199',[im(41,'main','delivered','#3c4a5e')])]),b(1,'store',[it(10,'2612199',[im(1,'main','delivered','#3c4a5e'),im(2,'worn','delivered','#6d5443'),im(3,'closeup','delivered','#8a8f98'),im(4,'colour','delivered','#7a1f2b')]),it(11,'2612200',[im(5,'main','review','#2f5d50'),im(6,'worn','sending','#444')])])],
 shop:[b(2,'store',[it(20,'HD-20',[im(21,'main','delivered','#3c4a5e')])])], sq:[b(3,'whatsapp',[it(30,'SQ-30',[im(31,'hero','delivered','#222'),im(32,'closeup','approved','#555')])])]};
window.CALLS=[]; let next=100;
const find=(run)=>{for(const l of Object.values(D))for(const x of l)for(const i of x.items)for(const m of i.images)if(m.run===run)return[m,i,x]};
window.READY=()=>{for(const l of Object.values(D))for(const x of l)for(const i of x.items){i.images=i.images.map(m=>m.state!=='redoing'?m:{...m,run:next++,url:pic('#1c7a5a'),state:'review',status:'review',v:m.v+1,note:null,changes_left:4});i.redoing=0;}};
const OFF={}, all=(co)=>D[co].flatMap(x=>x.items);
const api={
 v2_estalon_companies:()=>({home:'orca',admin:true,group:'G',companies:CO}), v2_estalon_dest_info:()=>({wa:null,last:'store',numbers:[]}),
 v2_estalon_batches:(a,co)=>JSON.parse(JSON.stringify({wid:co,store:co,cap:null,batches:D[co].map(x=>({...x,items:x.items.filter(i=>!OFF[i.id])})).filter(x=>x.items.length),archived:all(co).filter(i=>OFF[i.id]).map(i=>({id:i.id,code:i.code,url:i.images[0].url,at:'2026-12-30T10:00:00Z'}))})),
 v2_estalon_shop:(a,co)=>co==='orca'?({live:true,approve:true,name:'Orca website',items:{40:{state:'live',price:49,stock:216},10:{state:'live',price:49,stock:216,url:'https://orcafashion.com/products/x'},11:{state:'found'}}}):({live:false,fixed:false}),
 v2_estalon_links:(a,co)=>({products:co==='orca'?[{code:'2612199',at:'2026-12-28T10:00:00Z',links:[{id:1,place:'website',url:'https://orcafashion.com/products/shirt-2612199',live:true}].concat(window.SOCIAL?[{id:2,place:'instagram',url:'https://instagram.com/p/abc',live:true,hand:true}]:[])}]:[]}), v2_estalon_colours:()=>({products:[]}), v2_estalon_cats:()=>null,
 v2_estalon_ask_change:(a)=>{const[m,i]=find(a.p_run);if(window.BUSY)throw{message:'on_its_way'};if(m.state==='delivered'||m.state==='approved'||m.state==='sending')m.old={run:m.run,url:m.url,live:m.state==='delivered',was:{...m}};m.state='redoing';m.status='changes';m.note=a.p_text;i.redoing=1;return{ok:true}},
 v2_estalon_review:(a)=>{for(const r of a.p_runs){const[m,,x]=find(r);m.state=x.channel==='store'?'delivered':'approved';m.status='approved';m.old=null}return{ok:true,approved:a.p_runs.length}},
 v2_estalon_item_off:(a)=>{if(window.BUSY)throw{message:window.BUSY};const co=Object.keys(D).find(c=>all(c).some(i=>i.id===a.p_item)),me=all(co).find(i=>i.id===a.p_item);if(a.p_mode==='hidden'){all(co).filter(i=>i.code===me.code).forEach(i=>i.off=true);return{ok:true,items:[me.id],site:'off'}}
  const l=all(co).filter(i=>i.id===me.id||(a.p_all&&i.code===me.code));l.forEach(i=>OFF[i.id]=co);return{ok:true,items:l.map(i=>i.id),site:all(co).some(i=>i.code===me.code&&!OFF[i.id])?'kept':'off'}},
 v2_estalon_item_on:(a)=>{for(const id of a.p_items){if(OFF[id])delete OFF[id];else for(const c in D){const me=all(c).find(i=>i.id===id);if(me)all(c).filter(i=>i.code===me.code).forEach(i=>i.off=false)}}return{ok:true,back:a.p_items.length,site:'on'}},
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
                o = await p.evaluate("""[...document.querySelectorAll('.it-btn, .it-remove, .rm-pick, .sheet .btn')].filter(e=>e.offsetParent&&(e.scrollWidth>e.clientWidth+1||e.getBoundingClientRect().right>innerWidth+1)).map(e=>e.textContent)"""); chk(f'{w} {n}: every button fits', not o, o)
            txt = lambda q='body': p.inner_text(q)
            last = lambda fn: p.evaluate(f'CALLS.filter(c=>c[0]==="{fn}").at(-1)?.[1]')
            btn = lambda n, **k: p.get_by_role('button', name=n, **k)
            async def at(i): await p.evaluate(f'location.hash="#/b/{i}"'); await p.wait_for_timeout(450)
            async def undo(): await p.locator('#toast').get_by_role('button', name='Undo').click(); await p.wait_for_timeout(450)
            await p.goto('http://127.0.0.1:8769/estalon/'); await p.wait_for_timeout(700); await p.get_by_text('Orca', exact=True).first.click(); await p.wait_for_timeout(500); await at(1)
            chk(f'{w} Remove on both items', await btn(re.compile('^Remove ')).count() == 2); await shot('1-remove')
            await btn('Remove 2612200').click(); t = await txt('.sheet'); chk(f'{w} one batch: Hide or Archive', 'Hide' in t and 'Archive' in t and 'all' not in t and 'the website' in t, t); await btn('Cancel').click()
            await btn('Remove 2612199').click(); t = await txt('.sheet'); chk(f'{w} two batches', all(x in t for x in ('Hide', 'Archive from all 2 batches', 'Archive from this batch only')), t); await shot('2-choose')
            await p.evaluate("window.BUSY='sending_now'"); await btn(re.compile('^Hide')).click(); await p.wait_for_timeout(200); chk(f'{w} says why not', 'going onto the website right now' in await txt('.sheet'))
            await p.evaluate("window.BUSY='still_making'"); await btn(re.compile('^Archive from this')).click(); await p.wait_for_timeout(200); chk(f'{w} still making', 'still making its images' in await txt('.sheet')); await p.evaluate('window.BUSY=null')
            await btn(re.compile('^Hide')).click(); await p.wait_for_timeout(500)
            chk(f'{w} hide sent', await last('v2_estalon_item_off') == {'p_item': 10, 'p_mode': 'hidden', 'p_all': False}, await last('v2_estalon_item_off'))
            it = p.locator('.detail-item').first; t = await it.inner_text(); chk(f'{w} shows hidden', 'Hidden' in t and 'Show again' in t and 'Copy link' not in t and 'Live' not in t, t); await shot('3-hidden')
            await btn('Remove 2612199').click(); t = await txt('.sheet'); chk(f'{w} hidden: only archive is left', 'Hide\n' not in t and 'Archive' in t, t); await btn('Cancel').click()
            await btn('Show again').click(); await p.wait_for_timeout(500); t = await it.inner_text(); chk(f'{w} shown again', 'Show again' not in t and 'Copy link' in t, t); chk(f'{w} it says so', 'shown again. It goes back onto the website' in await txt('#toast'), await txt('#toast'))
            await btn('Remove 2612199').click(); await btn(re.compile('^Hide')).click(); await p.wait_for_timeout(450); await undo(); chk(f'{w} Undo of hide', 'Show again' not in await it.inner_text())
            await btn('Remove 2612199').click(); await btn(re.compile('^Archive from this')).click(); await p.wait_for_timeout(500); t = await txt('#toast'); chk(f'{w} stays, another batch has it', "in another batch too" in t, t); chk(f'{w} gone from here', await p.locator('.detail-item').count() == 1)
            await undo(); chk(f'{w} Undo of archive', await p.locator('.detail-item').count() == 2)
            await at(4); await btn('Remove 2612199').click(); await btn(re.compile('^Archive from all')).click(); await p.wait_for_timeout(600); chk(f'{w} all batches', (await last('v2_estalon_item_off'))['p_all'] is True); chk(f'{w} empty batch: back home', await p.evaluate('location.hash') == '#/')
            await btn(re.compile('Archived items')).scroll_into_view_if_needed(); chk(f'{w} the list', 'Archived items · 2' in await txt()); await shot('4-home'); await btn(re.compile('Archived items')).click(); await shot('5-archived')
            await btn('Put back 2612199').first.click(); await p.wait_for_timeout(500); chk(f'{w} put back', await p.locator('.rv-trash-cell').count() == 1 and await last('v2_estalon_item_on') in ({'p_items': [40]}, {'p_items': [10]})); await btn('Close').click()
            await p.evaluate('location.hash="#/companies"'); await p.wait_for_timeout(300); await p.get_by_text('Square', exact=True).first.click(); await p.wait_for_timeout(500); await at(3)
            await btn('Remove SQ-30').click(); t = await txt('.sheet'); chk(f'{w} WhatsApp: nothing to hide', 'Hide' not in t and 'What was already sent' in t and 'website' not in t, t); await btn('Cancel').click()
            await p.evaluate('location.hash="#/companies"'); await p.wait_for_timeout(300); await p.get_by_text('My Shop', exact=True).first.click(); await p.wait_for_timeout(500); await at(2)
            await btn('Remove HD-20').click(); chk(f'{w} own store words', 'Off your store' in await txt('.sheet')); await btn(re.compile('^Hide')).click(); await p.wait_for_timeout(500); t = await txt('.rv-box'); chk(f'{w} the box says hidden', 'Hidden from the website' in t and 'in your store' not in t, t)
            chk(f'{w} no errors', not errs, errs); await ctx.close()
        await br.close()
asyncio.run(main()); print(ok, 'good,', len(bad), 'bad'); [print('BAD', x) for x in bad]; sys.exit(1 if bad else 0)
