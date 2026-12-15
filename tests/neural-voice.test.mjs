import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_NEURAL_TEXT,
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
