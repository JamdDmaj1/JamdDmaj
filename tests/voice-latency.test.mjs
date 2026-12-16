import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const chat = readFileSync(new URL("../api/chat.js", import.meta.url), "utf8");

test("voice mode prioritizes the faster free router while text keeps the stronger default", () => {
  assert.match(chat, /const freeModelCandidates = \[[\s\S]*?"nvidia\/nemotron-3-ultra-550b-a55b:free",[\s\S]*?"openrouter\/free",[\s\S]*?"nvidia\/nemotron-3\.5-lightning:free"/);
  assert.match(chat, /const voiceFreeModelCandidates = \[[\s\S]*?"openrouter\/free",[\s\S]*?"nvidia\/nemotron-3\.5-lightning:free",[\s\S]*?"nvidia\/nemotron-3-ultra-550b-a55b:free"/);
  assert.match(chat, /const candidates = \[\.\.\.new Set\(voiceTurn[\s\S]*?voiceFreeModelCandidates[\s\S]*?freeModelCandidates/);
});

test("voice turns ask for a short natural first sentence for faster first audio", () => {
  assert.match(chat, /if \(voiceTurn\) \{\s*messages\[0\]\.content \+= " Live voice conversation: the user is speaking with you\. When natural, begin with a very short sentence of at most six words/);
});
