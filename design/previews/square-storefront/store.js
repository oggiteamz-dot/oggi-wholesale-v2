{
const COL={BLACK:'#1d1d1d',NAVY:'#22304a',GRAY:'#9a9a96',GREY:'#9a9a96',ARMY:'#5b5e3f','LIGHT ARMY':'#8a8d68',KHAKI:'#a8946a',SAND:'#cbb994',BEIGE:'#d8c8ad',COFFEE:'#5a4030',WHITE:'#f6f5f1',OLIVE:'#5f6e4c',BURGUNDY:'#6e1f24',BONE:'#ece4d4',STONE:'#cfc6b6',GREEN:'#2f5c45','SAGE GREEN':'#8fa58a','FOREST GREEN':'#2c4a37','DUSTY BLUE':'#8ea2b8',BROWN:'#5c4332','SLATE BLUE':'#6a7f98'};
const CATS=[{k:'all',n:'All',s:'All'},{k:'trousers',n:'Drawstring trousers',s:'Trousers'},{k:'chinos',n:'Chinos',s:'Chinos'},{k:'shirts',n:'Linen shirts',s:'Shirts'},{k:'tees',n:'Oversized tees',s:'T-shirts'}];
const P=[
 {c:'DT 49096',n:'Linen Pocket Shirt',cat:'shirts',p:9.5,img:['dt49096_hero','dt49096_close'],col:['BURGUNDY','BEIGE','WHITE'],nw:1,fab:'Linen blend, relaxed fit',d:7},
 {c:'DT 49092',n:'Linen Popover Shirt',cat:'shirts',p:9,img:['dt49092_hero','dt49092_col'],col:['OLIVE','WHITE','NAVY','BEIGE'],nw:1,fab:'Linen blend, half placket',d:6},
 {c:'DT 1708',n:'Drawstring Trousers',cat:'trousers',p:7.5,img:['dt1708_hero','dt1708_b'],col:['KHAKI','SAND','GRAY','BLACK'],nw:1,fab:'Cotton twill, elastic drawstring waist',d:5},
 {c:'DT 1727',n:'Relaxed Drawstring Trousers',cat:'trousers',p:7.5,img:['dt1727_hero','dt1727_b'],col:['BEIGE','LIGHT ARMY','SAND','BLACK','COFFEE'],nw:1,fab:'Cotton blend, tapered leg',d:4},
 {c:'DT 1707',n:'Tapered Drawstring Trousers',cat:'trousers',p:7.25,img:['dt1707_hero','dt1707_b','dt1707_navy'],col:['GRAY','ARMY','NAVY','BLACK'],cimg:{NAVY:'dt1707_navy',ARMY:'dt1707_b'},fab:'Soft stretch cotton',d:9},
 {c:'SQ 1706',n:'Everyday Drawstring Trousers',cat:'trousers',p:6.75,img:['sq1706_hero','sq1706_b'],col:['ARMY','NAVY','GREY','BLACK'],cimg:{NAVY:'sq1706_b'},fab:'Cotton twill, regular fit',d:11},
 {c:'DT 1710',n:'Slim Chinos',cat:'chinos',p:8.5,img:['dt1710_hero','dt1710_close'],col:['COFFEE','BLACK','GREY','BEIGE','NAVY'],fab:'Stretch cotton chino, slim fit',d:8},
 {c:'DT 1732',n:'Classic Chinos',cat:'chinos',p:8.5,img:['dt1732_hero','dt1732_b'],col:['KHAKI','NAVY','BEIGE','COFFEE'],cimg:{NAVY:'dt1732_b'},fab:'Cotton chino, regular fit',d:10},
 {c:'SQ 33922',n:'Heavyweight Oversized Tee',cat:'tees',p:4.75,img:['sq33922_hero','sq33922_col'],col:['WHITE','BONE','BLACK','GREEN'],fab:'Heavy cotton jersey, dropped shoulder',d:12},
 {c:'SQ 33923',n:'Signature Oversized Tee',cat:'tees',p:4.75,img:['sq33923_hero','sq33923_col'],col:['WHITE','STONE','SAGE GREEN','BLACK'],fab:'Cotton jersey, small chest print',d:13},
 {c:'SQ 33924',n:'Back Print Oversized Tee',cat:'tees',p:5,img:['sq33924_hero','sq33924_col'],col:['BONE','FOREST GREEN','BLACK','WHITE'],fab:'Cotton jersey, back print',d:14},
 {c:'SQ 33937',n:'Embossed Oversized Tee',cat:'tees',p:5.25,img:['sq33937_hero','sq33937_b'],col:['WHITE','STONE'],cimg:{STONE:'sq33937_b'},fab:'Heavy cotton, tonal emboss',d:15},
 {c:'SQ 73201',n:'Graphic Collar Tee',cat:'tees',p:5,img:['sq73201_hero','sq73201_col'],col:['WHITE','BROWN','STONE','SLATE BLUE','BLACK'],fab:'Cotton jersey, collar print',d:16},
 {c:'BS 73151',n:'Raised Logo Tee',cat:'tees',p:5.5,img:['bs73151_hero','bs73151_b'],col:['STONE','BLACK'],cimg:{BLACK:'bs73151_b'},fab:'Heavy cotton, raised logo',d:17},
 {c:'BS 73153',n:'Brushstroke Graphic Tee',cat:'tees',p:5.25,img:['bs73153_col'],col:['DUSTY BLUE','BLACK','GREEN','WHITE'],fab:'Cotton jersey, front graphic',d:18}
];
const SLIDES=[
 {img:'dt49096_hero',img2:'dt49092_hero',k:'Spring–Summer 2027 · Now taking orders',h:'Linen for the long days',p:'Relaxed linen shirts and easy trousers, made to sell all season. Order by the series and Square confirms on WhatsApp.',code:'DT 49096'},
 {img:'dt1708_hero',img2:'dt1727_hero',k:'Best seller · 4 colours',h:'The drawstring trouser, perfected',p:'Five drawstring styles in the colours your customers ask for. From $6.75 a piece.',code:'DT 1708'},
 {img:'sq33922_hero',img2:'sq33937_hero',k:'New drop · Oversized tees',h:'Heavyweight basics, in bulk',p:'Dropped shoulders, dense cotton, eight styles. Better prices from 10 series.',code:'SQ 33922'}
];
const SERIES=[['S',1],['M',2],['L',1],['XL',1],['XXL',1]];
const TIERS=[[1,9,0],[10,29,.06],[30,1e9,.12]];
const $=s=>document.querySelector(s), esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const im=n=>`img/${n}.jpg`, money=v=>'$'+v.toFixed(2);
const byCode=c=>P.find(p=>p.c===c);
let st={cat:'all',col:'',sort:'new',q:''}, cart=[];
try{cart=JSON.parse(localStorage.getItem('sq-order')||'[]')}catch(e){cart=[]}
const save=()=>{try{localStorage.setItem('sq-order',JSON.stringify(cart))}catch(e){}};
const tierFor=n=>TIERS.find(t=>n>=t[0]&&n<=t[1]);
const unit=(p,n)=>p.p*(1-tierFor(n)[2]);
const seriesOf=c=>cart.filter(l=>l.c===c).reduce((a,l)=>a+l.q,0);

function sw(p,max=5){return `<div class="sw">${p.col.slice(0,max).map(c=>`<i title="${esc(c)}" style="background:${COL[c]||'#ccc'}"></i>`).join('')}${p.col.length>max?`<em>+${p.col.length-max}</em>`:''}<em>${p.col.length} colours</em></div>`}
function card(p){
 const b=p.img[1]?`<img class="b" src="${im(p.img[1])}" alt="" loading="lazy">`:'';
 return `<div class="card" data-open="${esc(p.c)}"><button class="ph" data-open="${esc(p.c)}" aria-label="Open ${esc(p.n)}">${p.nw?'<span class="badge new">New</span>':''}<img src="${im(p.img[0])}" alt="${esc(p.n)}" loading="lazy">${b}</button>
 <div class="meta"><div><div class="code">${esc(p.c)}</div><button class="nm" data-open="${esc(p.c)}" style="text-align:left">${esc(p.n)}</button></div><div class="pr"><b>${money(p.p)}</b><small>per piece</small></div></div>
 ${sw(p)}<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span class="tier">Series of 6 · ${money(p.p*6)}</span><button class="chip" data-add="${esc(p.c)}" style="height:34px;padding:0 12px">+ Add series</button></div></div>`;
}
function renderNav(){ $('#nav').innerHTML=CATS.map(c=>`<button data-cat="${c.k}" aria-pressed="${st.cat===c.k}">${c.s}</button>`).join(''); }
function renderTiles(){
 const t=[['trousers','dt1727_hero'],['chinos','dt1732_hero'],['shirts','dt49092_hero'],['tees','sq33923_hero']];
 $('#tiles').innerHTML=t.map(([k,i])=>{const n=CATS.find(c=>c.k===k).n,c=P.filter(p=>p.cat===k).length;return `<button class="tile" data-cat="${k}" data-scroll="1"><img src="${im(i)}" alt="" loading="lazy"><span>${n}<small>${c} styles</small></span></button>`}).join('');
}
function renderRail(){ $('#rail').innerHTML=P.filter(p=>p.nw).concat(P.filter(p=>!p.nw).slice(0,3)).map(card).join(''); }
function renderLook(){ $('#look').innerHTML=[['dt1710_hero','DT 1710','Coffee chinos + cardigan'],['sq1706_b','SQ 1706','Navy drawstring'],['bs73151_hero','BS 73151','Raised logo tee']].map(([i,c,t])=>`<button data-open="${c}"><img src="${im(i)}" alt="" loading="lazy"><span>${esc(t)} · ${c}</span></button>`).join(''); }
function filtered(){
 let L=P.filter(p=>(st.cat==='all'||p.cat===st.cat)&&(!st.col||p.col.includes(st.col)||(st.col==='GRAY'&&p.col.includes('GREY')))&&(!st.q||(p.n+' '+p.c+' '+p.col.join(' ')).toLowerCase().includes(st.q.toLowerCase())));
 if(st.sort==='low')L.sort((a,b)=>a.p-b.p); else if(st.sort==='high')L.sort((a,b)=>b.p-a.p); else L.sort((a,b)=>a.d-b.d);
 return L;
}
function renderGrid(){
 const fc=['BLACK','WHITE','NAVY','BEIGE','GRAY','KHAKI','COFFEE','ARMY'];
 $('#fbar').innerHTML=CATS.map(c=>`<button class="chip" data-cat="${c.k}" aria-pressed="${st.cat===c.k}">${c.n}</button>`).join('')+
  `<span style="width:8px"></span>`+fc.map(c=>`<button class="cdot" data-col="${c}" aria-pressed="${st.col===c}" title="${c}" style="background:${COL[c]}"></button>`).join('')+
  `<span class="sp"></span><span class="count">${filtered().length} styles</span><select id="sort" aria-label="Sort"><option value="new"${st.sort==='new'?' selected':''}>Newest</option><option value="low"${st.sort==='low'?' selected':''}>Price: low to high</option><option value="high"${st.sort==='high'?' selected':''}>Price: high to low</option></select>`;
 const L=filtered();
 $('#grid').innerHTML=L.length?L.map(card).join(''):`<div class="empty" style="grid-column:1/-1">Nothing matches. <button class="lnk" data-reset="1">Clear filters</button></div>`;
 $('#ccount').textContent=`${P.length} styles · ${P.reduce((a,p)=>a+p.col.length,0)} colourways · priced per piece, sold by the series`;
 $('#sort').onchange=e=>{st.sort=e.target.value;renderGrid()};
 renderNav();
}
/* billboard */
let si=0,timer;
function renderBB(){
 $('#slides').innerHTML=SLIDES.map((s,i)=>`<div class="slide${i===si?' on':''}"><img src="${im(s.img)}" alt=""><img src="${im(s.img2)}" alt=""><span class="tag">${esc(s.code)} · tap to view</span></div>`).join('');
 $('#dots').innerHTML=SLIDES.map((s,i)=>`<button class="${i===si?'on':''}" data-dot="${i}" aria-label="Slide ${i+1}"></button>`).join('');
 const s=SLIDES[si]; $('#bbk').textContent=s.k; $('#bbh').textContent=s.h; $('#bbp').textContent=s.p;
}
function go(i){si=(i+SLIDES.length)%SLIDES.length;document.querySelectorAll('.slide').forEach((el,j)=>el.classList.toggle('on',j===si));document.querySelectorAll('#dots button').forEach((el,j)=>el.classList.toggle('on',j===si));const s=SLIDES[si];$('#bbk').textContent=s.k;$('#bbh').textContent=s.h;$('#bbp').textContent=s.p;restart()}
function restart(){clearInterval(timer);timer=setInterval(()=>go(si+1),6500)}
/* product sheet */
let cur=null;
function openP(code,colour){
 const p=byCode(code); if(!p)return; cur={p,col:colour||p.col[0],q:1,img:0};
 drawP(); $('#pov').classList.add('on'); document.body.style.overflow='hidden';
 try{history.replaceState(null,'','#'+p.c.replace(/\s+/g,'-'))}catch(e){}
}
function pImgs(){const p=cur.p;const L=[...p.img];const ci=p.cimg&&p.cimg[cur.col];if(ci&&!L.includes(ci))L.unshift(ci);return L}
function drawP(){
 const p=cur.p, L=pImgs(), have=seriesOf(p.c), tot=have+cur.q, t=tierFor(tot), u=unit(p,tot);
 const ci=p.cimg&&p.cimg[cur.col]; const mainImg=cur.img==null?L[0]:L[Math.min(cur.img,L.length-1)];
 $('#sheet').innerHTML=`<div class="gal"><button class="x" data-close="p" aria-label="Close"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
  <div class="main"><img src="${im(mainImg)}" alt="${esc(p.n)}"></div>
  <div class="thumbs">${L.map((n,i)=>`<button data-thumb="${i}" aria-pressed="${n===mainImg}"><img src="${im(n)}" alt=""></button>`).join('')}</div></div>
 <div class="info">
  <div><div class="code">${esc(p.c)} · ${esc(CATS.find(c=>c.k===p.cat).n)}</div><h2>${esc(p.n)}</h2></div>
  <div style="display:flex;align-items:baseline;gap:12px;flex-wrap:wrap"><span style="font:700 28px 'Inter Tight',Inter,sans-serif">${money(u)}</span><span style="color:var(--ink3)">per piece${t[2]?` · <s>${money(p.p)}</s> bulk price`:''}</span></div>
  <div><div class="lbl">Colour · ${esc(cur.col.toLowerCase())}</div><div class="cols">${p.col.map(c=>`<button data-pcol="${esc(c)}" aria-pressed="${c===cur.col}"><i style="background:${COL[c]||'#ccc'}"></i>${esc(c.charAt(0)+c.slice(1).toLowerCase())}</button>`).join('')}</div></div>
  <div><div class="lbl">One series = 6 pieces</div><div class="series">${SERIES.map(([s,n])=>`<div><b>${n}</b><span>${s}</span></div>`).join('')}</div></div>
  <div><div class="lbl">Bulk prices for this style (all colours count)</div><table class="tiers">${TIERS.map(([a,b,d])=>`<tr class="${t[0]===a?'act':''}"><td>${b>1e8?a+'+ series':a+' to '+b+' series'}${t[0]===a?' · you are here':''}</td><td>${money(p.p*(1-d))} / piece</td></tr>`).join('')}</table></div>
  <div class="det"><div><span>Fabric</span><span>${esc(p.fab)}</span></div><div><span>Sizes</span><span>S, M, L, XL, XXL</span></div><div><span>In your order</span><span>${have?have+' series of this style':'Not yet'}</span></div></div>
  <div class="pbar"><div class="qty"><button data-pq="-1" aria-label="Fewer">−</button><span>${cur.q}</span><button data-pq="1" aria-label="More">+</button></div>
   <button class="btn dark" style="flex:1" data-padd="1">Add ${cur.q} series · ${money(u*6*cur.q)}</button></div>
  <div class="note" style="text-align:left">${cur.q*6} pieces of ${esc(cur.col.toLowerCase())}. ${t[2]?'Bulk price applied.':`Order ${10-tot>0?10-tot:0} more series of this style for ${money(p.p*.94)} a piece.`}</div>
 </div>`;
}
function closeAll(){document.querySelectorAll('.ov').forEach(o=>o.classList.remove('on'));document.body.style.overflow='';try{history.replaceState(null,'',location.pathname+location.search)}catch(e){}}
/* order */
function add(code,colour,q){
 const p=byCode(code); colour=colour||p.col[0];
 const l=cart.find(x=>x.c===code&&x.col===colour); if(l)l.q+=q; else cart.push({c:code,col:colour,q});
 save(); counts(); toast(`<span>Added ${q} series · ${esc(p.n)}, ${esc(colour.toLowerCase())}</span><button class="lnk" style="color:#fff;border-color:#fff" data-go="order">View order</button>`);
 const ob=$('#ob'); ob.classList.remove('bump'); void ob.offsetWidth; ob.classList.add('bump');
}
function counts(){const n=cart.reduce((a,l)=>a+l.q,0);$('#obn').textContent=n;$('#mbn').textContent=n;$('#mbn').style.display=n?'':'none'}
function totals(){
 let pcs=0,sub=0,full=0;
 cart.forEach(l=>{const p=byCode(l.c);const n=seriesOf(l.c);pcs+=l.q*6;sub+=unit(p,n)*6*l.q;full+=p.p*6*l.q});
 return {pcs,sub,full,ser:cart.reduce((a,l)=>a+l.q,0)};
}
let sent=null;
function drawOrder(){
 if(sent){$('#drawer').innerHTML=`<div class="dh"><h3>Order sent</h3><button data-close="d" aria-label="Close"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
  <div class="db"><div class="done"><div class="tick"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="m5 12 5 5 9-10"/></svg></div><h4>Square has your order</h4><p>Order <b>${sent.no}</b> · ${sent.ser} series · ${sent.pcs} pieces · ${money(sent.sub)}</p><p>They will confirm stock, delivery and payment with you on WhatsApp, usually within the day.</p><p style="color:var(--ink3);font-size:13px;margin-top:14px">Preview: nothing was really sent.</p></div></div>
  <div class="df"><button class="btn dark" data-new="1">Start a new order</button></div>`;return}
 const T=totals();
 $('#drawer').innerHTML=`<div class="dh"><h3>Your order</h3><button data-close="d" aria-label="Close"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
 <div class="db">${cart.length?cart.map((l,i)=>{const p=byCode(l.c);const n=seriesOf(l.c);const u=unit(p,n);const ci=(p.cimg&&p.cimg[l.col])||p.img[0];
  return `<div class="ln"><img src="${im(ci)}" alt=""><div><div class="t">${esc(p.n)}</div><div class="s">${esc(p.c)} · ${esc(l.col.toLowerCase())} · ${l.q*6} pcs</div><div style="display:flex;align-items:center"><div class="mini"><button data-lq="${i}" data-d="-1" aria-label="Fewer">−</button><span>${l.q}</span><button data-lq="${i}" data-d="1" aria-label="More">+</button></div><button class="rm" data-rm="${i}">Remove</button></div></div><div style="text-align:right"><b>${money(u*6*l.q)}</b><div class="s">${money(u)}/pc</div></div></div>`}).join(''):
  `<div class="empty">Your order is empty.<br><button class="btn line" style="margin-top:14px" data-go="catalog">Browse the collection</button></div>`}</div>
 ${cart.length?`<div class="df"><div class="sum"><div><span>${T.ser} series · ${T.pcs} pieces</span><span>${money(T.full)}</span></div>${T.full-T.sub>0.004?`<div class="save"><span>Bulk savings</span><span>−${money(T.full-T.sub)}</span></div>`:''}<div class="g"><span>Total</span><span>${money(T.sub)}</span></div></div>
 <input id="shop" placeholder="Shop name" value="Boutique Hamra" aria-label="Shop name"><textarea id="onote" rows="2" placeholder="Note for Square (delivery day, mixed sizes…)" aria-label="Note"></textarea>
 <button class="btn wa" data-send="1"><svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.8-1.1-4.6-4-4.8-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2.1 1-2.4c.3-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.2 1.4 2.5 1.6.3.1.5.1.7-.1l.9-1.1c.2-.3.4-.2.7-.1l2 1c.3.1.5.2.6.3.1.2.1.7-.1 1.3Z"/></svg>Send order to Square on WhatsApp</button>
 <div class="note">No payment here. Square confirms everything with you.</div></div>`:''}`;
}
function openOrder(){drawOrder();$('#dov').classList.add('on');document.body.style.overflow='hidden'}
let tt;function toast(h){const t=$('#toast');t.innerHTML=h;t.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('on'),2600)}
function setQ(v){st.q=v;$('#q').value=v;$('#q2').value=v;renderGrid()}
/* events */
document.addEventListener('click',e=>{
 const el=e.target.closest('button,a'); if(!el)return;
 const d=el.dataset;
 if(d.open){e.preventDefault();openP(d.open);return}
 if(d.msg){e.preventDefault();toast(`<span>${esc(d.msg)}</span>`);return}
 if(d.jump){e.preventDefault();$('#'+d.jump).scrollIntoView({behavior:'smooth'});return}
 if(d.add){add(d.add,null,1);return}
 if(d.cat){e.preventDefault();st.cat=d.cat;renderGrid();if(d.scroll||el.closest('nav.cats')||el.closest('footer'))$('#catalog').scrollIntoView({behavior:'smooth'});return}
 if(d.col!==undefined&&el.classList.contains('cdot')){st.col=st.col===d.col?'':d.col;renderGrid();return}
 if(d.reset){st={cat:'all',col:'',sort:'new',q:''};setQ('');return}
 if(d.dot){go(+d.dot);return}
 if(d.rail){const r=$('#rail');r.scrollBy({left:+d.rail*r.clientWidth*.75,behavior:'smooth'});return}
 if(d.close){closeAll();return}
 if(d.thumb){cur.img=+d.thumb;drawP();return}
 if(d.pcol){cur.col=d.pcol;cur.img=0;drawP();return}
 if(d.pq){cur.q=Math.max(1,cur.q+ +d.pq);drawP();return}
 if(d.padd){add(cur.p.c,cur.col,cur.q);closeAll();return}
 if(d.lq){const l=cart[+d.lq];l.q=Math.max(1,l.q+ +d.d);save();counts();drawOrder();return}
 if(d.rm){cart.splice(+d.rm,1);save();counts();drawOrder();return}
 if(d.send){const T=totals();sent={...T,no:'SQ-'+String(Math.floor(1040+Math.random()*900))};cart=[];save();counts();drawOrder();return}
 if(d.new){sent=null;drawOrder();return}
 if(d.go){e.preventDefault();document.querySelectorAll('#mbar button').forEach(b=>b.classList.toggle('on',b.dataset.go===d.go));
  if(d.go==='order'){closeAll();openOrder();return}
  closeAll();
  if(d.go==='home'){window.scrollTo({top:0,behavior:'smooth'});return}
  if(d.go==='catalog'){$('#catalog').scrollIntoView({behavior:'smooth'});return}
  if(d.go==='search'){const q2=$('#q2');q2.scrollIntoView({behavior:'smooth',block:'center'});setTimeout(()=>q2.focus(),350);return}
 }
});
$('#ob').onclick=openOrder;
$('#bprev').onclick=()=>go(si-1);$('#bnext').onclick=()=>go(si+1);
$('#bbgo').onclick=()=>$('#catalog').scrollIntoView({behavior:'smooth'});
$('#bbp2').onclick=()=>openP(SLIDES[si].code);$('#slides').onclick=()=>openP(SLIDES[si].code);
['#q','#q2'].forEach(s=>$(s).addEventListener('input',e=>{setQ(e.target.value);if(e.target.value.length===1)$('#catalog').scrollIntoView({behavior:'smooth'})}));
document.querySelectorAll('.ov').forEach(o=>o.addEventListener('click',e=>{if(e.target===o)closeAll()}));
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeAll();if(!$('#pov').classList.contains('on')&&!$('#dov').classList.contains('on')){if(e.key==='ArrowRight'&&document.activeElement.closest&&document.activeElement.closest('#bb'))go(si+1)}});
renderNav();renderBB();renderTiles();renderRail();renderLook();renderGrid();counts();restart();
const h=location.hash.slice(1).replace(/-/g,' ');if(h&&byCode(h))openP(h);
window.__openP=openP;window.__openOrder=openOrder;window.__add=add;
}
