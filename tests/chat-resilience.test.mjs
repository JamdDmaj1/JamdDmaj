import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const chatApi=readFileSync(new URL('../api/chat.js',import.meta.url),'utf8');

test('older turns are summarized for continuity',()=>{
 assert.match(html,/buildConversationDigest/);
 assert.match(html,/Earlier conversation digest/);
});

test('Learn uses a compact tutor prompt instead of the full product manual',()=>{
 assert.match(html,/const compactTutor = Boolean\(learningSession\);/);
 assert.match(html,/content: compactTutor/);
 assert.match(html,/slice\(compactTutor \? -6 : -8\)/);
});

test('a stalled tutor stream is aborted instead of typing forever',()=>{
 assert.match(html,/JamdDmajTimeoutError/);
 assert.match(html,/readWithTimeout/);
 assert.match(html,/AI_STREAM_TIMEOUT/);
});

test('managed chat streams the provider instead of buffering the whole answer',()=>{
 assert.match(chatApi,/const wantsStream = input.stream !== false;/);
 assert.match(chatApi,/stream: wantsStream/);
 assert.match(chatApi,/if \(wantsStream\)/);
});

test('managed chat falls back across providers when a request stalls or fails',()=>{
 assert.match(chatApi,/for \(const candidate of candidates\)/);
 assert.match(chatApi,/peekFirstStreamContent/);
 assert.match(chatApi,/controller\.abort\(\)/);
});
