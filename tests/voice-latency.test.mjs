import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const chat = readFileSync(new URL("../api/chat.js", import.meta.url), "utf8");

test("free chat keeps the stable ultra-first fallback chain instead of racing a stalling router", () => {
  assert.match(chat, /const freeModelCandidates = \[[\s\S]*?"nvidia\/nemotron-3-ultra-550b-a55b:free",[\s\S]*?"openrouter\/free",[\s\S]*?"nvidia\/nemotron-3\.5-lightning:free"/);
  assert.match(chat, /const candidates = \[\.\.\.new Set\(freeModelTurn[\s\S]*?voiceTurn[\s\S]*?\[model, \.\.\.freeModelCandidates\]/);
  assert.doesNotMatch(chat, /voiceFreeModelCandidates/);
});

test("voice turns avoid forced tiny opener fragments", () => {
  assert.match(chat, /if \(voiceTurn\) \{\s*messages\[0\]\.content \+= " Live voice conversation: the user is speaking with you\. Answer naturally in short conversational sentences\. Start directly with the useful answer and avoid a preamble\./);
});
