import test from "node:test";
import assert from "node:assert/strict";
import {
  AI_MODES,
  FREE_MODEL_CHAINS,
  chooseFreeModelCandidates,
  modeForVoiceAndLength,
  normalizeAiMode
} from "../lib/free-models.js";

test("free model chains are unique, bounded and mode-aware", () => {
  assert.deepEqual([...AI_MODES], ["fast", "smart", "deep"]);
  for (const [name, chain] of Object.entries(FREE_MODEL_CHAINS)) {
    assert.ok(chain.length > 0, `${name} has no models`);
    assert.equal(new Set(chain).size, chain.length, `${name} repeats a model`);
  }
  assert.equal(chooseFreeModelCandidates({ voice: true })[0], "nvidia/nemotron-3.5-lightning:free");
  assert.ok(chooseFreeModelCandidates({ voice: true }).includes("z-ai/glm-5.3:free"));
  assert.equal(chooseFreeModelCandidates({ mode: "smart" })[0], "nvidia/nemotron-3.5-lightning:free");
  assert.equal(chooseFreeModelCandidates({ mode: "deep" })[0], "z-ai/glm-5.3:free");
  assert.equal(chooseFreeModelCandidates({ vision: true })[0], "nvidia/nemotron-3.5-super-vl:free");
  assert.ok(chooseFreeModelCandidates({ vision: true }).includes("google/gemma-4-31b-it:free"));
  assert.ok(chooseFreeModelCandidates({ mode: "deep", limit: 2 }).length <= 2);
});

test("response length maps to fast, smart and deep while voice always uses the fast lane", () => {
  assert.equal(normalizeAiMode("fast"), "fast");
  assert.equal(normalizeAiMode("unexpected"), "smart");
  assert.equal(modeForVoiceAndLength({ responseLength: "concise" }), "fast");
  assert.equal(modeForVoiceAndLength({ responseLength: "balanced" }), "smart");
  assert.equal(modeForVoiceAndLength({ responseLength: "detailed" }), "deep");
  assert.equal(modeForVoiceAndLength({ voice: true, responseLength: "detailed" }), "voice");
});
