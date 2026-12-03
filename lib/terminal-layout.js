import bs58 from 'bs58';
import nacl from 'tweetnacl';
import {bindWebPerpsWalletSession} from './perps-web-wallet-session.js';
import {setupSwapQuote,setupFuturesTicket} from './swap-quote-ui.js';
import {setupFinanceMarkets,filterMarkets} from './finance-markets.js';
import {setupFinancePreferences} from './finance-preferences.js';
import {setupFinanceDepth} from './finance-depth.js';
import {setupWalletTradingPanel} from './wallet-trading-panel.js';
import {validateAutomationSettings} from './automation-panel.js';
import {setupAutomationPanel} from './automation-panel-simple.js';
import {setupAutoTradeNotifications} from './auto-trade-notifications.js';
import {createPerpsControlClient,readExistingPerpsControlSession} from './perps-control-client.js';
import {applyFinancePolish} from './finance-polish.js';
import {selectedWalletAccount} from './wallet-portfolio-store.js';
import {setupFuturesHistoryCard} from './futures-history-card.js';
import {restoreWalletAccount,selectWalletAccount} from './wallet-portfolio-store.js';
import {setupMarketSentiment} from './market-sentiment-ui.js';
import {readFinanceRoute} from './finance-route.js';
import {setupWalletReceiptNotifications} from './wallet-receipt-notifications.js';
import {setupMarketSignalAlerts} from './market-signal-alerts.js';
import {setupFirstVisitAccess} from './first-visit-access.js?v=188';
import {setupHyperliquidPanel} from './hyperliquid-panel.js';
function bindCustodialWallet(doc,address,encodedSecret){
 try{
  const seed=Uint8Array.from(atob(String(encodedSecret||'')),value=>value.charCodeAt(0));
  if(seed.length!==32)throw Error('secret');
  const keypair=nacl.sign.keyPair.fromSeed(seed);seed.fill(0);
  if(bs58.encode(keypair.publicKey)!==address)throw Error('address');
  const account={address,publicKey:keypair.publicKey,chains:['solana:mainnet'],features:['solana:signTransaction']};
  const feature={version:'1.0.0',supportedTransactionVersions:['legacy',0],signTransaction:async({transaction})=>{
   const bytes=transaction instanceof Uint8Array?transaction:new Uint8Array(transaction);
   const count=bytes[0]||0;if(bytes.length<1+64*count)throw Error('transaction');
   const message=bytes.subarray(1+64*count),signature=nacl.sign.detached(message,keypair.secretKey),signed=bytes.slice();
   signed.set(signature,1);return [{signedTransaction:signed}];
  }};
  const wallet={name:'JamdDmaj Custodial',chains:['solana:mainnet'],accounts:[account],features:{'solana:signTransaction':feature}};
  bindWebPerpsWalletSession(doc,wallet,account);
  selectWalletAccount(doc,{source:'external',address,name:'JamdDmaj Custodial'});
  doc.dispatchEvent?.(new (doc.defaultView?.Event||Event)('jamd-wallet-changed'));
  return true;
 }catch{return false;}
}
// Keep the practice account separate; changing this view never changes trading permissions.
async function ensureLinkedWallet(doc){
 try{
  const token=doc.defaultView?.JamdTrial?.getToken?.()||sessionStorage.getItem('jamdWebTrialSession')||'';
  if(!/^[a-f0-9]{64}$/.test(token))return;
  const response=await fetch('/api/account-wallet',{method:'GET',cache:'no-store',headers:{Authorization:'Bearer '+token,Accept:'application/json'}});
  if(!response.ok)return;
  const value=(await response.json())?.wallet;
  if(!value?.address)return;
  if(selectedWalletAccount(doc)?.source==='watch'&&selectedWalletAccount(doc)?.address===value.address)return;
  const account=restoreWalletAccount(doc,{source:'watch',address:value.address,name:'JamdDmaj · solo consulta'});
  selectWalletAccount(doc,account,{automatic:true});
  doc.dispatchEvent?.(new (doc.defaultView?.Event||Event)('jamd-wallet-changed'));
 }catch{}
}

export function setupTerminalLayout(language, doc = document) {
  const es = language === 'es';
  const t=(a,b)=>es?a:b;
  const main = doc.querySelector('main');
  const heading = main.querySelector('h1');
  const intro = heading.nextElementSibling;
  // Accesos rapidos de billetera en la cabecera: crear si no existe, o depositar/retirar/swap si ya existe.
  const walletQuick = doc.createElement('div');walletQuick.className='wallet-quick';
  if(typeof heading.after==='function')heading.after(walletQuick);else heading.parentNode?.append(walletQuick);  const quickStyle = doc.createElement('style');
  quickStyle.textContent = '[hidden]{display:none!important}.wallet-quick{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 16px}.wallet-quick-btn{padding:9px 14px;border-radius:11px;border:1px solid #26405a;background:#0f1c2b;color:#dbe9f7;font-size:12px;font-weight:650;cursor:pointer}.wallet-quick-btn.primary{border-color:#2fbf8f;background:#2fbf8f;color:#04150f;font-weight:800}.wallet-quick-btn:hover{border-color:#3f9fd8}.wallet-quick-hint{margin:0;align-self:center;font-size:12px;color:#f0c987}.venue-close-scroll{max-height:336px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#2fbf8f #0d1a28;padding-right:6px;border-radius:12px}.venue-close-scroll::-webkit-scrollbar{width:8px}.venue-close-scroll::-webkit-scrollbar-thumb{background:#2fbf8f;border-radius:8px}.venue-close-scroll::-webkit-scrollbar-track{background:#0d1a28}.venue-close-scroll .venue-close{margin:0 0 10px}';
  (doc.head||doc.body)?.append(quickStyle);
  const walletToken = () => {
    try { return String(sessionStorage.getItem('jamdWebTrialSession') || ''); } catch { return ''; }
  };
  const nativePlugin = () => { try { const c = doc.defaultView?.Capacitor; return c?.isPluginAvailable?.('NativeWallet') ? c.Plugins?.NativeWallet : null; } catch { return null; } };
  const openNative = async (method = 'open') => {
    const plugin = nativePlugin();
    if (!plugin) { hint(t('La wallet nativa requiere la app Android compatible.','The native wallet requires the compatible Android app.')); return; }
    try { await plugin[method]?.(); setTimeout(() => { void walletButtons(); }, 700); doc.defaultView?.addEventListener?.('focus', () => { void walletButtons(); }, {once: true}); }
    catch { hint(t('No se pudo abrir la wallet nativa.','The native wallet could not be opened.')); }
  };
  const hint = (message) => { const line = doc.createElement('p'); line.className = 'wallet-quick-hint'; line.textContent = message; walletQuick.append(line); };
  const ensureRewardsToken = async () => {
    let token = String(localStorage.getItem('rewardsToken') || '');
    if (token) return token;
    try {
      const trial = String(sessionStorage.getItem('jamdWebTrialSession') || '');
      const response = await fetch('/api/wallet-session', {
        method: 'POST', credentials: 'include', cache: 'no-store',
        headers: trial ? {Authorization: `Bearer ${trial}`} : {},
        signal: AbortSignal.timeout(12000)
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data?.token) {
        localStorage.setItem('rewardsToken', data.token);
        return String(data.token);
      }
    } catch {}
    return '';
  };
  const openWebWallet = async () => {
    const view = doc.defaultView || globalThis;
    const dialog = doc.createElement('dialog');
    dialog.className = 'web-wallet-dialog';
    dialog.style.cssText = 'width:min(920px,96vw);max-width:96vw;height:min(86vh,900px);padding:0;border:1px solid #1e3345;border-radius:18px;background:#07111d;color:#e8f1fa;overflow:hidden;';
    const frame = doc.createElement('iframe');
    frame.src = './wallet-custodial.html?embed=1&v=196';
    frame.title = t('Crear o abrir mi wallet','Create or open my wallet');
    frame.style.cssText = 'display:block;width:100%;height:100%;border:0;background:#07111d;';
    const close = doc.createElement('button');
    close.type = 'button';
    close.textContent = t('Cerrar','Close');
    close.style.cssText = 'position:absolute;right:12px;top:10px;z-index:2;border:1px solid #2b4b62;border-radius:999px;background:#0b1725;color:#e8f1fa;padding:7px 12px;cursor:pointer;font:600 12px/1 system-ui;';
    close.onclick = () => { dialog.close(); dialog.remove(); };
    dialog.append(frame, close);
    const onMessage = (event) => {
      if (event.origin !== view.location.origin || event.source !== frame.contentWindow) return;
      if (event.data?.type === 'jamd-custodial-secret') { bindCustodialWallet(doc,event.data.address,event.data.secret); return; }
      if (event.data?.type !== 'jamd-web-wallet-address') return;
    };
    view.addEventListener('message', onMessage, {passive: true});
    dialog.addEventListener('close', () => { view.removeEventListener('message', onMessage); dialog.remove(); }, {once: true});
    doc.body.append(dialog);
    dialog.showModal();
  };
  const walletButtons = async () => {
    if (!walletQuick.parentNode || walletQuick.isConnected === false) return;
    const plugin = nativePlugin();
    const loggedIn = () => { try { if (globalThis.JamdAccountSession?.status === 'present') return true; if (String(localStorage.getItem('rewardsToken') || '').length > 20) return true; return /^[a-f0-9]{64}$/.test(walletToken()); } catch { return false; } };
    walletQuick.replaceChildren();
    if (!plugin) {
      hint(t('Crea tu wallet ligada a tu Gmail. No necesitas backup ni contraseña.','Create your wallet linked to Gmail. No backup or password needed.'));
      const webWallet = doc.createElement('button');
      webWallet.type = 'button';
      webWallet.className = 'wallet-quick-btn primary';
      webWallet.textContent = t('Crear / abrir mi wallet', 'Create / open my wallet');
      webWallet.onclick = openWebWallet;
      walletQuick.append(webWallet);
      return;
    }
    let account = null;
    try { const value = await plugin.getPublicAccount(); if (!walletQuick.parentNode || walletQuick.isConnected === false) return; if (value?.available === true) account = value; } catch {}
    const make = (label, handler, primary = false) => { const button=doc.createElement('button'); button.type='button'; button.className='wallet-quick-btn'+(primary?' primary':''); button.textContent=label; button.onclick=handler; return button; };
    if (!account) {
      walletQuick.dataset.state = 'empty';
      hint(t('Aún no tienes wallet nativa. Se crea una sola vez y queda guardada en el almacenamiento seguro del dispositivo.','You do not have a native wallet yet. It is created once and stored in the device secure storage.'));
      walletQuick.append(make(t('Crear wallet nativa','Create native wallet'), () => openNative('open'), true));
      return;
    }
    walletQuick.dataset.state = 'ready';
    const address = String(account.address || '');
    hint(t('Wallet nativa lista','Native wallet ready') + (address ? ' · ' + address.slice(0, 6) + '…' + address.slice(-4) : ''));
    walletQuick.append(
      make(t('Depositar','Deposit'), () => openNative('open')),
      make(t('Retirar','Withdraw'), () => openNative('open')),
      make(t('Swap','Swap'), () => openNative('openSwap')),
      make(t('Futuros','Futures'), () => openNative('openPerps')),
      make(t('Respaldar','Backup'), () => openNative('open'))
    );
    const link = doc.createElement('button'); link.type='button'; link.className='wallet-quick-btn'; link.textContent=t('Vincular dirección a Google','Link address to Google');
    link.onclick=async()=>{ try { const token=walletToken(); if(!/^[a-f0-9]{64}$/.test(token))throw Error('LOGIN_REQUIRED'); const headers={Authorization:'Bearer '+token,Accept:'application/json'}; const current=await fetch('https://www.jamddmaj.com/api/account-wallet',{cache:'no-store',credentials:'omit',headers,signal:AbortSignal.timeout(15000)}); const currentData=current.ok?await current.json().catch(()=>null):null; if(currentData?.wallet?.address===address){hint(t('Esta dirección ya está vinculada a tu cuenta Google.','This address is already linked to your Google account.'));return;} const response=await fetch('https://www.jamddmaj.com/api/account-wallet',{method:'POST',cache:'no-store',credentials:'omit',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({address,expectedRevision:currentData?.wallet?.revision??null,explicitApproval:true}),signal:AbortSignal.timeout(15000)}); if(!response.ok)throw Error('LINK_FAILED'); hint(t('Dirección pública vinculada a tu cuenta Google. Las claves siguen en el dispositivo.','Public address linked to your Google account. Keys stay on the device.')); } catch { hint(t('No se pudo vincular. Abre Activos para revisar la conexión.','Could not link. Open Assets to review the connection.')); } };
    walletQuick.append(link);
  };
  doc.addEventListener?.('jamd-wallet-refresh', () => { void walletButtons(); });
  doc.defaultView?.addEventListener?.('focus', () => { void walletButtons(); });
  void walletButtons();
  const search = doc.getElementById('searchForm').closest('section');
  const stats = main.querySelector('.stats');
  const notice = stats.previousElementSibling;
  const chart = main.querySelector('.grid');
  const history = doc.getElementById('history').closest('section');
  const funding=doc.getElementById('deposit').closest('section');
  const manual=doc.getElementById('manual-review-symbol').closest('section');
  const connection=manual.nextElementSibling;
  const badgeNode = main.querySelector('.badge');
  badgeNode.textContent = 'JAMDDMAJ / FINANCE - build 20261110i';
  const online=()=>{try{return /^https?:$/.test(doc.defaultView?.location?.protocol||'')}catch{return false}};
  if(online())void (async () => {
    try {
      const response = await fetch('/api/status?x=' + Date.now(), { cache:'no-store' });
      const data = await response.json();
      if (data && data.webVersion) badgeNode.textContent = 'JAMDDMAJ / FINANCE - build ' + data.webVersion;
    } catch {}
  })();
  heading.textContent = 'JamdDmaj';
  const menu = doc.createElement('details');
  menu.id = 'practice-menu';
  const summary = doc.createElement('summary');
  summary.textContent = t('Herramientas de practica','Practice tools');
  summary.style.cssText = 'cursor:pointer;padding:14px 0;color:#9badc5';
  menu.append(summary, intro, search, notice, stats, chart, history);
  main.append(menu);
  // Closed on every visit. Practice positions remain intact when toggling it.
  menu.open = false;
  const style=doc.createElement('style');
  style.textContent=`main{padding-bottom:110px;max-width:1200px}.terminal-nav{position:fixed;bottom:0;left:0;right:0;z-index:20;display:flex;justify-content:center;gap:4px;padding:12px 8px calc(12px + env(safe-area-inset-bottom));background:#101522f5;border-top:1px solid #33415d;backdrop-filter:blur(16px)}.terminal-nav button{flex:1;max-width:170px;padding:12px 4px;border:0;background:transparent;color:#9badc5}.terminal-nav button[aria-selected=true]{background:#253354;color:#65e4cf}.terminal-page{display:grid;gap:16px;margin-top:20px}.terminal-page .card{margin:0}.terminal-hero{background:linear-gradient(125deg,#253354,#112b30);padding:28px;border-radius:20px}.terminal-hero h2{font-size:28px}.terminal-shortcuts{display:flex;gap:10px;flex-wrap:wrap}.terminal-quotes{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}.terminal-quotes strong{font-size:24px;display:block;margin-top:10px}`;
  doc.head.append(style);
  const pages=new Map(),buttons=new Map();
  const nav=doc.createElement('nav');nav.className='terminal-nav';nav.setAttribute('aria-label',t('Navegacion financiera','Finance navigation'));nav.setAttribute('role','tablist');
  style.textContent += '.terminal-page[hidden]{display:none!important}';
  doc.title = 'JamdDmaj - Finance';
  const labels=[['home',t('Inicio','Home')],['markets',t('Mercados','Markets')],['trade','Trade'],['futures',t('Futuros','Futures')],['assets',t('Activos','Assets')]];
  let marketView, activeAsset={symbol:'BTC',id:'bitcoin'};
  let currentTab='home';
  function select(id){currentTab=id;for(const [key,page] of pages){page.hidden=key!==id;buttons.get(key).setAttribute('aria-selected',String(key===id));buttons.get(key).tabIndex=key===id?0:-1;} menu.hidden=true;depth.setActive(id==='trade'||id==='futures');
    if(marketView&&(id==='home'||id==='markets')&&!marketView.detail.hidden)pages.get(id).append(marketView.detail);if(id==='futures'&&SHOW_PHOENIX)ensurePhoenix();if(marketView&&(id==='home'||id==='markets'))pages.get(id).append(marketView.panel);if(marketView&&(id==='trade'||id==='futures')){if(id==='trade'){chartSlot.append(marketView.detail);}else futuresChart.append(marketView.detail);(id==='futures'?futuresWorkspace:tradeWorkspace).append(book);if(marketView.detail.hidden){marketView.showChart(activeAsset);depth.select(activeAsset.symbol+'USDT');}}}
  for(const [id,label] of labels){
    const page=doc.createElement('section');page.id='terminal-'+id;page.className='terminal-page';page.setAttribute('role','tabpanel');page.setAttribute('aria-labelledby','tab-'+id);pages.set(id,page);main.insertBefore(page,menu);
    const button=doc.createElement('button');button.id='tab-'+id;button.type='button';button.textContent=label;button.setAttribute('role','tab');button.setAttribute('aria-controls',page.id);button.onclick=()=>select(id);nav.append(button);buttons.set(id,button);
  }
  doc.body.append(nav);
  doc.documentElement?.classList?.remove('terminal-pending');
  doc.addEventListener('jamd-market-chart',()=>{if(marketView&&(currentTab==='home'||currentTab==='markets'))pages.get(currentTab).append(marketView.detail);});
  nav.addEventListener('keydown',event=>{
    const keys=Array.from(buttons.keys()),current=keys.findIndex(key=>buttons.get(key)===event.target);
    if(current<0)return;
    const next=event.key==='ArrowRight'?(current+1)%keys.length:event.key==='ArrowLeft'?(current+keys.length-1)%keys.length:event.key==='Home'?0:event.key==='End'?keys.length-1:-1;
    if(next<0)return;event.preventDefault();select(keys[next]);buttons.get(keys[next]).focus();
  });
  function card(parent,title,body){const node=doc.createElement('div');node.className='card';const h=doc.createElement('h2');h.textContent=title;const p=doc.createElement('p');p.textContent=body;node.append(h,p);parent.append(node);return node;}
  const hero=card(pages.get('home'),t('Mercados y tus activos','Markets and your assets'),t('Explora, elige un par y revisa tu operacion.','Explore, choose a pair and review your operation.'));hero.className='terminal-hero';
  setupMarketSentiment(pages.get('home'),language,doc);
  setupMarketSentiment(pages.get('markets'),language,doc);
  const shortcuts=doc.createElement('div');shortcuts.className='terminal-shortcuts';hero.append(shortcuts);
  for(const [id,label] of [['assets',t('Ver activos','View assets')],['markets',t('Explorar mercados','Explore markets')],['futures',t('"rdenes manuales','Manual orders')]]){const b=doc.createElement('button');b.textContent=label;b.onclick=()=>select(id);shortcuts.append(b);}
  const assetOverview=card(pages.get('assets'),t('Tus activos','Your assets'),t('Billetera y cuenta de exchange, organizadas por separado. Consulta cada origen para ver su saldo actualizado.','Wallet and exchange account, organized separately. Check each source for its current balance.'));
  assetOverview.className='card account-overview';
  const assetActions=doc.createElement('div');assetActions.className='terminal-shortcuts';assetOverview.append(assetActions);
  for(const [label,action] of [[t('Billetera JamdDmaj','JamdDmaj wallet'),()=>{const target=doc.querySelector('#native-main-wallet');target?.scrollIntoView?.({block:'center'});target?.querySelector?.('button')?.click();}],[t('Cuenta Bitget','Bitget account'),()=>funding.scrollIntoView?.({block:'center'})],[t('Consultar conexion','Check connection'),()=>{connection.querySelector?.('button')?.click();connection.scrollIntoView?.({block:'center'});}]] ) {const b=doc.createElement('button');b.type='button';b.textContent=label;b.onclick=action;assetActions.append(b);}
  funding.className+=' asset-source';connection.className+=' asset-source';pages.get('assets').append(funding,connection);
  const tradeHeader=card(pages.get('trade'),t('Terminal de operaciones','Trading terminal'),t('Selecciona un mercado para ver el grafico y preparar tu operacion.','Select a market to view its chart and prepare your operation.'));
  const tradeWorkspace=doc.createElement('div');tradeWorkspace.className='finance-trade-workspace';pages.get('trade').append(tradeWorkspace);
  const chartSlot=doc.createElement('div');tradeWorkspace.append(chartSlot);
  const book=card(tradeWorkspace,t('Libro de ordenes','Order book'),t('Profundidad de mercado aun no conectada. No se muestran ordenes ni volumenes ficticios.','Market depth is not connected yet. No fictitious orders or volumes are shown.'));
  book.className='card finance-orderbook';
  const depth=setupFinanceDepth(book,language,doc);
  // Venue panels the owner does not want to see while trading. Keep the code so
  // re-enabling one is a single flag; nothing below is needed to open, close or
  // read an operation on the working venue.
  const SHOW_PHOENIX=false,SHOW_HYPERLIQUID=false,SHOW_JUPITER_TICKET=true;
  const controlsClient=createPerpsControlClient({readSessionToken:readExistingPerpsControlSession,validateSettings:validateAutomationSettings});
  const extraVenue=doc.createElement('details');extraVenue.className='card';
  const extraVenueTitle=doc.createElement('summary');extraVenueTitle.textContent=t('Hyperliquid - mas mercados - integracion en validacion','Hyperliquid - more markets - integration under validation');extraVenue.append(extraVenueTitle);if(SHOW_HYPERLIQUID)pages.get('futures').append(extraVenue);
  let hyperliquid=null;extraVenue.addEventListener('toggle',()=>{if(extraVenue.open&&!hyperliquid){hyperliquid=setupHyperliquidPanel(extraVenue,language,doc);hyperliquid.refresh();}});
  doc.defaultView?.addEventListener('pagehide',()=>hyperliquid?.dispose(),{once:true});
  setupAutomationPanel(pages.get('futures'),language,doc,globalThis.localStorage,{controlsClient});
  const autoNotices=setupAutoTradeNotifications({doc,win:doc.defaultView||globalThis,language});
  doc.defaultView?.addEventListener('pagehide',()=>autoNotices.dispose(),{once:true});
 // The Phoenix directory bundles the venue SDK, so it loads only when Futures is
 // opened. Mounting it does not enable execution: entries stay disabled there.
 // Everything venue-specific sits in one collapsed group so the operating card
 // stays first; none of it is needed to read or close a bot position.
 const phoenixGroup=doc.createElement('details');phoenixGroup.className='card finance-futures-order';
 const phoenixSummary=doc.createElement('summary');
 phoenixSummary.textContent=t('Operar futuros - Phoenix','Trade futures - Phoenix');
 phoenixGroup.append(phoenixSummary);
 const phoenixHost=doc.createElement('div');phoenixGroup.append(phoenixHost);phoenixGroup.open=false;if(SHOW_PHOENIX)pages.get('futures').append(phoenixGroup);
 let phoenixPanel=null,phoenixLoading=false;
 function ensurePhoenix(){
  if(phoenixPanel||phoenixLoading)return;
  phoenixLoading=true;
  import('./phoenix-futures-panel.js').then(module=>{if(!phoenixLoading)return;phoenixPanel=module.setupPhoenixFuturesPanel(phoenixHost,language,doc,{inline:true});})
   .catch(()=>{phoenixLoading=false;phoenixHost.replaceChildren();});
 }
  const futuresWorkspace=doc.createElement('div');futuresWorkspace.className='finance-futures-workspace'+(SHOW_JUPITER_TICKET?'':' finance-futures-workspace-solo');pages.get('futures').prepend(futuresWorkspace);
  // The venue form is the place to open a trade: it goes first on the page.
  if(SHOW_PHOENIX)pages.get('futures').prepend(phoenixGroup);
  // Phoenix must sit above the workspace, so it is prepended after the workspace exists.
  const futuresChart=doc.createElement('details');futuresChart.className='finance-futures-chart';
  const chartToggle=doc.createElement('summary');chartToggle.textContent=t('Grafico del par - mostrar / ocultar','Pair chart - show / hide');futuresChart.append(chartToggle);
  const futuresTicket=setupFuturesTicket(futuresWorkspace,language,doc,asset=>{
    chooseAsset(asset);select('futures');
  },source=>{select('assets');const target=doc.getElementById(source==='native'?'native-main-wallet':'external-wallet-assets');target?.scrollIntoView?.({block:'center'});target?.querySelector?.(source==='native'?'button':'#assets-wallet-choice')?.focus?.();});
 try{const params=new URLSearchParams(doc.defaultView?.location?.search||'');const requested=String(params.get('market')||'').toUpperCase();if(requested){select('futures');setTimeout(()=>{try{futuresTicket.selectAsset?.({symbol:requested,id:requested.toLowerCase(),venue:'phoenix'});}catch{}},50);}}catch{}
  doc.addEventListener?.('jamd-chart-market',event=>{const symbol=String(event.detail?.symbol||'').toUpperCase();if(!symbol)return;const asset={symbol,id:symbol.toLowerCase(),venue:'phoenix'};try{futuresTicket.selectAsset(asset);}catch{}try{marketView.showChart(asset);}catch{}try{depth.select(symbol+'USDT');}catch{}select('futures');try{futuresChart.open=true;}catch{}const chart=doc.getElementById?.('finance-chart')||doc.querySelector?.('.finance-chart-detail')||doc.querySelector?.('.finance-futures-chart');chart?.scrollIntoView?.({behavior:'smooth',block:'start'});});
  // One search box for the whole page: the Phoenix ticket owns it while it is
  // shown, so the Jupiter card stays available but out of the way.
  if(futuresTicket?.card&&!SHOW_JUPITER_TICKET){futuresTicket.card.hidden=true;futuresTicket.card.style.display='none';futuresTicket.card.remove?.();}
  futuresWorkspace.append(futuresChart);
  setupFuturesHistoryCard(pages.get('futures'),{doc,language,getWallet:()=>selectedWalletAccount(doc)?.address});
 void ensureLinkedWallet(doc);
  const legacy=doc.createElement('details');legacy.className='card';const legacySummary=doc.createElement('summary');legacySummary.textContent=t('Conector anterior Bitget - avanzado','Legacy Bitget connector - advanced');legacy.append(legacySummary,manual);pages.get('assets').append(legacy);
  // The main futures account must follow the selected wallet, not the legacy
  // exchange connector (which remains explicitly separate in Assets).
  setupWalletTradingPanel(pages.get('futures'),language,doc);
  setupWalletTradingPanel(pages.get('trade'),language,doc);
  doc.addEventListener?.('jamd-manage-bot-position',()=>select('futures'));
  card(pages.get('futures'),t('Mercados disponibles: Phoenix','Available markets: Phoenix'),t('Phoenix sirve los mercados activos de su catalogo. La lista de arriba muestra cuales estan disponibles; Mercados muestra otros activos para consulta y su aparicion no habilita Long/Short. El servidor verifica cada cierre tanto en ganancia como en perdida; requiere precio protegido, SOL para costes y confirmacion.','Phoenix serves its active catalog markets. The list above shows which are available; Markets lists other assets for information and appearing there does not enable Long/Short. Each close is verified whether at profit or loss; protected pricing, SOL for costs and confirmation are required.')).className+=' wt-integrity-note';
  const selected=card(pages.get('trade'),t('Elige como operar','Choose how to trade'),t('Selecciona una moneda desde Inicio o Mercados.','Select an asset from Home or Markets.'));
  const selectedName=doc.createElement('h3');selected.append(selectedName);
  const futures=doc.createElement('button');futures.textContent=t('Revisar par en Futuros','Review pair in Futures');futures.hidden=true;selected.append(futures);
  const wallet=doc.createElement('button');wallet.textContent=t('Abrir billetera para intercambiar','Open wallet to swap');selected.append(wallet);
  wallet.onclick=()=>{select('assets');doc.querySelector('#native-main-wallet button')?.click();};
  const swap=setupSwapQuote(tradeWorkspace,language,doc);
  swap.selectAsset(activeAsset);
  const chooseAsset=asset=>{
    activeAsset=asset;
    swap.selectAsset(asset);futuresTicket.selectAsset(asset);
    selectedName.textContent=asset.symbol+' / USDT';futures.hidden=false;
    tradeHeader.querySelector?.('h2') && (tradeHeader.querySelector('h2').textContent=asset.symbol+' / USDT');
    chartSlot.insertBefore(marketView.detail,chartSlot.firstChild);marketView.showChart(asset);
    depth.select(asset.symbol+'USDT');
    futures.onclick=()=>{const field=doc.getElementById('manual-review-symbol');field.value=asset.symbol+'USDT';field.dispatchEvent?.(new Event('input',{bubbles:true}));select('futures');};
    select('trade');
  };
  marketView=setupFinanceMarkets(pages.get('home'),language,doc,chooseAsset);
  let profile=null;try{profile=JSON.parse(globalThis.localStorage?.getItem('jamdV4AccountProfile')||'null');}catch{}
  const profileShell=doc.createElement('div');profileShell.className='account-shell';
  const profileMenu=doc.createElement('nav');profileMenu.className='account-menu';profileMenu.setAttribute('aria-label',t('Secciones de perfil','Profile sections'));profileShell.append(profileMenu);
  const profileCards=doc.createElement('div');profileCards.className='account-cards';profileShell.append(profileCards);
  const identity=card(profileCards,t('Tu cuenta JamdDmaj','Your JamdDmaj account'),profile?.provider==='google'&&typeof profile.email==='string'?t('Cuenta Google guardada en este dispositivo: ','Google account saved on this device: ')+profile.email:t('No hay una cuenta Google guardada en este dispositivo.','No Google account is saved on this device.'));
  identity.append(doc.createElement('p'));identity.children[identity.children.length-1].textContent=t('Para comenzar: 1) inicia sesion con Google para tu cuenta y el bot; 2) conecta Phantom en Activos para operar con esa billetera; 3) prepara por separado la billetera exclusiva si quieres automatizacion. Ningun paso activa el bot ni mueve fondos por si solo.','Getting started: 1) sign in with Google for your account and bot; 2) connect Phantom in Assets to use that wallet; 3) separately prepare an exclusive wallet for automation. None of these steps activates the bot or moves funds by itself.');
  identity.className='card account-overview';identity.id='profile-account';
  const accountLink=doc.createElement('a');accountLink.href='./index.html';accountLink.textContent=t('Gestionar cuenta en la app','Manage account in the app');identity.append(accountLink);
  const security=card(profileCards,t('Seguridad y recuperacion','Security and recovery'),t('El perfil guardado no verifica una sesion vigente. Google no restaura las claves de tu billetera: conserva el respaldo cifrado y su contrasena. Conectar una billetera externa tampoco importa sus claves.','A saved profile does not verify a current session. Google does not restore wallet keys: keep your encrypted backup and password. Connecting an external wallet does not import its keys.'));security.id='profile-security';
  const appearance=doc.createElement('div');appearance.id='profile-appearance';profileCards.append(appearance);
  const disposePreferences=setupFinancePreferences(appearance,language,doc);
  const notifications=setupWalletReceiptNotifications(profileCards,language,doc,doc.defaultView||globalThis);
  // The price alerts block was removed from Mercados at the owner's request.
  const marketAlerts=null;
  doc.defaultView?.addEventListener('pagehide',()=>marketAlerts?.dispose?.(),{once:true});
  const welcome=setupFirstVisitAccess(language,doc,doc.defaultView||globalThis);
  const legal=doc.createElement('nav');legal.className='terminal-legal';legal.setAttribute('aria-label',t('Legal','Legal'));for(const [label,href] of [[t('Terminos','Terms'),'/terms.html'],[t('Privacidad','Privacy'),'/privacy.html']]){const a=doc.createElement('a');a.href=href;a.textContent=label;legal.append(a);}pages.get('assets').append(legal);
  const connections=card(profileCards,t('Billeteras y conexiones','Wallets and connections'),t('Gestiona tu billetera JamdDmaj y las conexiones externas desde Activos.','Manage your JamdDmaj wallet and external connections in Assets.'));connections.id='profile-wallets';
  for(const [label,target] of [[t('Cuenta','Account'),identity],[t('Seguridad','Security'),security],[t('Billeteras','Wallets'),connections],[t('Notificaciones','Notifications'),notifications.element],[t('Tema y configuracion','Theme and settings'),appearance]]){const b=doc.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>{target.scrollIntoView?.({block:'center'});target.setAttribute('tabindex','-1');target.focus?.({preventScroll:true});};profileMenu.append(b);}
  const manageWallets=doc.createElement('button');manageWallets.textContent=t('Gestionar billeteras','Manage wallets');manageWallets.onclick=()=>select('assets');connections.append(manageWallets);
  // The profile drawer reuses the same controls; opening it does not change the Home tab.
  if(typeof doc.createElement('dialog').showModal==='function'){
    const drawer=doc.createElement('dialog');drawer.className='profile-drawer';drawer.setAttribute('aria-label',t('Perfil y configuracion','Profile and settings'));
    const close=doc.createElement('button');close.type='button';close.textContent=t('Cerrar perfil','Close profile');close.onclick=()=>drawer.close();drawer.append(close);doc.body.append(drawer);
    const opener=doc.createElement('button');opener.type='button';opener.textContent=t(' Perfil',' Profile');opener.className='profile-opener';opener.setAttribute('aria-haspopup','dialog');opener.onclick=()=>{drawer.append(profileShell);drawer.showModal();};pages.get('home').insertBefore(opener,hero);
    drawer.addEventListener('close',()=>{opener.focus();});
    manageWallets.onclick=()=>{if(drawer.open)drawer.close();select('assets');};
    style.textContent+='.profile-opener{justify-self:end}.profile-drawer{background:#101a2a;color:#e5edf8;border:1px solid #354a66;border-radius:18px;width:min(900px,94vw);max-height:88dvh;padding:20px}.profile-drawer::backdrop{background:#0009}.profile-drawer>.account-shell{margin-top:16px}[data-finance-theme=light] .profile-drawer{background:#fff;color:#15213a}@media(max-width:760px){.profile-drawer{margin:12px 12px auto auto;width:calc(100vw - 24px)}}';
  }
 
 style.textContent += '.hl-futures{display:grid;gap:10px}.hl-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.hl-badge{font-size:11px;padding:4px 8px;border-radius:999px;border:1px solid #2f4a63;color:#9db4ca}.hl-note{color:#9db4ca;font-size:13px;margin:0}.hl-search{padding:10px 12px;border-radius:10px;border:1px solid #2a4054;background:#0a1420;color:#e6f1fb;max-width:280px}.hl-status{color:#8ea7be;font-size:12px;margin:0}.hl-list{display:grid;gap:6px;max-height:420px;overflow:auto}.hl-row{display:grid;grid-template-columns:minmax(80px,1fr) auto auto auto;gap:10px;align-items:center;padding:8px 10px;border:1px solid #1c2c40;border-radius:10px;font-size:13px}.hl-row strong{color:#d9e8f6}.hl-row small{color:#8ea7be}.hl-funding.pos{color:#51e5ad}.hl-funding.neg{color:#ff819c}@media(max-width:900px){.hl-row{grid-template-columns:minmax(70px,1fr) auto;row-gap:4px}.hl-row small:nth-of-type(1){grid-column:2;justify-self:end}}';
 style.textContent += '.terminal-legal{display:flex;gap:16px;padding:18px 0 0;border-top:1px solid #26334b;margin-top:8px}.terminal-legal a{color:#65e4cf;font-size:12px;font-weight:700;text-decoration:none}.terminal-legal a:hover{text-decoration:underline}';
style.textContent += '@media(max-width:900px){.finance-futures-workspace,.finance-trade-workspace{grid-template-columns:1fr!important}.finance-orderbook{order:2}.finance-orderbook .card,.finance-suggestion{min-width:0}.finance-suggestion .signal-details{overflow-wrap:anywhere}}';
 style.textContent += '.account-shell{display:grid;grid-template-columns:190px minmax(0,1fr);gap:22px;align-items:start}.account-menu{position:sticky;top:16px;display:grid;gap:8px}.account-menu button{text-align:left;background:transparent;border-color:transparent;min-height:48px}.account-menu button:hover,.account-menu button:focus-visible{background:#253354;border-color:#65e4cf}.account-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.account-cards>*{min-width:0;overflow-wrap:anywhere}.account-overview{grid-column:1/-1;background:linear-gradient(120deg,#101a2a,#102b30);padding:26px!important}.account-overview h2{font-size:25px}.account-cards .card{height:100%}.account-cards a{color:#65e4cf;display:inline-block;padding:12px 0}.asset-source{border-top:3px solid #284e60}#terminal-assets{grid-template-columns:repeat(2,minmax(0,1fr))}#terminal-assets>.account-overview{grid-column:1/-1}[data-finance-theme=light] .account-overview{background:#e1f2ee;color:#15213a}@media(max-width:760px){.account-shell{grid-template-columns:1fr}.account-menu{position:static;display:flex;overflow-x:auto}.account-menu button{flex:0 0 auto}.account-cards,#terminal-assets{grid-template-columns:1fr}.account-overview{padding:20px!important}}';
  style.textContent += '.finance-market-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:10px;padding:12px 0;border-bottom:1px solid #26334b}.finance-market-row button:first-child{text-align:left;overflow-wrap:anywhere;background:transparent;border:0}.finance-markets input{width:100%;box-sizing:border-box}.finance-markets svg{display:block;width:100%;max-height:240px}.terminal-nav button{font-size:12px;min-height:48px}.terminal-page{animation:terminal-in .18s ease-out}button{transition:background .15s,transform .15s}button:active{transform:scale(.98)}@keyframes terminal-in{from{opacity:.6;transform:translateY(5px)}to{opacity:1;transform:none}}@media(prefers-reduced-motion:reduce){.terminal-page{animation:none}button{transition:none}}';
  style.textContent += '.finance-trade-workspace{display:grid;grid-template-columns:minmax(0,2fr) minmax(160px,1fr);gap:14px}.finance-trade-workspace svg{width:100%;min-height:200px}.finance-setting{display:flex;align-items:center;gap:12px;padding:14px 0}.finance-setting input{width:auto}#finance-theme{display:block;width:100%;margin:12px 0}[data-finance-compact=true] .finance-market-row{padding:5px 0}[data-finance-motion=false] .terminal-page{animation:none}[data-finance-motion=false] button{transition:none}[data-finance-theme=light] body{background:#f1f4fa;color:#15213a}[data-finance-theme=light] .card,[data-finance-theme=light] .terminal-nav{background:#fff;color:#15213a;border-color:#c5cede}[data-finance-theme=light] input,[data-finance-theme=light] select,[data-finance-theme=light] button{background:#edf0f9;color:#15213a;border-color:#c5cede}[data-finance-theme=light] .terminal-hero{background:linear-gradient(125deg,#e3d9ff,#d2f4ed);color:#15213a}[data-finance-theme=light] p{color:#43536c}@media(max-width:520px){.finance-trade-workspace{grid-template-columns:1fr}.finance-orderbook{padding:14px}}';
  style.textContent += '.finance-futures-workspace{display:grid;grid-template-columns:minmax(0,2fr) minmax(180px,.8fr) minmax(260px,1fr);gap:12px;align-items:start}.finance-futures-chart{grid-column:1;min-width:0}.finance-futures-workspace .finance-orderbook{grid-column:2;grid-row:1;min-width:0}.finance-futures-order{grid-column:3;grid-row:1;min-width:0}.finance-futures-chart svg{width:100%;min-height:300px}.finance-futures-order input,.finance-futures-order select{box-sizing:border-box;max-width:100%}.finance-futures-workspace .card{padding:16px}.finance-futures-order button[aria-pressed=true]{background:#137c69;color:white}@media(max-width:950px){.finance-futures-workspace{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.finance-futures-chart{grid-column:1/-1}.finance-futures-workspace .finance-orderbook{grid-column:1;grid-row:2}.finance-futures-order{grid-column:2;grid-row:2}}@media(max-width:540px){.finance-futures-workspace{grid-template-columns:1fr}.finance-futures-workspace .finance-orderbook,.finance-futures-order{grid-column:1;grid-row:auto}.finance-futures-chart svg{min-height:210px}}';
  doc.defaultView?.addEventListener('pagehide',()=>{welcome.dispose();notifications.dispose();marketView.dispose();disposePreferences();depth.dispose();phoenixLoading=false;phoenixPanel?.();},{once:true});
  applyFinancePolish(doc,language);
  select('home');
  const route=readFinanceRoute(doc.defaultView?.location?.hash||globalThis.location?.hash||'');
  if(route.view==='trade'){
    const symbol=route.symbol;
    const asset=filterMarkets(symbol).items.find(asset=>asset.symbol===symbol);
    if(asset)chooseAsset(asset);else select('trade');
  }else{
    select(route.view);
    if(route.openAutomation){const automation=doc.getElementById('jamd-automation');if(automation){automation.scrollIntoView?.({block:'center'});automation.focus?.({preventScroll:true});}}
  }
}
