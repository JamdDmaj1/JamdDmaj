import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { MAX_NEURAL_TEXT } from "../lib/neural-voice.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const tick = () => new Promise((resolve) => setImmediate(resolve));

function extract(startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `${startMarker} not found`);
  return html.slice(start, end);
}

test("spoken answers use large TTS chunks and no longer stop at 3500 characters", () => {
  assert.ok(MAX_NEURAL_TEXT >= 3000);
  assert.match(html, /splitSpeechChunks\(clean, 2800\)/);
  assert.doesNotMatch(html, /normalizeSpeechText\(value\)\.slice\(0, 3500\)/);
  assert.doesNotMatch(html, /fullSpeech: options\.fullSpeech \|\| normalizeSpeechText\(value\)\.slice\(0, 3500\)/);
});

test("splitSpeechChunks never exceeds the requested limit even without punctuation", () => {
  const source = extract("function splitSpeechChunks(", "function normalizeSpeechText(");
  const context = {};
  vm.createContext(context);
  vm.runInContext(source, context);
  const text = "palabra ".repeat(1200);
  const chunks = context.splitSpeechChunks(text, 2800);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 2800 && chunk.length > 0));
});

test("Listen prefetches the next neural audio chunk while the current one is still playing", async () => {
  const source = extract("async function speakWithNeural(", "function drainVoiceStreamBuffer(");
  const fetchCalls = [];
  const fetchResolvers = [];
  const playCalls = [];
  const playResolvers = [];
  const context = {
    speechSessionId: 0,
    finished: 0,
    normalizeSpeechText: (value) => String(value),
    splitSpeechChunks: () => ["one", "two", "three"],
    stopNeuralSpeech() {},
    updateVoiceStatus() {},
    finishVoicePlayback() { context.finished += 1; },
    fetchNeuralAudioBlob(text) {
      fetchCalls.push(text);
      return new Promise((resolve) => fetchResolvers.push({ text, resolve }));
    },
    playNeuralAudioBlob(blob, text) {
      playCalls.push({ blob, text });
      return new Promise((resolve) => playResolvers.push(resolve));
    }
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  const resultPromise = vm.runInContext("speakWithNeural('message', 'en-US')", context);
  await tick();
  assert.deepEqual(fetchCalls, ["one"]);
  fetchResolvers.shift().resolve("blob-one");
  await tick();
  assert.deepEqual(fetchCalls, ["one", "two"], "chunk two should already be downloading");
  assert.equal(playCalls.length, 1, "first audio should be playing while the second downloads");
  playResolvers.shift()();
  await tick();
  fetchResolvers.shift().resolve("blob-two");
  await tick();
  assert.deepEqual(fetchCalls, ["one", "two", "three"]);
  playResolvers.shift()();
  await tick();
  fetchResolvers.shift().resolve("blob-three");
  await tick();
  playResolvers.shift()();
  await tick();
  assert.equal(await resultPromise, true);
  assert.equal(context.finished, 1);
  assert.deepEqual(playCalls.map((entry) => entry.text), ["one", "two", "three"]);
});

test("voice streaming and hands-free barge-in are on by default with one-time migrations", () => {
  assert.match(html, /autoSpeak: false,\s*\n\s*voiceStreaming: true,\s*\n\s*voiceBargeIn: true,/);
  assert.match(html, /voiceStreamingDefault: "jamdV7VoiceStreamingDefault"/);
  assert.match(html, /voiceBargeInDefault: "jamdV6VoiceBargeInDefault"/);
  assert.match(html, /if \(typeof settings\.voiceStreaming !== "boolean"\) settings\.voiceStreaming = true;/);
  assert.match(html, /if \(localStorage\.getItem\(STORAGE\.voiceStreamingDefault\) !== "true"\) \{\s*\n\s*settings\.voiceStreaming = true;\s*\n\s*localStorage\.setItem\(STORAGE\.voiceStreamingDefault, "true"\);\s*\n\s*localStorage\.setItem\(STORAGE\.settings, JSON\.stringify\(settings\)\);/);
  assert.match(html, /if \(localStorage\.getItem\(STORAGE\.voiceBargeInDefault\) !== "true"\) \{\s*\n\s*settings\.voiceBargeIn = true;\s*\n\s*localStorage\.setItem\(STORAGE\.voiceBargeInDefault, "true"\);\s*\n\s*localStorage\.setItem\(STORAGE\.settings, JSON\.stringify\(settings\)\);/);
  assert.match(html, /<input id="voiceStreamingInput" type="checkbox">/);
  assert.match(html, /<input id="voiceBargeInInput" type="checkbox">/);
  assert.match(html, /voiceStreaming: document\.getElementById\("voiceStreamingInput"\)/);
  assert.match(html, /voiceBargeIn: document\.getElementById\("voiceBargeInInput"\)/);
  assert.match(html, /voiceStreaming: els\.voiceStreaming\.checked/);
  assert.match(html, /voiceBargeIn: els\.voiceBargeIn\.checked/);
  assert.ok((html.match(/settings\.voiceStreaming && settings\.autoSpeak/g) || []).length >= 3);
  assert.match(html, /async function speakAssistantReply\(message\)/);
  assert.match(html, /else if \(settings\.autoSpeak\) await speakAssistantReply\(assistantMessage\);/);
});

test("the microphone is not used while speaking unless hands-free interruption is enabled", () => {
  assert.match(html, /function startBargeInListening\(\) \{\s*\n\s*if \(!settings\.voiceBargeIn \|\| !voiceConversationActive/);
  assert.match(html, /Toca el micrófono para interrumpir\./);
  assert.match(html, /Tap the microphone to interrupt\./);
});
