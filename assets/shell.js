/* MORIS shared shell: live market data, layout, wallet UI, helpers.
   Market data: LI.FI token API (prices) + GeckoTerminal (24h change, volume, liquidity, charts).
   Wallet + transactions: assets/web3.js (viem, EIP-6963 wallets). */
(function(){
const M = window.MORIS = {};
M.SOURCE_URL = 'https://github.com/MorisMarkets/moris-app'; /* public source code repository */
M.cfg = Object.assign({integrator:'moris',seasonStart:'2026-11-01',seasonWeeks:12,pointsPerUsd:0.1,defaultSlippage:0.01,priceImpactWarn:3,priceImpactBlock:15,borrowLimit:0.9,healthAlert:1.3}, window.MORIS_CONFIG||{});
M.seasonStart = ()=>Math.floor(Date.parse(M.cfg.seasonStart+'T00:00:00Z')/1000);
M.points = usd=>Math.floor(usd*M.cfg.pointsPerUsd);
const W3_URL = new URL('assets/web3.js?v=24', document.baseURI).href;
M.w3p = import(W3_URL).then(m=>(M.w3=m));
const ZERO='0x0000000000000000000000000000000000000000', USDG_ADDR='0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';
let WETH_GECKO=null;

/* ---------------- storage ---------------- */
M.store={get(k){try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}},set(k,v){try{v==null?localStorage.removeItem(k):localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
const ss={get(k){try{return JSON.parse(sessionStorage.getItem(k))}catch(e){return null}},set(k,v){try{sessionStorage.setItem(k,JSON.stringify(v))}catch(e){}}};

/* ---------------- sectors ---------------- */
const SECT={ETFs:'SPY QQQ SGOV SOXX XLK SPMO EWY',Commodities:'SLV USO',Finance:'COIN CRCL MSTR SOFI NU FUTU HOOD',
  Consumer:'AMZN COST LULU ELF CELH CCL NFLX RBLX TTWO GME BABA SHOP F RIVN',Energy:'XOM BE FLNC NNE PR CLSK IREN APLD USAR',
  Industrials:'BA UPS RKLB ASTS LUNR RDW SPCX GLW',Healthcare:'LLY'};
const sectorOf=s=>{for(const[k,v]of Object.entries(SECT))if(v.split(' ').includes(s))return k;return 'Tech'};
const COLORS=['#7ef0a8','#ffb38a','#fff8f2','#8ab4ff','#ffd36b','#c7a8ff','#6fd6ff','#ff7a7a','#d4ff5a','#ff9d9d'];
const colorOf=s=>COLORS[[...s].reduce((a,c)=>a+c.charCodeAt(0),0)%COLORS.length];
const LOCAL_LOGOS=new Set('AAOI AAPL AMAT AMD AMZN APLD ASML ASTS AVGO BA BABA BE CBRS CCL CELH CLSK COIN COST CRCL CRWD CRWV DDOG DELL ELF ETH EWY F FLNC FUTU GLD GLW GME GOOGL HOOD INOD INTC INTU IONQ IREN JPM KO LITE LLY LULU LUNR MDB META MRVL MSFT MSTR MU MXL NBIS NFLX NNE NOW NU NVDA NVTS ORCL P PENG PLTR POET PR QBTS QCOM QQQ QUBT RBLX RDDT RDW RGTI RIVN RKLB SATS SGOV SHOP SLV SMCI SNDK SOFI SOXX SPCX SPMO SPY TSEM TSLA TSM TTWO UMC UPS USAR USDG USO V WDAY XLK XNDU XOM ZM ZS'.split(' ')); /* files in assets/logos — initials show for anything else */

/* ---------------- live market data ---------------- */
M.tokens=[];M.subs=[];M.onTick=f=>M.subs.push(f);
M.bySym=s=>M.tokens.find(t=>t.s===String(s||'').toUpperCase())||null;
M.byAddr=a=>M.tokens.find(t=>t.addr.toLowerCase()===String(a||'').toLowerCase())||null;
M.stocks=()=>M.tokens.filter(t=>t.kind==='stock');
async function fetchLifi(){
  const c=ss.get('moris_lifi');if(c&&Date.now()-c.t<60000)return c.d;
  const r=await fetch('https://li.quest/v1/tokens?chains=4663');if(!r.ok)throw new Error('Price feed unavailable ('+r.status+')');
  const all=(await r.json()).tokens['4663']||[];
  const keep=all.filter(t=>/cdn\.robinhood\.com/.test(t.logoURI||'')||t.address===ZERO||t.symbol==='WETH'||t.address.toLowerCase()===USDG_ADDR.toLowerCase())
    .map(t=>({s:t.symbol,n:t.name,addr:t.address,dec:t.decimals,p:+t.priceUSD||0,logo:t.logoURI}));
  ss.set('moris_lifi',{t:Date.now(),d:keep});return keep;
}
/* GeckoTerminal (free, ~30 req/min): cached + retried on 429 */
const gkMem={};
M.gecko=async(path,ttl=60000)=>{
  const hit=gkMem[path]||ss.get('gk:'+path);if(hit&&Date.now()-hit.t<ttl)return hit.d;
  for(let i=0;i<4;i++){
    let r;try{r=await fetch('https://api.geckoterminal.com/api/v2/networks/robinhood/'+path,{headers:{accept:'application/json'}})}
    catch(e){r={status:429}} /* rate-limited responses arrive without CORS headers */
    if(r.status===429){await new Promise(x=>setTimeout(x,2500*(i+1)));continue}
    if(!r.ok)throw new Error('Market data unavailable ('+r.status+')');
    const d=await r.json();gkMem[path]={t:Date.now(),d};if(JSON.stringify(d).length<200000)ss.set('gk:'+path,{t:Date.now(),d});return d;
  }
  throw new Error('Market data is busy — retrying shortly');
};
async function fetchGecko(addrs){
  const c=ss.get('moris_gk');if(c&&Date.now()-c.t<120000)return c.d;
  const out={};
  for(let i=0;i<addrs.length;i+=30){
    try{const d=await M.gecko(`tokens/multi/${addrs.slice(i,i+30).join(',')}?include=top_pools`,110000);
      const pools={};(d.included||[]).forEach(p=>pools[p.id]=p.attributes);
      d.data.forEach(t=>{const pid=t.relationships?.top_pools?.data?.[0]?.id;const pa=pools[pid]||{};
        out[t.attributes.address.toLowerCase()]={c:pa.price_change_percentage?+pa.price_change_percentage.h24:null,c1:pa.price_change_percentage?+pa.price_change_percentage.h1:null,
          v:+(t.attributes.volume_usd?.h24||0),liq:+(pa.reserve_in_usd||0),pool:pid?pid.replace(/^robinhood_/,''):null,poolName:pa.name||''}});
    }catch(e){}
  }
  ss.set('moris_gk',{t:Date.now(),d:out});return out;
}
let gkLast={};
function build(base,gk){
  M.tokens=base.map(t=>{const g=gk[String(t.addr===ZERO?WETH_GECKO:t.addr).toLowerCase()]||{};
    const kind=t.addr===ZERO||t.s==='USDG'?'crypto':'stock';
    return {...t,kind,sec:kind==='crypto'?'Crypto':sectorOf(t.s),col:colorOf(t.s),c:g.c??null,c1:g.c1??null,v:g.v||0,liq:g.liq||0,pool:g.pool||null,poolName:g.poolName||''}})
    .sort((a,b)=>b.v-a.v);
  M.usdg=M.byAddr(USDG_ADDR);M.eth=M.byAddr(ZERO);
}
/* Prices (LI.FI) render immediately; 24h change/volume/liquidity (GeckoTerminal) fill in when they arrive. */
async function load(){
  const raw=await fetchLifi();
  const weth=raw.find(t=>t.s==='WETH');WETH_GECKO=weth?weth.addr:null;
  const base=raw.filter(t=>t.s!=='WETH');
  const cached=ss.get('moris_gk');build(base,(cached&&cached.d)||gkLast);
  M.marketData=fetchGecko(base.map(t=>t.addr===ZERO?WETH_GECKO:t.addr).filter(Boolean))
    .then(gk=>{gkLast=gk;build(base,gk);M.subs.forEach(f=>{try{f()}catch(e){console.error(e)}})}).catch(()=>{});
}
M.ready=load().catch(e=>{console.error(e);M.loadError=e;});
setInterval(async()=>{try{await load();M.subs.forEach(f=>f())}catch(e){}},60000);

/* baskets: themes built from stock tokens that trade on Robinhood Chain */
M.baskets=[
  {id:'mag7',name:'Mega-cap Tech',type:'Theme',desc:'The largest US tech names, equal weighted.',hold:[['AAPL',15],['MSFT',15],['NVDA',15],['GOOGL',14],['AMZN',14],['META',14],['TSLA',13]]},
  {id:'ai',name:'AI Compute',type:'Theme',desc:'Chips, memory and the infrastructure behind AI.',hold:[['NVDA',25],['AMD',15],['TSM',15],['AVGO',15],['MU',15],['PLTR',15]]},
  {id:'fin',name:'Onchain Finance',type:'Theme',desc:'Companies building the bridge between Wall Street and crypto.',hold:[['COIN',30],['CRCL',30],['MSTR',20],['SOFI',20]]},
  {id:'quantum',name:'Quantum',type:'Theme',desc:'Pure-play quantum computing companies.',hold:[['IONQ',30],['QBTS',25],['RGTI',25],['QUBT',20]]},
  {id:'space',name:'Space Economy',type:'Theme',desc:'Launch, satellites and lunar infrastructure.',hold:[['RKLB',35],['ASTS',30],['LUNR',20],['RDW',15]]},
  {id:'aw',name:'All-Weather',type:'Strategy',desc:'Broad equity, Nasdaq, T-bills and silver.',hold:[['SPY',40],['QQQ',20],['SGOV',30],['SLV',10]]},
];

M.posts = [
  {id:'24-7-price-discovery',t:'What 24/7 stock trading changes about price discovery',cat:'Markets',d:'Nov 12, 2026',min:6,
   ex:'When the market never closes, the opening auction stops being the only moment of truth.',
   body:['For a century, the opening bell did a lot of quiet work. Overnight news piled up, and the opening auction turned all of it into a single price in a few seconds.',
         'Stock tokens on Robinhood Chain trade around the clock, so that pile never forms. News can be priced as it arrives — at 10 PM, on a Sunday, during a holiday.',
         'Liquidity still has a rhythm, even when the market is always open. Outside traditional hours pools can be thinner, so price impact on larger orders can be higher.',
         'That is why MORIS shows the estimated amount you receive, the route and every fee before you sign — so you can see the rhythm instead of guessing.']},
  {id:'routing-includes-bridge',t:'Why best-price routing on Robinhood Chain has to include the bridge',cat:'Routing',d:'Oct 03, 2026',min:5,
   ex:'The cheapest swap is not the cheapest trade if you paid too much to get there.',
   body:['Most routers compare prices on a single chain. But most people arriving on Robinhood Chain are coming from somewhere else.',
         'If the bridge costs more than the swap saves, the "best price" was not the best trade. MORIS quotes the full path — bridge, swap and fees — through the LI.FI routing network.',
         'Routes are ranked by what you actually receive. That number is shown before you sign, so the order you approve is the order you get, within your slippage limit.']},
  {id:'collateral-ltv',t:'Stock tokens as collateral: picking a safe loan-to-value',cat:'Borrow',d:'Aug 21, 2026',min:7,
   ex:'Borrowing against stocks is powerful. Here is how to keep it boring.',
   body:['Borrowing against your stock tokens lets you unlock USDG without selling. On MORIS, loans run on Morpho Blue markets deployed on Robinhood Chain.',
         'The most useful number is your loan-to-value, or LTV. Each Morpho market has a liquidation LTV (LLTV); if your LTV reaches it, your position can be liquidated.',
         'A good rule of thumb: stay well below the maximum. MORIS shows your health factor live and warns you before you borrow close to the limit.']},
  {id:'how-moris-executes',t:'How MORIS executes a trade, step by step',cat:'Engine',d:'Jul 09, 2026',min:6,
   ex:'From the quote to the onchain receipt — what happens when you press Buy.',
   body:['When you enter an amount, MORIS asks the LI.FI API for a quote. LI.FI compares DEX aggregators such as KyberSwap, Paraswap and OpenOcean on Robinhood Chain and returns the best route.',
         'If the token you pay with needs an approval, your wallet asks for it first — for the exact amount only. Then you sign the swap itself.',
         'MORIS waits for the transaction receipt from Robinhood Chain and shows a link to the block explorer. Nothing is held by MORIS at any point.']},
  {id:'baskets-explained',t:'Baskets, explained: owning a theme instead of a ticker',cat:'Product',d:'Jun 18, 2026',min:5,
   ex:'How MORIS baskets work and what you actually own.',
   body:['A MORIS basket is not a fund. When you buy one, MORIS swaps your USDG into each stock token in the basket\'s weights, and every token lands directly in your wallet.',
         'Each holding is a separate swap you sign in your wallet. That means you can sell a single holding, add to another, or keep the basket exactly as designed.']},
];

/* ---------------- helpers ---------------- */
M.$ = s=>document.querySelector(s);
M.$$ = s=>[...document.querySelectorAll(s)];
M.usd = (n,d=2)=>{n=Number(n)||0;if(Math.abs(n)>0&&Math.abs(n)<0.01&&d===2)d=4;return (n<0?'-$':'$')+Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d})};
M.num = (n,d=2)=>Number(n||0).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
M.amt = n=>{n=Number(n)||0;return n===0?'0':n<0.0001?'<0.0001':M.num(n,n<1?6:n<1000?4:2)};
M.big = n=>!n?'—':n>=1e12?'$'+(n/1e12).toFixed(2)+'T':n>=1e9?'$'+(n/1e9).toFixed(2)+'B':n>=1e6?'$'+(n/1e6).toFixed(2)+'M':n>=1e3?'$'+(n/1e3).toFixed(1)+'K':'$'+M.num(n,0);
M.pct = n=>n==null||isNaN(n)?'—':(n>0?'+':'')+Number(n).toFixed(2)+'%';
M.cls = n=>n==null?'muted':n<0?'dn':'up';
M.logoErr = img=>{const fb=img.dataset.fb;if(fb&&img.src!==fb&&!img.dataset.tried){img.dataset.tried=1;img.src=fb}else img.remove()};
M.tk = (sym,sm)=>{const t=M.bySym(sym)||{col:colorOf(sym||'?'),logo:''};
  const src=LOCAL_LOGOS.has(sym)?`assets/logos/${sym}.png?v=2`:'';const fb='';
  const init=String(sym||'?').slice(0,sym&&sym.length>3?2:3);
  return `<span class="tk${sm?' sm':''}" style="background:${t.col}">${M.esc(init)}${src&&!/unknown\.svg/.test(src)?`<img src="${src}" alt="${M.esc(sym)}" data-fb="${fb}" onerror="MORIS.logoErr(this)">`:''}</span>`};
M.param = k=>new URLSearchParams(location.search).get(k);
M.esc = s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
M.spark = (vals,w=110,h=34,col)=>{if(!vals||vals.length<2)return '';const mn=Math.min(...vals),mx=Math.max(...vals);const pts=vals.map((v,i)=>`${(i/(vals.length-1)*w).toFixed(1)},${(h-3-(v-mn)/(mx-mn||1)*(h-6)).toFixed(1)}`).join(' ');
  const c=col||(vals[vals.length-1]>=vals[0]?'var(--up)':'var(--rose)');return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${pts}" fill="none" stroke="${c}" stroke-width="1.6" stroke-linejoin="round"/></svg>`};
M.ago = ts=>{const s=(Date.now()-new Date(ts).getTime())/1000;return s<60?'just now':s<3600?Math.floor(s/60)+'m ago':s<86400?Math.floor(s/3600)+'h ago':Math.floor(s/86400)+'d ago'};
M.debounce=(f,ms)=>{let t;return(...a)=>{clearTimeout(t);t=setTimeout(()=>f(...a),ms)}};
M.loading = (n=3)=>Array.from({length:n},()=>'<div class="skel"></div>').join('');

/* toast */
M.toast = (msg,opt={})=>{let box=M.$('.toast-box');if(!box){box=document.createElement('div');box.className='toast-box';document.body.appendChild(box)}
  const t=document.createElement('div');t.className='toast'+(opt.error?' err':'');t.innerHTML=M.esc(msg)+(opt.link?` <a href="${opt.link}" target="_blank" rel="noopener" class="lime">View ↗</a>`:'');box.appendChild(t);
  setTimeout(()=>{t.style.opacity=0;t.style.transition='.3s';setTimeout(()=>t.remove(),300)},opt.error?7000:5000)};
M.fail = e=>{console.error(e);M.toast(M.w3?M.w3.friendlyError(e):(e.message||String(e)),{error:true})};

/* modal */
M.modal = (html,opt={})=>{let bg=M.$('#modalBg');if(!bg){bg=document.createElement('div');bg.id='modalBg';bg.className='modal-bg';document.body.appendChild(bg);
  bg.addEventListener('click',e=>{if(e.target===bg&&!bg.dataset.lock)M.closeModal()})}
  bg.dataset.lock=opt.lock?'1':'';
  bg.innerHTML=`<div class="modal" role="dialog" aria-modal="true">${opt.lock?'':'<button class="x" aria-label="Close" onclick="MORIS.closeModal()">✕</button>'}${html}</div>`;bg.classList.add('open');return bg};
M.closeModal = ()=>{const bg=M.$('#modalBg');if(bg){bg.classList.remove('open');bg.dataset.lock=''}};
addEventListener('keydown',e=>{if(e.key==='Escape'){const bg=M.$('#modalBg');if(!bg||!bg.dataset.lock)M.closeModal();M.$$('.drawer.open').forEach(d=>d.classList.remove('open'))}});

/* multi-step transaction progress */
M.progress = (title,steps)=>{
  M.modal(`<h3>${M.esc(title)}</h3><p class="muted" style="font-size:13px;margin:6px 0 14px">Confirm each step in your wallet. Keep this window open.</p>
    <div class="tx-steps">${steps.map((s,i)=>`<div class="tx-step" data-i="${i}"><span class="n">${i+1}</span><div class="grow">${M.esc(s)}<small></small></div></div>`).join('')}</div>
    <div id="txFoot" style="margin-top:16px"></div>`,{lock:true});
  const el=i=>M.$(`.tx-step[data-i="${i}"]`);
  return {
    active(i,msg){M.$$('.tx-step').forEach((s,k)=>{if(k<i){s.classList.add('done');s.classList.remove('act');s.querySelector('.n').textContent='✓'}});const s=el(i);if(s){s.classList.add('act');if(msg!=null)s.querySelector('small').textContent=msg}},
    note(i,msg){const s=el(i);if(s)s.querySelector('small').textContent=msg},
    done(msg,link){M.$$('.tx-step').forEach(s=>{s.classList.add('done');s.classList.remove('act');s.querySelector('.n').textContent='✓'});
      M.$('#txFoot').innerHTML=`<div class="callout ok">✓ ${M.esc(msg)}</div><div style="display:flex;gap:8px;margin-top:12px">${link?`<a class="btn btn-ghost" style="flex:1" href="${link}" target="_blank" rel="noopener">View transaction ↗</a>`:''}<button class="btn btn-light" style="flex:1" onclick="MORIS.closeModal()">Done</button></div>`;M.$('#modalBg').dataset.lock=''},
    fail(e){M.$$('.tx-step.act').forEach(s=>{s.classList.add('bad');s.querySelector('.n').textContent='!'});
      M.$('#txFoot').innerHTML=`<div class="callout bad">${M.esc(M.w3?M.w3.friendlyError(e):e.message)}</div>${e.hash?`<a class="btn btn-ghost btn-block" style="margin-top:10px" href="${M.w3.explorerTx(e.hash)}" target="_blank" rel="noopener">View transaction ↗</a>`:''}<button class="btn btn-light btn-block" style="margin-top:10px" onclick="MORIS.closeModal()">Close</button>`;M.$('#modalBg').dataset.lock=''}
  };
};

/* ---------------- wallet ---------------- */
M.wallet={addr:null,listeners:[],on(f){this.listeners.push(f)}};
M.short = a=>a?a.slice(0,6)+'…'+a.slice(-4):'';
M.w3p.then(w3=>{
  w3.onAccount(a=>{M.wallet.addr=a;if(!a)M.store.set('moris_wallet_rdns',null);M.renderWallet();M.wallet.listeners.forEach(f=>{try{f(a)}catch(e){console.error(e)}})});
  const rd=M.store.get('moris_wallet_rdns');if(rd)w3.reconnect(rd).catch(()=>{});
}).catch(e=>console.error('web3 failed to load',e));
/* Terms + eligibility: asked once per browser before the first wallet connection */
const TERMS_V='2026-11';
M.termsOk = ()=>(M.store.get('moris_terms')||{}).v===TERMS_V;
M.askTerms = ()=>new Promise(res=>{
  M.modal(`<h3>Before you connect</h3><p class="muted" style="margin:6px 0 14px;font-size:14px">MORIS is a non-custodial interface to third-party protocols on Robinhood Chain. Please confirm:</p>
    <label class="kv" style="gap:10px;align-items:flex-start;cursor:pointer;justify-content:flex-start"><input type="checkbox" id="tc1" style="accent-color:var(--lime);margin-top:3px"><span>I have read and agree to the <a class="lime" href="legal.html#terms" target="_blank">Terms of service</a> and <a class="lime" href="legal.html#risk" target="_blank">Risk disclosure</a>.</span></label>
    <label class="kv" style="gap:10px;align-items:flex-start;cursor:pointer;justify-content:flex-start"><input type="checkbox" id="tc2" style="accent-color:var(--lime);margin-top:3px"><span>I am not a resident of, or located in, a jurisdiction where using stock tokens is prohibited or restricted (for example, the United States), and I am not a sanctioned person.</span></label>
    <button class="btn btn-lime btn-block btn-lg" id="tcGo" style="margin-top:14px" disabled>Continue</button>`);
  const upd=()=>{M.$('#tcGo').disabled=!(M.$('#tc1').checked&&M.$('#tc2').checked)};M.$('#tc1').onchange=upd;M.$('#tc2').onchange=upd;
  M.$('#tcGo').onclick=()=>{M.store.set('moris_terms',{v:TERMS_V,t:Date.now()});res(true)};
  const bg=M.$('#modalBg');const obs=new MutationObserver(()=>{if(!bg.classList.contains('open')){obs.disconnect();res(M.termsOk())}});obs.observe(bg,{attributes:true,attributeFilter:['class']});
});
M.connect = async(then)=>{
  if(!M.termsOk()&&!(await M.askTerms()))return;
  const w3=await M.w3p;
  dispatchEvent(new Event('eip6963:requestProvider'));await new Promise(r=>setTimeout(r,150));
  const ws=w3.wallets();
  const mobile=/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const injected=ws.filter(w=>w.info.rdns!=='walletconnect'),wc=ws.find(w=>w.info.rdns==='walletconnect');
  const isOkx=w=>w.info.rdns===w3.OKX_RDNS||/okx/i.test(w.info.name);
  const ini=n=>`<i>${M.esc(n.replace(/[^A-Za-z0-9]/g,'').slice(0,2)||'◎')}</i>`;
  const ico=(icon,name)=>icon?`<img src="${M.esc(icon)}" alt="" width="34" height="34" style="border-radius:10px">`:ini(name);
  const btn=w=>`<button class="wallet-opt" data-r="${M.esc(w.info.rdns)}">${ico(w.info.icon,w.info.name)}${M.esc(w.info.name)}<small>${M.esc(w.info.hint||'Detected')}</small></button>`;
  const link=(name,href,hint,icon,blank)=>`<a class="wallet-opt" href="${M.esc(href)}"${blank?' target="_blank" rel="noopener"':''}>${ico(icon,name)}${M.esc(name)}<small>${hint}</small></a>`;
  const sec=t=>`<div class="label" style="margin:16px 0 2px">${t}</div>`;
  const INSTALL=[['OKX Wallet','https://www.okx.com/web3',w3.OKX_ICON],['MetaMask','https://metamask.io/download/'],['Rabby','https://rabby.io'],['Coinbase Wallet','https://www.coinbase.com/wallet/downloads'],['Trust Wallet','https://trustwallet.com/download']];
  const detected=[...injected].sort((a,b)=>(isOkx(b)?1:0)-(isOkx(a)?1:0));
  let html=`<h3>Connect a wallet</h3><p class="muted" style="margin:6px 0 4px;font-size:14px">Any EVM wallet works. MORIS is non-custodial — your keys never leave your wallet.</p>`;
  if(detected.length)html+=sec(mobile?'In this wallet':'Detected in this browser')+detected.map(btn).join('');
  if(mobile&&!detected.length)html+=sec('Open MORIS in your wallet app')+w3.mobileDeepLinks().map(([n,h])=>link(n,h,'Open app ↗',/OKX/.test(n)?w3.OKX_ICON:'',false)).join('');
  if(wc)html+=sec(mobile?'Any other wallet':'Phone or other wallet')+btn(wc);
  const missing=INSTALL.filter(([n])=>!detected.some(w=>w.info.name.toLowerCase()===n.toLowerCase()));
  if(!mobile&&missing.length)html+=detected.length
    ?`<details style="margin-top:14px"><summary class="muted" style="cursor:pointer;font-size:13px">Don't see your wallet?</summary><p class="muted" style="font-size:12px;margin:8px 0 2px">Any wallet that runs as a browser extension appears above once installed${wc?'; phone wallets connect with WalletConnect':''}.</p>${missing.map(([n,h,i])=>link(n,h,'Install ↗',i,true)).join('')}</details>`
    :sec('No wallet detected — install one, then refresh')+missing.map(([n,h,i])=>link(n,h,'Install ↗',i,true)).join('');
  if(mobile&&!detected.length&&!wc)html+=`<p class="muted" style="font-size:12px;margin-top:12px">Using another wallet app? Open this page from its built-in browser.</p>`;
  html+=`<p class="muted" style="font-size:12px;margin-top:14px">By connecting you agree to the <a href="legal.html#terms" class="lime">Terms</a>. MORIS will ask your wallet to switch to Robinhood Chain.</p>`;
  M.modal(html);
  M.$$('.wallet-opt[data-r]').forEach(b=>b.onclick=async()=>{b.querySelector('small').textContent=b.dataset.r==='walletconnect'?'Opening QR…':'Check your wallet…';if(b.dataset.r==='walletconnect')M.closeModal();
    try{await w3.connect(b.dataset.r);M.store.set('moris_wallet_rdns',b.dataset.r);M.closeModal();M.toast('Wallet connected');then&&then()}
    catch(e){if(b.isConnected)b.querySelector('small').textContent='Detected';M.fail(e)}})};
M.requireWallet = fn=>M.wallet.addr?fn():M.connect(fn);
M.renderWallet = ()=>{M.$$('[data-wallet]').forEach(b=>{if(M.wallet.addr){b.classList.add('on');b.classList.remove('btn-lime');b.innerHTML=`<span style="width:8px;height:8px;border-radius:50%;background:var(--up)"></span>${M.short(M.wallet.addr)}`}
  else{b.classList.remove('on');b.classList.add('btn-lime');b.innerHTML='Connect<span class="long"> wallet</span>'}})};
M.walletMenu = ()=>{if(!M.wallet.addr)return M.connect();
  M.modal(`<h3>Wallet</h3><div class="card" style="margin-top:14px;padding:16px"><div class="label">Connected · Robinhood Chain</div><div class="mono" style="margin-top:6px;word-break:break-all;font-size:13px">${M.wallet.addr}</div></div>
   <div class="grid g2" style="margin-top:12px"><button class="btn btn-ghost" id="cpy">Copy address</button><a class="btn btn-ghost" target="_blank" rel="noopener" href="${M.w3.EXPLORER}/address/${M.wallet.addr}">Explorer ↗</a></div>
   <button class="btn btn-ghost btn-block" id="dis" style="margin-top:8px">Disconnect</button>`);
  M.$('#cpy').onclick=()=>{try{navigator.clipboard.writeText(M.wallet.addr)}catch(e){}M.toast('Address copied')};
  M.$('#dis').onclick=()=>{M.w3.disconnect();M.store.set('moris_wallet_rdns',null);M.closeModal();M.toast('Disconnected from MORIS')}};

/* ---------------- icons ---------------- */
const I = {
  home:'<path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z"/>',
  markets:'<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  trade:'<path d="M7 4v16M7 4l-3 3M7 4l3 3M17 20V4M17 20l-3-3M17 20l3-3"/>',
  baskets:'<path d="M4 9h16l-1.5 10a2 2 0 01-2 1.7h-9a2 2 0 01-2-1.7z"/><path d="M8 9l4-5 4 5"/>',
  bridge:'<path d="M3 17h18M5 17V9m14 8V9M3 9c3 0 6-3 9-3s6 3 9 3"/>',
  borrow:'<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h3"/>',
  points:'<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  docs:'<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  research:'<path d="M4 5h16M4 10h16M4 15h10M4 20h7"/>',
  github:'<path d="M12 2a10 10 0 00-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.56-1.11-4.56-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.5 9.5 0 015 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.93.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0012 2z" fill="currentColor" stroke="none"/>',
  back:'<path d="M15 6l-6 6 6 6"/>',
  menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  earn:'<path d="M12 3v18M17 7.5c0-1.9-2.2-3.5-5-3.5s-5 1.6-5 3.5 2.2 3.5 5 3.5 5 1.6 5 3.5-2.2 3.5-5 3.5-5-1.6-5-3.5"/>',
  history:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  in:'<path d="M12 4v14M6 12l6 6 6-6"/>',out:'<path d="M12 20V6M6 12l6-6 6 6"/>',
};
M.icon = (k,s='')=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ${s}>${I[k]||''}</svg>`;

/* ---------------- app shell ---------------- */
M.appShell = (active)=>{
  const nav=[['app.html','home','Portfolio'],['markets.html','markets','Markets'],['trade.html','trade','Trade'],['baskets.html','baskets','Baskets'],['bridge.html','bridge','Bridge'],['borrow.html','borrow','Borrow'],['earn.html','earn','Earn'],['history.html','history','History'],['points.html','points','Points']];
  const sec=[['docs.html','docs','Docs'],['research.html','research','Research'],[M.SOURCE_URL,'github','Source code'],['index.html','back','Back to home']];
  const main=M.$('#main');
  const app=document.createElement('div');app.className='app';
  app.innerHTML=`<aside class="side" id="side">
      <a href="index.html" class="brand"><img src="assets/moris-mark.png" alt="">moris</a>
      ${nav.map(([h,i,l])=>`<a class="nv${active===i?' on':''}" href="${h}">${M.icon(i)}${l}</a>`).join('')}
      <div class="sep"></div>
      ${sec.map(([h,i,l])=>`<a class="nv" href="${h}"${/^https?:/.test(h)?' target="_blank" rel="noopener"':''}>${M.icon(i)}${l}${/^https?:/.test(h)?' <span style="margin-left:auto;opacity:.5">↗</span>':''}</a>`).join('')}
      <div class="net"><span class="label">Network</span><b>Robinhood Chain</b><span class="muted" style="font-size:11px;font-family:var(--mono)" id="blk"></span></div>
      <div class="demo">Live onchain data · Routing by LI.FI · Loans by Morpho</div>
    </aside>`;
  const wrapper=document.createElement('div');wrapper.className='main';
  wrapper.innerHTML=`<header class="top">
      <button class="btn btn-ghost btn-sm side-toggle" aria-label="Menu" onclick="document.body.classList.toggle('side-open')">${M.icon('menu','width="16" height="16"')}</button>
      <div class="search">${M.icon('search','width="16" height="16" style="opacity:.5"')}<input id="gsearch" placeholder="Search stock tokens…" autocomplete="off"><kbd>/</kbd><div class="sres" id="sres"></div></div>
      <div class="top-r"><button class="chip-net" id="netChip" title="Network">Robinhood Chain</button><button class="btn btn-lime wbtn" data-wallet onclick="MORIS.walletMenu()"></button></div>
    </header>`;
  main.parentNode.insertBefore(app,main);app.appendChild(wrapper);wrapper.appendChild(main);
  main.classList.add('content');
  document.addEventListener('click',e=>{if(document.body.classList.contains('side-open')&&!e.target.closest('.side')&&!e.target.closest('.side-toggle'))document.body.classList.remove('side-open')});
  const inp=M.$('#gsearch'),res=M.$('#sres');let hl=0,list=[];
  const draw=()=>{const q=inp.value.trim().toLowerCase();list=q?M.tokens.filter(t=>t.s.toLowerCase().includes(q)||t.n.toLowerCase().includes(q)).slice(0,8):[];
    res.innerHTML=list.length?list.map((t,i)=>`<a href="trade.html?s=${encodeURIComponent(t.s)}" class="${i===hl?'hl':''}">${M.tk(t.s,1)}<span>${M.esc(t.s)} <span class="muted" style="font-size:12px">${M.esc(t.n)}</span></span><span class="mono" style="font-size:12px">${M.usd(t.p)}</span></a>`).join(''):(q?'<div class="muted" style="padding:10px;font-size:14px">No results</div>':'');
    res.classList.toggle('open',!!q)};
  inp.addEventListener('input',()=>{hl=0;draw()});
  inp.addEventListener('keydown',e=>{if(e.key==='ArrowDown'){hl=Math.min(hl+1,list.length-1);draw();e.preventDefault()}if(e.key==='ArrowUp'){hl=Math.max(hl-1,0);draw();e.preventDefault()}if(e.key==='Enter'&&list[hl])location.href='trade.html?s='+encodeURIComponent(list[hl].s);if(e.key==='Escape'){inp.value='';draw();inp.blur()}});
  inp.addEventListener('blur',()=>setTimeout(()=>res.classList.remove('open'),150));
  addEventListener('keydown',e=>{if(e.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)){e.preventDefault();inp.focus()}});
  M.renderWallet();
  M.w3p.then(w3=>{const chip=M.$('#netChip');
    const show=id=>{const bad=!!M.wallet.addr&&id!=null&&id!==4663;chip.classList.toggle('bad',bad);chip.textContent=bad?'Wrong network · Switch':'Robinhood Chain';chip.title=bad?'Your wallet is on another network. Click to switch to Robinhood Chain.':'Connected to Robinhood Chain'};
    chip.onclick=async()=>{if(!chip.classList.contains('bad'))return;try{await w3.ensureChain(4663)}catch(e){M.fail(e)}};
    w3.onChain(show);M.wallet.on(async()=>show(await w3.currentChain()));w3.currentChain().then(show)});
  M.w3p.then(async w3=>{const tick=async()=>{try{M.$('#blk').textContent='Block '+(await w3.pub.getBlockNumber()).toLocaleString('en-US')}catch(e){}};tick();setInterval(tick,15000)});
  /* liquidation alert: checks the connected wallet's Morpho loans every minute */
  const banner=document.createElement('div');banner.id='healthBanner';wrapper.insertBefore(banner,main);
  const checkHealth=async()=>{const me=M.wallet.addr;if(!me){banner.innerHTML='';return}
    try{const q=`{marketPositions(where:{chainId_in:[4663],userAddress_in:["${me}"]}){items{healthFactor market{collateralAsset{symbol}} state{borrowAssetsUsd}}}}`;
      const d=await fetch('https://api.morpho.org/graphql',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({query:q})}).then(r=>r.json());
      const risky=(d.data?.marketPositions?.items||[]).filter(p=>(p.state?.borrowAssetsUsd||0)>0.01&&p.healthFactor!=null&&p.healthFactor<M.cfg.healthAlert).sort((a,b)=>a.healthFactor-b.healthFactor);
      if(me!==M.wallet.addr)return;
      banner.innerHTML=risky.length?`<div class="callout bad health-alert"><b>⚠ Liquidation risk</b><span>${risky.map(p=>`${M.esc(p.market.collateralAsset?.symbol||'?')} loan health <b>${p.healthFactor.toFixed(2)}</b>`).join(' · ')} — add collateral or repay to stay safe.</span><a class="btn btn-sm btn-light" href="borrow.html?c=${encodeURIComponent(risky[0].market.collateralAsset?.symbol||'')}">Manage loan →</a></div>`:'';
    }catch(e){}};
  M.wallet.on(checkHealth);checkHealth();setInterval(checkHealth,60000);M.checkHealth=checkHealth;
  M.ready.then(()=>{if(M.loadError)M.$('#main').insertAdjacentHTML('afterbegin',`<div class="callout bad" style="margin-bottom:16px">Live prices could not be loaded (${M.esc(M.loadError.message)}). Please refresh in a moment.</div>`)});
};

/* ---------------- marketing shell ---------------- */
M.siteShell = (active)=>{
  const links=[['markets.html','Markets'],['index.html#features','Platform'],['index.html#engine','Engine'],['research.html','Research'],['docs.html','Docs']];
  const nav=document.createElement('nav');nav.className='site-nav';nav.id='snav';
  nav.innerHTML=`<div class="wrap in"><a href="index.html" class="brand"><img src="assets/moris-mark.png" alt="">moris</a>
    <div class="site-links">${links.map(([h,l])=>`<a href="${h}" class="${active===l?'on':''}">${l}</a>`).join('')}</div>
    <div class="site-r"><a href="app.html" class="btn btn-light">Open web app</a><button class="btn btn-lime wbtn" data-wallet onclick="MORIS.walletMenu()">Connect<span class="long"> wallet</span></button><button class="btn btn-ghost burger" onclick="document.getElementById('snav').classList.toggle('open')" aria-label="Menu">☰</button></div></div>`;
  document.body.prepend(nav);M.renderWallet();
  const f=document.createElement('footer');f.className='site-foot';f.innerHTML=M.footerHTML();document.body.appendChild(f);
};
M.footerHTML = ()=>`<div class="wrap"><div class="foot">
  <div><a href="index.html" class="brand"><img src="assets/moris-mark.png" alt="">moris</a><p>The trading home for Robinhood Chain. Stock tokens, baskets and borrowing — always open.</p></div>
  <div><h6>Product</h6><a href="markets.html">Markets</a><a href="trade.html">Trade</a><a href="baskets.html">Baskets</a><a href="bridge.html">Bridge</a><a href="borrow.html">Borrow</a><a href="earn.html">Earn</a><a href="history.html">History</a><a href="points.html">Points</a></div>
  <div><h6>Resources</h6><a href="docs.html">Docs</a><a href="docs.html#built">Built on</a><a href="research.html">Research</a><a href="index.html#faq">FAQ</a><a href="${M.SOURCE_URL}" target="_blank" rel="noopener">GitHub ↗</a></div>
  <div><h6>Legal</h6><a href="legal.html#terms">Terms of service</a><a href="legal.html#privacy">Privacy policy</a><a href="legal.html#risk">Risk disclosure</a></div>
  </div>
  <div class="legal-note"><span>MORIS is an independent project and is not affiliated with, endorsed by or sponsored by Robinhood Markets, Inc.</span><span>Nothing on this site is financial advice. Trading involves risk, including loss of the amount invested. Stock token availability depends on your jurisdiction.</span></div>
  <div class="copy"><span>© 2026 MORIS</span><span>Always open.</span></div></div>`;
})();
