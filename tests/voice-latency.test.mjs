import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chooseFreeModelCandidates } from "../lib/free-models.js";

const chat = readFileSync(new URL("../api/chat.js", import.meta.url), "utf8");

test("voice and fast chat start with the healthy lightning model and keep fallbacks without racing", () => {
  const voice = chooseFreeModelCandidates({ voice: true });
  const fast = chooseFreeModelCandidates({ mode: "fast" });
  assert.equal(voice[0], "nvidia/nemotron-3.5-lightning:free");
  assert.equal(fast[0], voice[0]);
  assert.ok(voice.includes("openrouter/free"));
  assert.ok(voice.includes("google/gemma-4-26b-a4b-it:free"));
  assert.match(chat, /chooseFreeModelCandidates\(/);
  assert.match(chat, /vision: hasImages/);
  assert.match(chat, /normalizeAiMode\(input\.mode\)/);
  assert.doesNotMatch(chat, /voiceFreeModelCandidates/);
});

test("voice turns avoid forced tiny opener fragments and boilerplate disclaimers", () => {
  assert.match(chat, /if \(voiceTurn\) \{\s*messages\[0\]\.content \+= " Live voice conversation:[\s\S]*?avoid a preamble, and do not add boilerplate disclaimers\."/);
});
