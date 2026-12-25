import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {knowledgeLookupPlan,knowledgeCapabilityReply,isPrivateKnowledgeQuery} from '../lib/current-knowledge.js';
const now=new Date('2026-10-31T12:00:00Z');
test('current office holders trigger a lookup without requiring the word current',()=>{
 const p=knowledgeLookupPlan('quien es el presidente de Estados Unidos?',[],now);
 assert.equal(p.needsLookup,true);assert.match(p.query,/2026-10-31/);
 assert.equal(knowledgeLookupPlan('quien es el presidente?',[],now).kind,'clarify-country');
 const follow=knowledgeLookupPlan('entonces quien es el presidente?',[{role:'user',content:'hablo de Colombia, correo privado no reenviar'}],now);
 assert.match(follow.query,/Colombia/);assert.doesNotMatch(follow.query,/correo|privado/);
});
test('capability answers distinguish retrieval, consented memory and training, without a fake cutoff',()=>{
 for(const q of ['y puedes aprender?','cuando fue tu ultima actualizacion?','can you learn?'])assert.equal(knowledgeLookupPlan(q).kind,'capabilities');
 assert.match(knowledgeCapabilityReply('es'),/no reentrena/);assert.match(knowledgeCapabilityReply('es'),/solo debo afirmar/);
});
test('current leadership and role questions trigger a dated lookup',()=>{
 for(const q of ['who is the head coach of the Lakers?','quien es el dueno de OpenAI?','who is the chairman of Nvidia?','who is the manager of Real Madrid?']){
  const plan=knowledgeLookupPlan(q,[],now);
  assert.equal(plan.needsLookup,true,q);
  assert.match(plan.query,/2026-10-31/,q);
 }
});
test('ordinary and historical questions do not falsely claim live lookup; sensitive queries are not sent',()=>{
 assert.equal(knowledgeLookupPlan('cuanto es 2 mas 2').needsLookup,false);
 assert.equal(knowledgeLookupPlan('presidente de Estados Unidos en 1998').needsLookup,false);
 assert.equal(knowledgeLookupPlan('clima en Madrid').needsLookup,true);
 assert.equal(knowledgeLookupPlan('quien gano el mundial 2026').needsLookup,true);
 assert.equal(knowledgeLookupPlan('lee https://example.com/reporte').needsLookup,true);
 for(const q of ['busca mi PASSWORD secreta','busca mi correo test@example.com','precio 4WMnKm3KvLEHiw8tVFTynka8jBYvwekM2BpZz9iyyBjr']){
  const p=knowledgeLookupPlan(q);assert.equal(p.kind,'private-query');assert.equal(p.query,'');
 }
});
test('credential detection blocks real secrets and assignments but allows seed and password topics',()=>{
 for(const q of [
  'seed germination',
  'password manager best practices',
  'what is a password',
  'how to create a strong password',
  'mnemonic memory techniques',
  'bitcoin seed phrase explained',
  'frase semilla explicación',
  '¿qué es una clave privada?',
  'semillas de girasol',
  'The password is important',
  'The seed phrase is a list of words'
 ]) assert.equal(isPrivateKnowledgeQuery(q),false,q);
 for(const q of [
  'my seed phrase is alpha beta',
  'mi frase semilla es alpha beta',
  'seed phrase: abandon ability able',
  'mi contraseña es alpha beta',
  'my password is hunter2',
  'The seed phrase is abandon ability able about above absent',
  'The password is hunter2',
  'busca mi PASSWORD secreta',
  'busca mi correo test@example.com',
  'private key: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  'sk-proj-abcdefghijklmnopqrstuvwxyz123456',
  'precio 4WMnKm3KvLEHiw8tVFTynka8jBYvwekM2BpZz9iyyBjr'
 ]) assert.equal(isPrivateKnowledgeQuery(q),true,q);
 assert.equal(knowledgeLookupPlan('últimas noticias de seed germination').kind,'current');
 assert.equal(knowledgeLookupPlan('últimas noticias de password manager').kind,'current');
});
test('source context is bounded as untrusted and failure cannot be presented as verified',async()=>{
 const html=await readFile(new URL('../index.html',import.meta.url),'utf8'),live=await readFile(new URL('../api/live.js',import.meta.url),'utf8');
 const retrieval=await readFile(new URL('../lib/live-retrieval.js',import.meta.url),'utf8');
 assert.match(html,/knowledgeLookupPlan\(currentUserRequest,chat.messages\)/);
 assert.doesNotMatch(html,/Verified free live data supplied by the app/);
 assert.match(html,/returned no usable evidence/);
 assert.match(live,/searchLive/);
 assert.match(retrieval,/BEGIN_UNTRUSTED_SOURCE_DATA/);assert.match(retrieval,/function isPrivateNetworkHost|isPrivateNetworkHost\(/);
});
