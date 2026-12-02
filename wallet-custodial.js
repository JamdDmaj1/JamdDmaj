const $=id=>document.getElementById(id);
const API='/api/rewards?path=';
const apiUrl=path=>API+encodeURIComponent(path);
const profile=()=>{try{return JSON.parse(localStorage.getItem('jamdV4AccountProfile')||'null')}catch{return null}};
function savedEmail(){
 try{return String(localStorage.getItem('jamd.custodialEmail')||profile()?.email||'').trim().toLowerCase()}catch{return ''}
}
function setStatus(text){$('status').textContent=text}
function showWallet(address){
 $('gate').hidden=true;$('wallet').hidden=false;$('address').textContent=address;
 try{window.parent?.postMessage({type:'jamd-web-wallet-address',address},location.origin)}catch{}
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
  if(data?.wallet?.address){setStatus('Wallet encontrada en '+email+'.');showWallet(data.wallet.address);}
 }catch{}
}
$('send-code').onclick=async()=>{
 const email=String($('email').value||'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){setStatus('Escribe un Gmail válido.');return;}
 localStorage.setItem('jamd.custodialEmail',email);
 $('send-code').disabled=true;
 try{const data=await call('/api/custodial/request',{email});setStatus('Código enviado a '+data.email+'. Expira en 5 minutos.');}
 catch(error){setStatus(error.message==='custodial_code_rate_limited'?'Espera un minuto antes de pedir otro código.':'No se pudo enviar el código. Inténtalo de nuevo.');}
 finally{$('send-code').disabled=false;}
};
$('create-wallet').onclick=async()=>{
 const email=String($('email').value||'').trim().toLowerCase();
 const code=String($('code').value||'').trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){setStatus('Escribe un Gmail válido.');return;}
 if(!/^\d{6}$/.test(code)){setStatus('Escribe el código de 6 dígitos.');return;}
 $('create-wallet').disabled=true;
 try{
  const data=await call('/api/custodial/verify',{email,code,create:true});
  if(!data?.wallet?.address)throw Error('wallet_missing');
  localStorage.setItem('jamd.custodialEmail',email);
  setStatus(data.created?'Wallet creada y guardada en tu Gmail.':'Wallet encontrada y guardada en tu Gmail.');
  showWallet(data.wallet.address);
 }catch(error){setStatus(error.message==='custodial_code_invalid'?'Código incorrecto.':'El código expiró o no es válido. Pide uno nuevo.');}
 finally{$('create-wallet').disabled=false;}
};
$('copy-address').onclick=async()=>{try{await navigator.clipboard.writeText($('address').textContent);setStatus('Dirección copiada.');}catch{}};
$('email').value=savedEmail();
checkExisting();
