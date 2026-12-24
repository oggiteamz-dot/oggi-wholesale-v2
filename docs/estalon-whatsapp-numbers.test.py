import asyncio, http.server, threading, functools, json, sys
from playwright.async_api import async_playwright
R='/home/claude/oggi-wholesale-v2'
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8765),functools.partial(H,directory=R)); threading.Thread(target=srv.serve_forever,daemon=True).start()
STUB=r'''
const DB={usual:window.__usual,numbers:[],last:'whatsapp'}; window.DB=DB; window.CALLS=[];
const user={id:'u1',email:'rayan@x'}; const session={user,access_token:'t'};
const list=()=>DB.numbers.slice().sort((a,b)=>(b.main-a.main)||(b.id-a.id)).map(x=>({...x}));
const api={
 v2_estalon_companies:()=>({home:'square-kids',admin:false,group:'Square',companies:[{wid:'square-kids',name:'Square Kids',covers:[],review:0,batches:1}]}),
 v2_estalon_dest_info:()=>({wa:null,wa_target:DB.usual,last:DB.last,numbers:list()}),
 v2_estalon_wa_save:(a)=>{const d=a.p_phone; if(!/^[1-9]\d{9,14}$/.test(d)) throw new Error('bad_wa'); if(a.p_default) DB.numbers.forEach(n=>n.main=false); let n=DB.numbers.find(n=>n.phone===d); if(!n){n={id:DB.numbers.length+1,phone:d,name:'',main:false};DB.numbers.push(n)} if(a.p_name)n.name=a.p_name; if(a.p_default!=null)n.main=a.p_default; return list();},
 v2_estalon_wa_remove:(a)=>{DB.numbers=DB.numbers.filter(n=>n.phone!==a.p_phone);return list();},
 v2_estalon_batches:()=>({wid:'square-kids',store:'Square Kids',cap:null,batches:window.__batches||[]}),
 v2_estalon_shop:()=>({live:false}),
};
function rpc(fn,args){let q={setHeader(){return q},then(a,b){return new Promise(r=>setTimeout(r,20)).then(()=>{CALLS.push([fn,args]);try{return {data:api[fn]?api[fn](args||{}):null,error:null}}catch(e){return {data:null,error:e}}}).then(a,b)}};return q;}
const role={wid:'square-kids',role:'wholesaler',wholesaler_name:'Square Kids'};
const from=()=>{const q=new Proxy(function(){}, {get:(t,k)=>k==='then'?(a,b)=>Promise.resolve({data:role,error:null}).then(a,b):()=>q});return q;};
window.supabase={createClient:()=>({rpc,from,schema:()=>({rpc,from}),auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}}),onAuthStateChange:(f)=>{setTimeout(()=>f('INITIAL_SESSION',session),10);return{data:{subscription:{unsubscribe(){}}}}},signOut:async()=>{}},storage:{from:()=>({})}})};
'''
ok=0; bad=[]
def chk(n,c):
    global ok
    if c: ok+=1
    else: bad.append(n)
async def page(br,w,usual,batches=None):
    ctx=await br.new_context(viewport={'width':w,'height':844},service_workers='block'); p=await ctx.new_page(); errs=[]
    p.on('pageerror',lambda e:errs.append(str(e)))
    await p.route('**/supabase-js.umd.js',lambda r:r.fulfill(content_type='text/javascript',body=f'window.__usual={json.dumps(usual)};window.__batches={json.dumps(batches or [])};'+STUB))
    await p.route('https://**',lambda r:r.fulfill(status=200,content_type='application/json',body='null'))
    await p.goto('http://127.0.0.1:8765/estalon/'); await p.wait_for_timeout(900)
    return p,errs
async def main():
    async with async_playwright() as pw:
        br=await pw.chromium.launch(executable_path='/usr/bin/google-chrome')
        for w in (320,390,768,1440):
            p,errs=await page(br,w,'Rayan (Square Kids)')
            if w==390: await p.screenshot(path='/home/claude/work/home.png')
            b=p.get_by_role('button',name='batch').first
            await b.click(); await p.wait_for_timeout(500)
            t=await p.inner_text('#app'); chk(f'{w} usual chat shown','Your usual chat' in t); chk(f'{w} add button','Add another number' in t)
            await p.get_by_text('Add another number').click(); await p.wait_for_timeout(300)
            await p.fill('input[aria-label="WhatsApp number"]','12'); await p.click('text=Save number'); await p.wait_for_timeout(80)
            chk(f'{w} short refused','8 digits' in await p.inner_text('.err-line'))
            await p.click('.wa-cc'); await p.wait_for_timeout(350)
            if w==390: await p.screenshot(path='/home/claude/work/country.png')
            await p.fill('input[type=search]','emir'); await p.wait_for_timeout(50); chk(f'{w} country search',await p.locator('.wa-countries button').count()==1)
            await p.locator('.wa-countries button').first.click(); await p.wait_for_timeout(100); chk(f'{w} code changed','+971' in await p.inner_text('.wa-cc'))
            await p.fill('input[aria-label="WhatsApp number"]','+961 70 123 456'); await p.wait_for_timeout(50); chk(f'{w} pasted +961 sets country','+961' in await p.inner_text('.wa-cc'))
            await p.fill('input[aria-label="Name (optional)"]','Ali warehouse')
            if w==390: await p.screenshot(path='/home/claude/work/add.png')
            await p.click('text=Save number'); await p.wait_for_timeout(250)
            chk(f'{w} saved + picked','Ali warehouse' in await p.inner_text('.wa-row.on'))
            if w in(320,390): await p.evaluate("document.querySelector('.wa-box').scrollIntoView({block:'center'})"); await p.wait_for_timeout(400); await p.screenshot(path=f'/home/claude/work/pick{w}.png')
            chk(f'{w} no sideways scroll',await p.evaluate('document.documentElement.scrollWidth<=innerWidth'))
            await p.click('.wa-more'); await p.wait_for_timeout(300); await p.click('text=Make it the default'); await p.wait_for_timeout(250); chk(f'{w} default','Default' in await p.inner_text('.wa-box'))
            await p.locator('.dock button').click(); await p.wait_for_timeout(500)
            chk(f'{w} chip names number','Ali warehouse' in await p.inner_text('.dest-chip'))
            if w==390: await p.screenshot(path='/home/claude/work/chip.png')
            chk(f'{w} chip no overflow',await p.evaluate('document.documentElement.scrollWidth<=innerWidth'))
            await p.click('.dest-chip'); await p.wait_for_timeout(400); chk(f'{w} pick kept','Ali warehouse' in await p.inner_text('.wa-row.on'))
            await p.click('text=Your usual chat'); await p.locator('.dock button').click(); await p.wait_for_timeout(400); chk(f'{w} back to usual','Rayan' in await p.inner_text('.dest-chip'))
            chk(f'{w} no errors {errs}',not errs); await p.context.close()
        p,errs=await page(br,390,None)
        await p.get_by_role('button',name='batch').first.click(); await p.wait_for_timeout(500)
        chk('no chat: asks for number','Add a WhatsApp number' in await p.inner_text('.wa-box'))
        await p.locator('.dock button').click(); await p.wait_for_timeout(300); chk('continue without number opens the sheet',await p.locator('.sheet .wa-new').count()==1)
        chk('nothing chosen yet',await p.locator('.dest-chip').count()==0)
        r=await p.evaluate("""async()=>{const m=await import('/estalon/numbers.js');const P=m.parse;return [P('70123456','LB').wa,P('03 074 396','LB').wa,P('3074396','LB').wa,P('96170123456','LB').wa,P('0096170123456','LB').wa,P('+961 03 123 456','LB').wa,P('050 123 4567','AE').wa,P('+8613800138000','LB').wa,P('07400 123456','GB').wa,P('(415) 555-0100','US').wa,P('7012','LB').bad,P('','LB').bad,m.pretty('96170123456'),m.pretty('9613074396'),m.pretty('8613800138000')]}""")
        exp=['96170123456','9613074396','9613074396','96170123456','96170123456','9613123456','971501234567','8613800138000','447400123456','14155550100']
        chk(f'parse {r}',r[:10]==exp and r[10] and r[11] and r[12]=='+961 70 123 456' and r[13]=='+961 3 074 396'); print(r)
        chk('no errors 2 %s'%errs,not errs)
        await br.close()
    print(ok,'ok','BAD:',bad)
asyncio.run(main())
