import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function extract(startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start);
  assert.ok(start > 0 && end > start, `${startMarker} not found`);
  return html.slice(start, end);
}

const normalizeSource = extract("function normalizeSpeechText(", "function getExpressiveSpeechStyle(");
const remainderSource = extract("function speechRemainingText(", "function captureInterruptionSnapshot(");
const context = { resolvedLanguage: () => "en" };
vm.createContext(context);
vm.runInContext(`${normalizeSource}\n${remainderSource}`, context);

test("speech remainder resumes after complete words without repeating punctuation-attached words", () => {
  const first = context.speechRemainingText("Hello world, this is a test.", "Hello world");
  assert.equal(first.matched, true);
  assert.equal(first.text, "this is a test.");
});

test("speech remainder repeats only the partially spoken word", () => {
  const partial = context.speechRemainingText("Hello world, this is a test.", "Hello wor");
  assert.equal(partial.matched, true);
  assert.equal(partial.text, "world, this is a test.");
});

test("speech remainder is empty only when the whole answer was spoken", () => {
  const complete = context.speechRemainingText("Hello world, this is a test.", "Hello world, this is a test.");
  assert.equal(complete.matched, true);
  assert.equal(complete.text, "");
  assert.equal(context.speechRemainingText("Hello world", "").text, "Hello world");
  assert.equal(context.speechRemainingText("Hello world", "Something unrelated").matched, false);
});

test("voice interruption state is wired for pause, immediate resume and model continuation", () => {
  assert.match(html, /const snapshot = captureInterruptionSnapshot\(\);/);
  assert.match(html, /snapshot\.message\.interrupted = true;/);
  assert.match(html, /if \(!snapshot \|\| !snapshot\.generationComplete\)/);
  assert.match(html, /control === "pause"/);
  assert.match(html, /restartListeningAfterInterruptionPause\(\);/);
  assert.match(html, /if \(control !== "resume"\) lastInterruption = null;/);
  assert.match(html, /if \(assistantMessage\.interrupted\) return;/);
  assert.match(html, /if \(resumeContinuation\) \{[\s\S]*?Continuation mode: the user interrupted/);
  assert.match(html, /void resumeInterruptedSpeech\(pendingInterruption\);/);
  assert.match(html, /pendingInterruption\.generationComplete/);
});

test("native barge-in accepts final results after the end-of-speech state", () => {
  assert.match(html, /nativeSpeech\.addListener\("partialResults"[\s\S]*?if \(!bargeInDesired\) return;[\s\S]*?bargeInSessionEnded/);
  assert.match(html, /bargeInSessionEnded = true;/);
  assert.match(html, /handleBargeInTranscript\(transcript, bargeInSessionEnded\)/);
  assert.match(html, /bargeInRunning = true;[\s\S]*?bargeInSessionEnded = false;/);
});

test("explicit pause and resume phrases bypass echo heuristics, and echo checks use what was actually spoken", () => {
  assert.match(html, /if \(classifyBargeInControl\(clean\) !== "other"\) \{[\s\S]*?beginBargeInInterruption\(clean, finalResult\);/);
  assert.match(html, /const recentSpoken = normalizeSpeechText\(activeSpeechSpokenPrefix \|\| ""\)\.split\(" "\)\.slice\(-18\)\.join\(" "\);/);
  assert.match(html, /model\.isLikelyBargeIn\(clean, echoContext\)/);
});
