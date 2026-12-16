import test from "node:test";
import assert from "node:assert/strict";
import "../lib/voice-barge-in.js";

const { isLikelyBargeIn, isInterruptPhrase, isPauseOnlyCommand, isResumeCommand, classifyInterruption } = globalThis.JamdBargeInModel;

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

test("a short interruption can pause without starting a new turn", () => {
  assert.equal(isPauseOnlyCommand("no"), true);
  assert.equal(isPauseOnlyCommand("No, espera."), true);
  assert.equal(isPauseOnlyCommand("hold on"), true);
  assert.equal(isPauseOnlyCommand("no gracias"), true);
  assert.equal(isPauseOnlyCommand("no, quiero otra cosa"), false);
  assert.equal(classifyInterruption("stop"), "pause");
});

test("resume commands are recognized in Spanish and English", () => {
  for (const phrase of [
    "no, continúa con lo que estabas diciendo",
    "no, continua con lo que estabas diciendo",
    "sigue",
    "sigue con lo que estabas diciendo",
    "continúa donde te quedaste",
    "sigue hablando",
    "continue",
    "continue where you left off",
    "go on with what you were saying",
    "where were you",
    "¿En qué estábamos?"
  ]) {
    assert.equal(isResumeCommand(phrase), true, phrase);
    assert.equal(classifyInterruption(phrase), "resume", phrase);
  }
  assert.equal(isResumeCommand("no, quiero otra cosa"), false);
  assert.equal(classifyInterruption("no, quiero otra cosa"), "other");
});
