import test from "node:test";
import assert from "node:assert/strict";
import "../lib/voice-barge-in.js";

const { isLikelyBargeIn, isInterruptPhrase } = globalThis.JamdBargeInModel;

test("barge-in ignores the assistant's own voice echoed back by the microphone", () => {
  const ai = "Some call it a market. We call it a canvas.";
  assert.equal(isLikelyBargeIn("some call it a market", ai), false);
  assert.equal(isLikelyBargeIn("we call it a canvas", ai), false);
  assert.equal(isLikelyBargeIn("market canvas", ai), false);
});

test("barge-in recognizes deliberate interruptions and new questions", () => {
  const ai = "Trade every market from one space with clear risk controls.";
  assert.equal(isLikelyBargeIn("wait", ai), true);
  assert.equal(isLikelyBargeIn("hold on what about bitcoin", ai), true);
  assert.equal(isLikelyBargeIn("why is that", ai), true);
  assert.equal(isLikelyBargeIn("stop", ai), true);
  assert.equal(isLikelyBargeIn("espera un momento", ai), true);
});

test("barge-in ignores short noise and uncertain single syllables", () => {
  assert.equal(isLikelyBargeIn("um", "Trade every market."), false);
  assert.equal(isLikelyBargeIn("hmm", "Trade every market."), false);
  assert.equal(isInterruptPhrase("um"), false);
});

test("barge-in does not interrupt when the assistant itself is saying the same short word", () => {
  assert.equal(isLikelyBargeIn("yes", "Yes."), false);
  assert.equal(isLikelyBargeIn("maybe", "Maybe it will work."), false);
});

test("explicit stop commands always interrupt even if the assistant uses the same word", () => {
  assert.equal(isLikelyBargeIn("wait", "Wait for the confirmation."), true);
  assert.equal(isLikelyBargeIn("stop", "The stop loss protects the position."), true);
  assert.equal(isLikelyBargeIn("no", "No, that is not correct."), true);
  assert.equal(isLikelyBargeIn("espera", "La espera puede ser larga."), true);
});
