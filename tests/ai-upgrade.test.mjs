import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const chat = readFileSync(new URL("../api/chat.js", import.meta.url), "utf8");

test("AI mirrors the user's language and avoids blanket refusals", () => {
  assert.match(index, /Reply in the language of the user's latest substantive message/);
  assert.match(index, /do not add boilerplate disclaimers, moralize, or refuse a lawful request/);
  assert.match(chat, /Reply in the same language as the user's latest message/);
  assert.match(chat, /Do not add boilerplate disclaimers, moralize, or refuse a lawful request/);
  assert.doesNotMatch(index, /Answer in the interface language code/);
});

test("live context is fetched in parallel with market data and supports deep research", () => {
  assert.match(index, /const \[cryptoResults, stockResults, webContext\] = await Promise\.all\(\[/);
  assert.match(index, /mode: getAiMode\(\)/);
  assert.match(index, /getAiMode\(\) === "deep"/);
  assert.match(index, /depth: settings\.responseLength === "detailed" && !voiceConversationActive \? "deep" : "standard"/);
  assert.match(index, /structured weather observations \(Open-Meteo\)/);
});

test("managed chat routes modes, vision and higher output budgets", () => {
  assert.match(chat, /chooseFreeModelCandidates\(/);
  assert.match(chat, /vision: hasImages/);
  assert.match(chat, /normalizeAiMode\(input\.mode\)/);
  assert.match(chat, /clampNumber\(input\.max_tokens, 100, 3000/);
  assert.match(chat, /reasoning: \{ enabled: !voiceTurn && chatMode === "deep" \}/);
  assert.match(chat, /Deep research mode/);
  assert.match(chat, /PROVIDER_BUDGET_MS/);
  assert.match(chat, /providerDeadline/);
});
