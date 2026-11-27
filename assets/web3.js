/* MORIS web3 layer — real wallet, balances, swaps, bridges and Morpho loans on Robinhood Chain.
   Free, keyless services only:
   - LI.FI (https://li.quest)        swaps + bridges, quotes, status, analytics
   - Blockscout (robinhoodchain)     token balances + activity
   - Robinhood Chain public RPC      reads + receipts
   - Morpho Blue + Morpho API        borrowing against stock tokens */
import * as v from './vendor/viem-2.21.55.min.js'; /* viem 2.21.55, bundled locally (MIT) — no third-party CDN at runtime */

export const viem = v;
export const ZERO = '0x0000000000000000000000000000000000000000';
export const RH_ID = 4663;
export const CFG = Object.assign({integrator:'moris',rpcs:['https://rpc.mainnet.chain.robinhood.com','https://robinhood.drpc.org','https://robinhood-rpc.publicnode.com'],defaultSlippage:0.01,lifiDiamonds:['0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE','0xB477751B76CF82d00a686A1232f5fCD772414Af3']}, window.MORIS_CONFIG||{});
export const RPCS = (CFG.rpcs&&CFG.rpcs.length?CFG.rpcs:[CFG.rpc]).filter(Boolean);
export const RPC = RPCS[0];
export const EXPLORER = 'https://robinhoodchain.blockscout.com';
export const LIFI = 'https://li.quest/v1';
export const INTEGRATOR = CFG.integrator;
export const MORPHO = '0x9D53d5E3bd5E8d4Cbfa6DB1ca238AEA02E651010';
export const USDG = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';

const RH = {id:RH_ID,name:'Robinhood Chain',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:{default:{http:RPCS}},blockExplorers:{default:{name:'Blockscout',url:EXPLORER}}};
const RH_META = {chainId:'0x1237',chainName:'Robinhood Chain',nativeCurrency:{name:'Ether',symbol:'ETH',decimals:18},rpcUrls:RPCS,blockExplorerUrls:[EXPLORER]};
/* reads go through every configured RPC with automatic failover */
export const pub = v.createPublicClient({chain:RH,transport:v.fallback(RPCS.map(u=>v.http(u,{batch:true,timeout:6000,retryCount:0})),{retryCount:1,rank:{interval:30000,sampleCount:3,timeout:4000}})});

const getJSON = async (url,opts)=>{const r=await fetch(url,opts);const t=await r.text();let j;try{j=JSON.parse(t)}catch(e){j={message:t}}
  if(!r.ok){const e=new Error(j.message||('HTTP '+r.status));e.status=r.status;e.body=j;throw e}return j};

/* ---------------- wallets (EIP-6963) ---------------- */
const found = new Map();
addEventListener('eip6963:announceProvider',e=>found.set(e.detail.info.rdns,e.detail));
dispatchEvent(new Event('eip6963:requestProvider'));
const WC_ICON='data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#3B99FC"/><path d="M12.2 15.4c4.3-4.2 11.3-4.2 15.6 0l.5.5c.2.2.2.6 0 .8l-1.8 1.7c-.1.1-.3.1-.4 0l-.7-.7c-3-2.9-7.9-2.9-10.9 0l-.8.8c-.1.1-.3.1-.4 0l-1.8-1.7c-.2-.2-.2-.6 0-.8l.7-.6zm19.3 3.6 1.6 1.6c.2.2.2.6 0 .8l-7.2 7.1c-.2.2-.6.2-.8 0l-5.1-5c-.1-.1-.1-.1-.2 0l-5.1 5c-.2.2-.6.2-.8 0l-7.2-7.1c-.2-.2-.2-.6 0-.8L8.5 19c.2-.2.6-.2.8 0l5.1 5c.1.1.1.1.2 0l5.1-5c.2-.2.6-.2.8 0l5.1 5c.1.1.1.1.2 0l5.1-5c.1-.2.5-.2.6 0z" fill="#fff"/></svg>');
let wcProvider=null;
async function walletConnectProvider(){
  if(wcProvider)return wcProvider;
  const {EthereumProvider}=await import('./vendor/walletconnect-2.17.2.min.js');
  wcProvider=await EthereumProvider.init({projectId:CFG.walletConnectProjectId,chains:[RH_ID],optionalChains:[1,8453,42161,10,56,137],showQrModal:true,
    rpcMap:{[RH_ID]:RPCS[0]},metadata:{name:'MORIS',description:'Stock tokens on Robinhood Chain',url:location.origin,icons:[location.origin+'/assets/apple-touch-icon.png']},
    qrModalOptions:{themeMode:'dark',themeVariables:{'--wcm-accent-color':'#d4ff5a','--wcm-background-color':'#141416'}}});
  return wcProvider;
}
export const walletConnectEnabled=()=>!!CFG.walletConnectProjectId;
export const OKX_RDNS='com.okex.wallet';
export const OKX_ICON='data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#000"/><g fill="#fff"><rect x="8" y="8" width="7.5" height="7.5" rx="1"/><rect x="24.5" y="8" width="7.5" height="7.5" rx="1"/><rect x="16.25" y="16.25" width="7.5" height="7.5" rx="1"/><rect x="8" y="24.5" width="7.5" height="7.5" rx="1"/><rect x="24.5" y="24.5" width="7.5" height="7.5" rx="1"/></g></svg>');
/* Every EVM wallet, from four sources:
   1. EIP-6963 announcements (modern extensions: MetaMask, Rabby, OKX, Coinbase, Trust, Phantom, Zerion…)
   2. legacy globals that some wallets inject instead of / besides EIP-6963
   3. window.ethereum (+ window.ethereum.providers[] when several extensions share it) — this is also how
      in-app browsers of mobile wallets (MetaMask, Trust, OKX, Bitget, TokenPocket, imToken, SafePal…) connect
   4. WalletConnect for any other wallet, when a project ID is configured */
const NAME_FLAGS=[['isOkxWallet','OKX Wallet'],['isOKExWallet','OKX Wallet'],['isRabby','Rabby'],['isTrust','Trust Wallet'],['isTrustWallet','Trust Wallet'],
  ['isCoinbaseWallet','Coinbase Wallet'],['isBitKeep','Bitget Wallet'],['isBitgetWallet','Bitget Wallet'],['isTokenPocket','TokenPocket'],['isImToken','imToken'],
  ['isSafePal','SafePal'],['isPhantom','Phantom'],['isZerion','Zerion'],['isRainbow','Rainbow'],['isBraveWallet','Brave Wallet'],['isFrame','Frame'],
  ['isExodus','Exodus'],['isMathWallet','MathWallet'],['isOneInchIOSWallet','1inch Wallet'],['isOneInchAndroidWallet','1inch Wallet'],['isTally','Taho'],
  ['isFrontier','Frontier'],['isGamestop','GameStop Wallet'],['isZeal','Zeal'],['isBackpack','Backpack'],['isMetaMask','MetaMask']]; // MetaMask last: many wallets also set isMetaMask
export function walletName(p){for(const [f,n] of NAME_FLAGS)if(p&&p[f])return n;return 'Browser wallet'}
const slug=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-');
function legacyProviders(){
  const out=[],push=x=>{if(x&&typeof x.request==='function'&&!out.includes(x))out.push(x)};
  try{push(window.okxwallet);push(window.trustwallet);push(window.trustWallet);push(window.coinbaseWalletExtension);push(window.phantom?.ethereum);
    push(window.bitkeep?.ethereum);push(window.tokenpocket?.ethereum);push(window.zerionWallet);push(window.rabby)}catch(e){}
  try{const eth=window.ethereum;if(eth){(Array.isArray(eth.providers)?eth.providers:[]).forEach(push);push(eth)}}catch(e){}
  return out;
}
export function wallets(){
  const a=[...found.values()];
  const seen=new Set(a.map(w=>w.provider));
  const names=new Set(a.map(w=>w.info.name.toLowerCase()));
  for(const p of legacyProviders()){
    if(seen.has(p))continue;seen.add(p);
    const name=walletName(p);
    if(name!=='Browser wallet'&&names.has(name.toLowerCase()))continue; // same wallet already announced via EIP-6963
    names.add(name.toLowerCase());
    const icon=name==='OKX Wallet'?OKX_ICON:'';
    a.push({info:{name,rdns:name==='OKX Wallet'?OKX_RDNS:'injected:'+slug(name),icon},provider:p});
  }
  if(walletConnectEnabled())a.push({info:{name:'WalletConnect',rdns:'walletconnect',icon:WC_ICON,hint:'QR code · 500+ wallets'},provider:null});
  return a;
}
/* open MORIS inside a mobile wallet's built-in browser */
export function mobileDeepLinks(url=location.href){
  const u=new URL(url),enc=encodeURIComponent(url);
  return [
    ['MetaMask',`https://metamask.app.link/dapp/${u.host}${u.pathname}${u.search}`],
    ['Trust Wallet',`https://link.trustwallet.com/open_url?coin_id=60&url=${enc}`],
    ['OKX Wallet',`okx://wallet/dapp/url?dappUrl=${enc}`],
    ['Coinbase Wallet',`https://go.cb-w.com/dapp?cb_url=${enc}`],
  ];
}
let cur = null; // {provider,address,rdns}
const listeners = [], chainListeners = [];
export const onAccount = f=>listeners.push(f);
export const onChain = f=>chainListeners.push(f);
const emitChain = id=>chainListeners.forEach(f=>{try{f(id)}catch(e){console.error(e)}});
export async function currentChain(){if(!cur)return null;try{return parseInt(await cur.provider.request({method:'eth_chainId'}),16)}catch(e){return null}}
const emit = ()=>listeners.forEach(f=>{try{f(cur?.address||null)}catch(e){console.error(e)}});
function hook(p){if(p.__moris)return;p.__moris=1;
  p.on?.('accountsChanged',a=>{if(!cur||cur.provider!==p)return;cur.address=a&&a[0]?v.getAddress(a[0]):null;if(!cur.address)cur=null;emit()});
  p.on?.('chainChanged',id=>{if(cur&&cur.provider===p)emitChain(parseInt(id,16))});}
export async function connect(rdns){
  if(rdns==='walletconnect'){const p=await walletConnectProvider();if(!p.session)await p.connect();const acc=p.accounts;if(!acc||!acc[0])throw new Error('No account approved in WalletConnect');
    cur={provider:p,address:v.getAddress(acc[0]),rdns};hook(p);p.on?.('disconnect',()=>{if(cur&&cur.provider===p){cur=null;emit()}});emit();try{await ensureChain(RH_ID)}catch(e){}return cur.address}
  const w=wallets().find(x=>x.info.rdns===rdns)||wallets()[0];
  if(!w){const e=new Error('No wallet found');e.code='NO_WALLET';throw e}
  const acc=await w.provider.request({method:'eth_requestAccounts'});
  if(!acc||!acc[0])throw new Error('No account approved — unlock your wallet and try again');
  cur={provider:w.provider,address:v.getAddress(acc[0]),rdns:w.info.rdns};hook(w.provider);emit();
  try{await ensureChain(RH_ID)}catch(e){/* user may switch later */}
  return cur.address;
}
export async function reconnect(rdns){
  if(rdns==='walletconnect'){if(!walletConnectEnabled())return null;const p=await walletConnectProvider();if(!p.session||!p.accounts?.[0])return null;
    cur={provider:p,address:v.getAddress(p.accounts[0]),rdns};hook(p);emit();return cur.address}
  for(let i=0;i<6&&!wallets().find(x=>x.info.rdns===rdns);i++)await new Promise(r=>setTimeout(r,120));
  const w=wallets().find(x=>x.info.rdns===rdns);if(!w)return null;
  const acc=await w.provider.request({method:'eth_accounts'}).catch(()=>[]);if(!acc[0])return null;
  cur={provider:w.provider,address:v.getAddress(acc[0]),rdns:w.info.rdns};hook(w.provider);emit();return cur.address;
}
export function disconnect(){if(cur&&cur.rdns==='walletconnect'){try{cur.provider.disconnect()}catch(e){}}cur=null;emit()}
export const account = ()=>cur?.address||null;
export const walletId = ()=>cur?.rdns||null;

/* ---------------- chains ---------------- */
let chainsP;
export function chains(){return chainsP||(chainsP=getJSON(`${LIFI}/chains?chainTypes=EVM`).then(d=>d.chains))}
async function chainInfo(id){if(id===RH_ID)return {chain:RH,meta:RH_META,rpc:RPC};
  const c=(await chains()).find(x=>x.id===id);if(!c)throw new Error('Unsupported chain '+id);
  const rpc=c.metamask.rpcUrls[0];
  return {rpc,meta:c.metamask,chain:{id,name:c.name,nativeCurrency:c.metamask.nativeCurrency,rpcUrls:{default:{http:[rpc]}}}}}
const pubs={};
export async function publicFor(id){if(id===RH_ID)return pub;if(pubs[id])return pubs[id];const {chain,rpc}=await chainInfo(id);return pubs[id]=v.createPublicClient({chain,transport:v.http(rpc)})}
export async function ensureChain(id){
  if(!cur)throw new Error('Connect a wallet first');
  const now=parseInt(await cur.provider.request({method:'eth_chainId'}),16);if(now===id)return;
  try{await switchTo(id)}finally{emitChain(await currentChain())}
}
async function switchTo(id){
  const {meta}=await chainInfo(id);
  try{await cur.provider.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x'+id.toString(16)}]})}
  catch(e){const code=e.code??e?.data?.originalError?.code;if(code===4902||/unrecognized|not added|unknown chain/i.test(e.message||'')){await cur.provider.request({method:'wallet_addEthereumChain',params:[meta]})}else throw e}
}

/* ---------------- transactions ---------------- */
export async function sendTx(tx,chainId=RH_ID){
  await ensureChain(chainId);
  const {chain}=await chainInfo(chainId);
  const w=v.createWalletClient({account:cur.address,chain,transport:v.custom(cur.provider)});
  const hash=await w.sendTransaction({to:tx.to,data:tx.data||'0x',value:tx.value?BigInt(tx.value):0n,gas:tx.gasLimit?BigInt(tx.gasLimit):undefined});
  const rc=await (await publicFor(chainId)).waitForTransactionReceipt({hash,timeout:180000});
  if(rc.status!=='success'){const e=new Error('Transaction reverted');e.hash=hash;throw e}
  return hash;
}
export async function balanceOf(token,owner=cur?.address,chainId=RH_ID){
  if(!owner)return 0n;const p=await publicFor(chainId);
  if(!token||token===ZERO)return p.getBalance({address:owner});
  return p.readContract({address:token,abi:v.erc20Abi,functionName:'balanceOf',args:[owner]});
}
export async function ensureAllowance(token,spender,amount,chainId=RH_ID){
  if(!token||token===ZERO)return null;
  const p=await publicFor(chainId);
  const al=await p.readContract({address:token,abi:v.erc20Abi,functionName:'allowance',args:[cur.address,spender]});
  if(al>=amount)return null;
  return sendTx({to:token,data:v.encodeFunctionData({abi:v.erc20Abi,functionName:'approve',args:[spender,amount]})},chainId);
}
export const explorerTx = (hash,chainId=RH_ID)=>chainId===RH_ID?`${EXPLORER}/tx/${hash}`:`https://scan.li.fi/tx/${hash}`;
export function friendlyError(e){
  const m=(e?.shortMessage||e?.details||e?.message||String(e));
  if(e?.code===4001||/rejected|denied|cancel/i.test(m))return 'You rejected the request in your wallet.';
  if(/insufficient funds/i.test(m))return 'Not enough ETH to pay for gas on this network.';
  if(e?.status===429||/rate.?limit/i.test(m))return 'Too many requests right now — please try again in a few seconds.';
  if(/No available quotes|NO_QUOTE|1002/i.test(m))return 'No route found for this amount. Try a different amount or token.';
  if(e?.code==='UNSAFE')return m;
  if(e?.code===-32002||/already pending|already processing/i.test(m))return 'Your wallet already has a request waiting — open the wallet extension or app to continue.';
  if(/no account|accounts? (is|are) empty/i.test(m))return 'Unlock your wallet and make sure it has an EVM account, then try again.';
  if(/timeout|timed out|Failed to fetch|NetworkError/i.test(m))return 'Network problem — check your connection and try again.';
  return m.length>160?m.slice(0,160)+'…':m;
}

/* ---------------- LI.FI: swaps & bridges ---------------- */
export async function quote({fromChain=RH_ID,toChain=RH_ID,fromToken,toToken,fromAmount,fromAddress,slippage=CFG.defaultSlippage,signal}){
  const qs=new URLSearchParams({fromChain,toChain,fromToken,toToken,fromAmount:String(fromAmount),fromAddress:fromAddress||'0x1111111111111111111111111111111111111111',integrator:INTEGRATOR,slippage:String(slippage)});
  if(+CFG.integratorFee>0)qs.set('fee',String(CFG.integratorFee));
  return getJSON(`${LIFI}/quote?${qs}`,{signal});
}
export async function routes({fromChainId,toChainId,fromTokenAddress,toTokenAddress,fromAmount,fromAddress,signal}){
  const body={fromChainId,toChainId,fromTokenAddress,toTokenAddress,fromAmount:String(fromAmount),fromAddress:fromAddress||'0x1111111111111111111111111111111111111111',options:{integrator:INTEGRATOR,slippage:0.005,order:'CHEAPEST',...(+CFG.integratorFee>0?{fee:+CFG.integratorFee}:{})}};
  return getJSON(`${LIFI}/advanced/routes`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal}).then(d=>d.routes||[]);
}
export async function status(txHash,fromChain,toChain){return getJSON(`${LIFI}/status?${new URLSearchParams({txHash,fromChain,toChain})}`)}
async function waitBridge(hash,fromChain,toChain,onStep){
  for(let i=0;i<180;i++){
    await new Promise(r=>setTimeout(r,i<5?4000:8000));
    try{const s=await status(hash,fromChain,toChain);onStep?.('bridge',s.substatusMessage||s.status);
      if(s.status==='DONE')return s;if(s.status==='FAILED')throw Object.assign(new Error(s.substatusMessage||'Transfer failed — funds will be refunded on the source chain.'),{hash})}
    catch(e){if(e.status!==404)throw e}
  }
  throw new Error('Still processing — check the transfer later on scan.li.fi');
}
/* Safety checks on every LI.FI transaction before the wallet is asked to sign.
   Refuses anything that does not go to the LI.FI Diamond, sends funds to someone else,
   targets the wrong network, or asks for more native value than the user is spending. */
const lower = a=>String(a||'').toLowerCase();
export function validateStep(s){
  const tx=s.transactionRequest, me=lower(cur?.address);
  const fail=m=>{const e=new Error('Safety check failed: '+m+' Nothing was sent.');e.code='UNSAFE';throw e};
  if(!tx||!tx.to)fail('the route did not include a transaction.');
  if(!CFG.lifiDiamonds.map(lower).includes(lower(tx.to)))fail('unexpected contract '+tx.to+'.');
  if(s.estimate?.approvalAddress&&lower(s.estimate.approvalAddress)!==lower(tx.to))fail('approval address does not match the router.');
  if(tx.chainId&&Number(tx.chainId)!==Number(s.action.fromChainId))fail('transaction is for a different network.');
  if(s.action.fromAddress&&lower(s.action.fromAddress)!==me)fail('quote was made for a different wallet.');
  if(lower(s.action.toAddress||me)!==me)fail('funds would be sent to a different address.');
  const val=tx.value?BigInt(tx.value):0n,amt=BigInt(s.action.fromAmount);
  if(s.action.fromToken.address===ZERO){if(val>amt+amt/100n)fail('native value is higher than the amount you are spending.')}
  else if(s.action.fromChainId===s.action.toChainId&&val>0n)fail('a token swap should not send native ETH.');
  return true;
}

/* execute a /quote result (same-chain swap or single-step bridge) */
export async function executeQuote(q,onStep=()=>{}){
  const from=q.action.fromChainId,to=q.action.toChainId,tok=q.action.fromToken.address;
  validateStep(q);
  if(tok!==ZERO){onStep('approve');await ensureAllowance(tok,q.estimate.approvalAddress,BigInt(q.action.fromAmount),from)}
  onStep('sign');const hash=await sendTx(q.transactionRequest,from);
  if(from!==to){onStep('bridge');await waitBridge(hash,from,to,onStep)}
  onStep('done',hash);return hash;
}
/* execute a route from /advanced/routes step by step */
export async function executeRoute(route,onStep=()=>{}){
  let last;
  for(const [i,step] of route.steps.entries()){
    const s=await getJSON(`${LIFI}/advanced/stepTransaction`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(step)});
    const from=s.action.fromChainId,to=s.action.toChainId,tok=s.action.fromToken.address;
    validateStep(s);
    if(tok!==ZERO){onStep('approve',i);await ensureAllowance(tok,s.estimate.approvalAddress,BigInt(s.action.fromAmount),from)}
    onStep('sign',i);last=await sendTx(s.transactionRequest,from);
    if(from!==to){onStep('bridge',i);await waitBridge(last,from,to,(k,m)=>onStep('bridge',i,m))}
  }
  onStep('done',last);return last;
}
export async function transfers({wallet,fromTimestamp}={}){
  const qs=new URLSearchParams({integrator:INTEGRATOR});if(wallet)qs.set('wallet',wallet);if(fromTimestamp)qs.set('fromTimestamp',fromTimestamp);
  return getJSON(`${LIFI}/analytics/transfers?${qs}`).then(d=>d.transfers||[]);
}
export async function tokensOn(chainId){return getJSON(`${LIFI}/tokens?chains=${chainId}`).then(d=>d.tokens[chainId]||[])}

/* ---------------- Blockscout: balances & activity ---------------- */
export async function walletTokens(addr){
  const d=await getJSON(`${EXPLORER}/api/v2/addresses/${addr}/token-balances`).catch(()=>[]);
  return (Array.isArray(d)?d:[]).filter(t=>t.token&&(t.token.type==='ERC-20')).map(t=>({address:v.getAddress(t.token.address_hash||t.token.address),symbol:t.token.symbol,name:t.token.name,decimals:+t.token.decimals||18,raw:BigInt(t.value||0)}));
}
export async function activity(addr){
  const d=await getJSON(`${EXPLORER}/api/v2/addresses/${addr}/token-transfers?type=ERC-20`).catch(()=>({items:[]}));
  return (d.items||[]).map(x=>({hash:x.transaction_hash||x.tx_hash,time:x.timestamp,symbol:x.token?.symbol,decimals:+(x.total?.decimals||x.token?.decimals||18),value:x.total?.value,
    dir:(x.to?.hash||'').toLowerCase()===addr.toLowerCase()?'in':'out',method:x.method}));
}

export async function addressTxs(addr,next){
  const qs=next?'?'+new URLSearchParams(Object.entries(next).map(([k,v])=>[k,String(v)])):'';
  const d=await getJSON(`${EXPLORER}/api/v2/addresses/${addr}/transactions${qs}`);
  return {items:(d.items||[]).map(x=>({hash:x.hash,time:x.timestamp,method:x.method,to:x.to?.hash?v.getAddress(x.to.hash):null,ok:x.result==='success'||x.status==='ok',fee:x.fee?.value})),next:d.next_page_params||null};
}

/* ---------------- Morpho Blue ---------------- */
const morphoAbi=v.parseAbi([
  'struct MarketParams { address loanToken; address collateralToken; address oracle; address irm; uint256 lltv; }',
  'function supplyCollateral(MarketParams marketParams, uint256 assets, address onBehalf, bytes data)',
  'function withdrawCollateral(MarketParams marketParams, uint256 assets, address onBehalf, address receiver)',
  'function borrow(MarketParams marketParams, uint256 assets, uint256 shares, address onBehalf, address receiver) returns (uint256, uint256)',
  'function repay(MarketParams marketParams, uint256 assets, uint256 shares, address onBehalf, bytes data) returns (uint256, uint256)',
  'function position(bytes32 id, address user) view returns (uint256 supplyShares, uint128 borrowShares, uint128 collateral)',
  'function market(bytes32 id) view returns (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee)',
]);
const oracleAbi=v.parseAbi(['function price() view returns (uint256)']);
export async function morphoMarkets(){
  const q='{markets(first:200,where:{chainId_in:[4663],listed:true}){items{marketId lltv irmAddress oracle{address} collateralAsset{symbol address decimals logoURI} loanAsset{symbol address decimals} state{borrowApy liquidityAssets liquidityAssetsUsd borrowAssetsUsd utilization price}}}}';
  const d=await getJSON('https://api.morpho.org/graphql',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({query:q})});
  return (d.data?.markets?.items||[]).filter(m=>m.collateralAsset).map(m=>({id:m.marketId,lltv:BigInt(m.lltv),apy:m.state.borrowApy,liquidity:BigInt(m.state.liquidityAssets),liquidityUsd:m.state.liquidityAssetsUsd,borrowedUsd:m.state.borrowAssetsUsd,util:m.state.utilization,
    price:BigInt(m.state.price||0),coll:{...m.collateralAsset,address:v.getAddress(m.collateralAsset.address)},loan:{...m.loanAsset,address:v.getAddress(m.loanAsset.address)},
    params:{loanToken:v.getAddress(m.loanAsset.address),collateralToken:v.getAddress(m.collateralAsset.address),oracle:v.getAddress(m.oracle.address),irm:v.getAddress(m.irmAddress),lltv:BigInt(m.lltv)}}));
}
export async function oraclePrice(m){return pub.readContract({address:m.params.oracle,abi:oracleAbi,functionName:'price'})}
export async function morphoPosition(m,user=cur?.address){
  if(!user)return null;
  const [[,bShares,coll],mk]=await Promise.all([pub.readContract({address:MORPHO,abi:morphoAbi,functionName:'position',args:[m.id,user]}),pub.readContract({address:MORPHO,abi:morphoAbi,functionName:'market',args:[m.id]})]);
  const tba=mk[2],tbs=mk[3];const borrow=bShares===0n?0n:(BigInt(bShares)*(tba+1n)+(tbs+1000000n)-1n)/(tbs+1000000n); // round up (virtual shares)
  return {collateral:BigInt(coll),borrowShares:BigInt(bShares),borrow};
}
export async function morphoSupplyAndBorrow(m,collAmount,borrowAmount,onStep=()=>{}){
  const me=cur.address;
  if(collAmount>0n){onStep('approve');await ensureAllowance(m.params.collateralToken,MORPHO,collAmount);
    onStep('collateral');await sendTx({to:MORPHO,data:v.encodeFunctionData({abi:morphoAbi,functionName:'supplyCollateral',args:[m.params,collAmount,me,'0x']})})}
  if(borrowAmount>0n){onStep('borrow');await sendTx({to:MORPHO,data:v.encodeFunctionData({abi:morphoAbi,functionName:'borrow',args:[m.params,borrowAmount,0n,me,me]})})}
  onStep('done');
}
export async function morphoRepay(m,assets,full,onStep=()=>{}){
  const me=cur.address;const pos=await morphoPosition(m);
  const need=full?pos.borrow+pos.borrow/1000n+10n:assets;
  onStep('approve');await ensureAllowance(m.params.loanToken,MORPHO,need);
  onStep('repay');await sendTx({to:MORPHO,data:v.encodeFunctionData({abi:morphoAbi,functionName:'repay',args:full?[m.params,0n,pos.borrowShares,me,'0x']:[m.params,assets,0n,me,'0x']})});
  onStep('done');
}
export async function morphoWithdraw(m,assets,onStep=()=>{}){
  const me=cur.address;onStep('withdraw');
  await sendTx({to:MORPHO,data:v.encodeFunctionData({abi:morphoAbi,functionName:'withdrawCollateral',args:[m.params,assets,me,me]})});onStep('done');
}
/* ---------------- Morpho vaults (Earn) — ERC-4626 ---------------- */
const vaultAbi=v.parseAbi([
  'function deposit(uint256 assets, address onBehalf) returns (uint256)',
  'function withdraw(uint256 assets, address receiver, address onBehalf) returns (uint256)',
  'function redeem(uint256 shares, address receiver, address onBehalf) returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
  'function convertToAssets(uint256) view returns (uint256)',
  'function asset() view returns (address)',
]);
export async function earnVaults(){
  const q='{vaultV2s(first:200,where:{chainId_in:[4663]}){items{address name symbol listed asset{symbol address decimals} netApy avgNetApy totalAssetsUsd performanceFee managementFee curators{items{name}}}}}';
  const d=await getJSON('https://api.morpho.org/graphql',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({query:q})});
  return (d.data?.vaultV2s?.items||[]).filter(x=>x.listed&&x.asset&&v.getAddress(x.asset.address)===v.getAddress(USDG)&&(x.totalAssetsUsd||0)>=10000)
    .map(x=>({address:v.getAddress(x.address),name:x.name,symbol:x.symbol,apy:x.netApy??x.avgNetApy??0,avgApy:x.avgNetApy??0,tvl:x.totalAssetsUsd||0,perfFee:x.performanceFee||0,mgmtFee:x.managementFee||0,
      curators:(x.curators?.items||[]).map(c=>c.name),asset:{...x.asset,address:v.getAddress(x.asset.address),decimals:+x.asset.decimals}}))
    .sort((a,b)=>b.tvl-a.tvl);
}
export async function vaultPosition(vault,user=cur?.address){
  if(!user)return {shares:0n,assets:0n};
  const shares=await pub.readContract({address:vault.address,abi:vaultAbi,functionName:'balanceOf',args:[user]});
  const assets=shares>0n?await pub.readContract({address:vault.address,abi:vaultAbi,functionName:'convertToAssets',args:[shares]}):0n;
  return {shares,assets};
}
async function checkVault(vault){ // the vault must really hold USDG before we approve anything to it
  const a=await pub.readContract({address:vault.address,abi:vaultAbi,functionName:'asset'});
  if(v.getAddress(a)!==v.getAddress(USDG)){const e=new Error('Safety check failed: vault asset is not USDG. Nothing was sent.');e.code='UNSAFE';throw e}
}
export async function vaultDeposit(vault,assets,onStep=()=>{}){
  await checkVault(vault);
  onStep('approve');await ensureAllowance(USDG,vault.address,assets);
  onStep('deposit');const h=await sendTx({to:vault.address,data:v.encodeFunctionData({abi:vaultAbi,functionName:'deposit',args:[assets,cur.address]})});onStep('done');return h;
}
export async function vaultWithdraw(vault,assets,all,onStep=()=>{}){
  const me=cur.address;let data;
  if(all){const shares=await pub.readContract({address:vault.address,abi:vaultAbi,functionName:'balanceOf',args:[me]});data=v.encodeFunctionData({abi:vaultAbi,functionName:'redeem',args:[shares,me,me]})}
  else data=v.encodeFunctionData({abi:vaultAbi,functionName:'withdraw',args:[assets,me,me]});
  onStep('withdraw');const h=await sendTx({to:vault.address,data});onStep('done');return h;
}
export const fmtUnits=(x,d)=>v.formatUnits(x,d);
export const parseUnits=(s,d)=>v.parseUnits(String(s||'0'),d);
