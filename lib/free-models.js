const LIGHTNING = "nvidia/nemotron-3.5-lightning:free";
const SMALL_VISION = "nvidia/nemotron-3.5-super-vl:free";
const GEMMA_31 = "google/gemma-4-31b-it:free";
const GEMMA_26 = "google/gemma-4-26b-a4b-it:free";
const GLM = "z-ai/glm-5.3:free";
const INTELLECT = "prime-intellect/intellect-4:free";
const ULTRA = "nvidia/nemotron-3-ultra-550b-a55b:free";
const ROUTER = "openrouter/free";

export const AI_MODES = Object.freeze(["fast", "smart", "deep"]);

export const FREE_MODEL_CHAINS = Object.freeze({
  voice: Object.freeze([LIGHTNING, GEMMA_26, ROUTER, ULTRA, GLM]),
  fast: Object.freeze([LIGHTNING, GEMMA_26, ROUTER, ULTRA]),
  smart: Object.freeze([LIGHTNING, GLM, INTELLECT, ULTRA, ROUTER, GEMMA_31]),
  deep: Object.freeze([GLM, INTELLECT, ULTRA, LIGHTNING, ROUTER, GEMMA_31]),
  vision: Object.freeze([SMALL_VISION, GEMMA_31, GEMMA_26, ROUTER])
});

export function normalizeAiMode(value) {
  const clean = String(value || "").toLowerCase();
  return AI_MODES.includes(clean) ? clean : "smart";
}

export function modeForVoiceAndLength({ voice = false, responseLength = "balanced" } = {}) {
  if (voice) return "voice";
  if (responseLength === "detailed") return "deep";
  if (responseLength === "concise") return "fast";
  return "smart";
}

export function chooseFreeModelCandidates({ mode = "smart", vision = false, voice = false, limit = 5 } = {}) {
  const chain = vision
    ? FREE_MODEL_CHAINS.vision
    : voice
      ? FREE_MODEL_CHAINS.voice
      : FREE_MODEL_CHAINS[normalizeAiMode(mode)];
  return [...new Set(chain)].slice(0, Math.max(1, Number(limit) || 5));
}
