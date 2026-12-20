import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const voiceApi = readFileSync(new URL("../api/ai-voice.js", import.meta.url), "utf8");
const voiceLibrary = readFileSync(new URL("../lib/neural-voice.js", import.meta.url), "utf8");

test("voice settings offer four neural personas and an independent voice language", () => {
  assert.match(html, /id="speechLanguageInput"/);
  assert.match(html, /jamd:andrew/);
  assert.match(html, /jamd:emma/);
  assert.match(html, /jamd:brian/);
  assert.match(html, /NEURAL_VOICE_OPTIONS/);
  assert.match(html, /voice: settings\.voiceName/);
  assert.match(html, /function speechLanguageCode\(\)/);
  assert.match(html, /voiceRecognition\.lang = speechLanguageCode\(\);/);
  assert.match(html, /id="voiceStyleInput"[\s\S]{0,300}?value="fast"/);
  assert.doesNotMatch(html, /settings\.voiceName === NEURAL_VOICE_ID/);
});

test("voice endpoint forwards pace and persona and resolves spoken language", () => {
  assert.match(voiceApi, /resolveNeuralVoice\(input\?\.locale, input\?\.voice, text\)/);
  assert.match(voiceLibrary, /NEURAL_VOICE_PERSONAS/);
  assert.match(voiceLibrary, /en-US-AndrewMultilingualNeural/);
  assert.match(voiceLibrary, /en-US-EmmaMultilingualNeural/);
});

test("voice settings stay compatible with English-only interface labels", () => {
  assert.match(html, /<label for="speechLanguageInput">Voice language<\/label>/);
  assert.match(html, /Preview voice/);
});
