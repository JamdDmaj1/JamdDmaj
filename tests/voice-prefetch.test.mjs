import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const start = html.indexOf("      function ensureVoiceStreamPrefetch(");
const end = html.indexOf("      async function fetchNeuralAudioBlob(", start);
assert.ok(start > 0 && end > start, "prefetch function not found");

function makeContext() {
  const fetched = [];
  const context = {
    fetched,
    fetchNeuralAudioBlob(text, sessionId, locale) {
      fetched.push({ text, sessionId, locale });
      return Promise.resolve("blob");
    },
    speechRequestLanguage: () => "en-US"
  };
  vm.createContext(context);
  vm.runInContext(html.slice(start, end), context);
  return context;
}

test("voice prefetch fills three upcoming TTS chunks and refills as they are consumed", () => {
  const context = makeContext();
  const state = { cancelled: false, started: true, sessionId: 7, queue: ["a", "b", "c", "d"], audioQueue: [] };
  context.ensureVoiceStreamPrefetch(state);
  assert.deepEqual(context.fetched.map((item) => item.text), ["a", "b", "c"]);
  assert.equal(state.audioQueue.length, 3);
  assert.deepEqual(state.queue, ["d"]);
  assert.equal(context.fetched[0].sessionId, 7);
  state.audioQueue.shift();
  context.ensureVoiceStreamPrefetch(state);
  assert.deepEqual(context.fetched.map((item) => item.text), ["a", "b", "c", "d"]);
  assert.equal(state.audioQueue.length, 3);
});

test("voice prefetch waits until playback has started and stops when cancelled", () => {
  const context = makeContext();
  const waiting = { cancelled: false, started: false, sessionId: 1, queue: ["a"], audioQueue: [] };
  context.ensureVoiceStreamPrefetch(waiting);
  assert.equal(context.fetched.length, 0);
  const cancelled = { cancelled: true, started: true, sessionId: 1, queue: ["a"], audioQueue: [] };
  context.ensureVoiceStreamPrefetch(cancelled);
  assert.equal(context.fetched.length, 0);
});

test("the stream worker consumes the prefetched audio queue instead of fetching one chunk at a time", () => {
  assert.match(html, /audioQueue: \[\]/);
  assert.match(html, /ensureVoiceStreamPrefetch\(state\);/);
  assert.match(html, /const next = state\.audioQueue\.shift\(\);/);
  assert.match(html, /async function runVoiceStream\(state\) \{[\s\S]*?ensureVoiceStreamPrefetch\(state\);[\s\S]*?await next\.promise/);
});
