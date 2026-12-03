const $=id=>document.getElementById(id);
const IS_NATIVE=globalThis.Capacitor?.isNativePlatform?.()===true||location.protocol==='capacitor:'||location.hostname==='localhost';
const SERVER=IS_NATIVE?'https://www.jamddmaj.com':'';
const API=SERVER+'/api/rewards?path=';
const ACCOUNT_WALLET=SERVER+'/api/account-wallet';
const apiUrl=path=>API+encodeURIComponent(path);
const profile=()=>{try{return JSON.parse(localStorage.getItem('jamdV4AccountProfile')||'null')}catch{return null}};
function savedEmail(){
 try{return String(profile()?.email||localStorage.getItem('jamd.custodialEmail')||'').trim().toLowerCase()}catch{return ''}
}
function setStatus(text){$('status').textContent=text}
function showWallet(address,secret=''){
 $('gate').hidden=true;$('wallet').hidden=false;$('address').textContent=address;
 try{localStorage.setItem('jamd.webWalletPublicAddress',address)}catch{}
 try{window.parent?.postMessage({type:'jamd-web-wallet-address',address},location.origin)}catch{}
 if(secret)try{window.parent?.postMessage({type:'jamd-custodial-secret',address,secret},location.origin)}catch{}
 void linkAddress(address);
}
async function linkAddress(address){
 const token=(()=>{try{return String(sessionStorage.getItem('jamdWebTrialSession')||'')}catch{return ''}})();
 if(!/^[a-f0-9]{64}$/.test(token))return;
 const headers={Authorization:'Bearer '+token,Accept:'application/json'};
 const read=async()=>{
  const response=await fetch(ACCOUNT_WALLET,{headers,cache:'no-store',credentials:IS_NATIVE?'omit':'include'});
  const data=await response.json().catch(()=>({}));
  return response.ok?data?.wallet||null:null;
 };
 try{
  let current=await read();
  const save=async revision=>fetch(ACCOUNT_WALLET,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({address,expectedRevision:revision,explicitApproval:true}),cache:'no-store',credentials:IS_NATIVE?'omit':'include'});
  let response=await save(current?.revision??null);
  if(response.status===409){current=await read();response=await save(current?.revision??null);}
  if(response.ok){try{window.dispatchEvent(new Event('jamd-wallet-changed'))}catch{}}
 }catch{}
}
async function call(path,body,method='POST'){
 const response=await fetch(apiUrl(path),{method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,credentials:'include',cache:'no-store',signal:AbortSignal.timeout(20000)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(data?.error?.code||data?.error||('HTTP '+response.status));
 return data;
}
async function checkExisting(){
 const email=savedEmail();if(!email)return;
 $('email').value=email;
 try{
  const data=await call('/api/custodial/wallet?email='+encodeURIComponent(email),null,'GET');
  if(data?.wallet?.address){setStatus('Wallet found for '+email+'.');showWallet(data.wallet.address);}
 }catch{}
}
$('send-code').onclick=async()=>{
 const email=String($('email').value||'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){setStatus('Enter a valid Gmail address.');return;}
 localStorage.setItem('jamd.custodialEmail',email);
 $('send-code').disabled=true;
 try{const data=await call('/api/custodial/request',{email});setStatus('Code sent to '+data.email+'. It expires in 5 minutes.');}
 catch(error){setStatus(error.message==='custodial_code_rate_limited'?'Wait one minute before requesting another code.':'Could not send the code. Try again.');}
 finally{$('send-code').disabled=false;}
};
$('create-wallet').onclick=async()=>{
 const email=String($('email').value||'').trim().toLowerCase();
 const code=String($('code').value||'').trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){setStatus('Enter a valid Gmail address.');return;}
 if(!/^\d{6}$/.test(code)){setStatus('Enter the 6-digit code.');return;}
 $('create-wallet').disabled=true;
 try{
  const data=await call('/api/custodial/verify',{email,code,create:true,exportKey:true});
  if(!data?.wallet?.address)throw Error('wallet_missing');
  localStorage.setItem('jamd.custodialEmail',email);
  setStatus(data.created?'Wallet created and ready to sign.':'Wallet unlocked for trading and signing.');
  showWallet(data.wallet.address,data.secret||'');
 }catch(error){setStatus(error.message==='custodial_code_invalid'?'Incorrect code.':'The code expired or is invalid. Request a new one.');}
 finally{$('create-wallet').disabled=false;}
};
$('copy-address').onclick=async()=>{try{await navigator.clipboard.writeText($('address').textContent);setStatus('Address copied.');}catch{}};
$('enable-wallet').onclick=()=>{
 const email=savedEmail();if(!email){setStatus('Enter your Gmail first.');return;}
 $('email').value=email;$('gate').hidden=false;$('code').focus();
 setStatus('Request a code, then verify to authorize trading in this browser.');
 $('send-code').click();
};
$('email').value=savedEmail();
checkExisting();
