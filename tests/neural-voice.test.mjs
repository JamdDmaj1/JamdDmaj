import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_NEURAL_TEXT,
  normalizeSpokenBrand,
  resolveNeuralVoice,
  resolveSpeechStyle,
  sanitizeNeuralText
} from "../lib/neural-voice.js";

test("neural voice defaults to the warm female English voice", () => {
  assert.equal(resolveNeuralVoice("en-US").voice, "en-US-AvaMultilingualNeural");
  assert.equal(resolveNeuralVoice("en-GB").lang, "en-US");
});

test("neural voice maps Spanish responses to a female Spanish voice", () => {
  assert.equal(resolveNeuralVoice("es-MX").voice, "es-US-PalomaNeural");
  assert.equal(resolveNeuralVoice("es-ES").lang, "es-US");
});

test("unknown neural voice locales fall back to English", () => {
  assert.equal(resolveNeuralVoice("xx-YY").voice, "en-US-AvaMultilingualNeural");
  assert.equal(resolveNeuralVoice("").voice, "en-US-AvaMultilingualNeural");
});

test("speech styles map to controlled rate and pitch", () => {
  assert.deepEqual(resolveSpeechStyle("calm"), { rate: "-8%", pitch: "-2Hz" });
  assert.deepEqual(resolveSpeechStyle("unknown"), { rate: "-2%", pitch: "-1Hz" });
});

test("neural speech text strips control characters and respects the length limit", () => {
  assert.equal(sanitizeNeuralText("  Hello\u0000  world\n"), "Hello world");
  assert.equal(sanitizeNeuralText("x".repeat(MAX_NEURAL_TEXT + 50)).length, MAX_NEURAL_TEXT);
});

test("the spoken brand is Jamd AI, without Dmaj", () => {
  assert.equal(normalizeSpokenBrand("The new voice of JamdDmaj AI."), "The new voice of Jamd AI.");
  assert.equal(normalizeSpokenBrand("JAMDDMAJ AI"), "Jamd AI");
  assert.equal(normalizeSpokenBrand("Jamd Dmaj AI"), "Jamd AI");
  assert.equal(normalizeSpokenBrand("Jam D Maj A.I."), "Jamd A.I.");
  assert.equal(normalizeSpokenBrand("Jam Dmaj AI"), "Jamd AI");
  assert.equal(normalizeSpokenBrand("JamdDmaj."), "Jamd.");
  assert.equal(normalizeSpokenBrand("JamdDmaj's update"), "Jamd's update");
});

test("brand normalization keeps domains and e-mail addresses intact", () => {
  const text = "Read jamddmaj.com or www.jamddmaj.com, or write support@jamddmaj.com.";
  assert.equal(normalizeSpokenBrand(text), text);
});
