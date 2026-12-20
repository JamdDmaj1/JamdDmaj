import { detectLanguageHint } from "./language-detect.js";

const FEMALE_VOICES = {
  en: "en-US-AvaMultilingualNeural",
  es: "es-US-PalomaNeural",
  fr: "fr-FR-DeniseNeural",
  de: "de-DE-KatjaNeural",
  it: "it-IT-ElsaNeural",
  pt: "pt-BR-FranciscaNeural",
  ja: "ja-JP-NanamiNeural",
  ko: "ko-KR-SunHiNeural",
  zh: "zh-CN-XiaoxiaoNeural",
  ar: "ar-SA-ZariyahNeural",
  hi: "hi-IN-SwaraNeural"
};

const MALE_VOICES = {
  en: "en-US-AndrewMultilingualNeural",
  es: "es-US-AlonsoNeural",
  fr: "fr-FR-HenriNeural",
  de: "de-DE-ConradNeural",
  it: "it-IT-DiegoNeural",
  pt: "pt-BR-AntonioNeural",
  ja: "ja-JP-KeitaNeural",
  ko: "ko-KR-InJoonNeural",
  zh: "zh-CN-YunxiNeural",
  ar: "ar-SA-HamedNeural",
  hi: "hi-IN-MadhurNeural"
};

export const NEURAL_VOICE_PERSONAS = Object.freeze({
  "jamd:ava": { id: "jamd:ava", label: "Ava — warm female", kind: "female" },
  "jamd:andrew": { id: "jamd:andrew", label: "Andrew — warm male", kind: "male" },
  "jamd:emma": { id: "jamd:emma", label: "Emma — bright female (multilingual)", kind: "multilingual", voice: "en-US-EmmaMultilingualNeural" },
  "jamd:brian": { id: "jamd:brian", label: "Brian — calm male (multilingual)", kind: "multilingual", voice: "en-US-BrianMultilingualNeural" }
});

export const NEURAL_VOICE_IDS = Object.freeze(Object.keys(NEURAL_VOICE_PERSONAS));

const SPEECH_STYLES = {
  natural: { rate: "-2%", pitch: "-1Hz" },
  calm: { rate: "-8%", pitch: "-2Hz" },
  energetic: { rate: "+4%", pitch: "+2Hz" },
  deep: { rate: "-4%", pitch: "-8Hz" },
  fast: { rate: "+12%", pitch: "+1Hz" }
};

export const NEURAL_SPEECH_FORMAT = "audio-24khz-96kbitrate-mono-mp3";
export const MAX_NEURAL_TEXT = 3000;

export function normalizeSpokenBrand(value) {
  return String(value || "")
    .replace(/(^|[^\w@./-])JamdDmaj(?![\w/-]|\.\w)/gi, "$1Jamd")
    .replace(/(^|[^\w@./-])Jamd\s+Dmaj\b/gi, "$1Jamd")
    .replace(/(^|[^\w@./-])Jam\s+D\s+Maj\b/gi, "$1Jamd")
    .replace(/(^|[^\w@./-])Jam\s+Dmaj\b/gi, "$1Jamd");
}

function normalizePersonaId(value) {
  const clean = String(value || "").trim().toLowerCase();
  const id = clean.startsWith("jamd:") ? clean : `jamd:${clean}`;
  return Object.hasOwn(NEURAL_VOICE_PERSONAS, id) ? id : "jamd:ava";
}

function languageBase(locale) {
  const base = String(locale || "").toLowerCase().split(/[-_]/)[0];
  return Object.hasOwn(FEMALE_VOICES, base) ? base : "";
}

function voiceLocale(voice) {
  const parts = String(voice || "").split("-");
  return parts.length >= 2 ? `${parts[0]}-${parts[1]}` : "en-US";
}

export function resolveNeuralVoice(locale, voiceId = "jamd:ava", text = "") {
  const personaId = normalizePersonaId(voiceId);
  const persona = NEURAL_VOICE_PERSONAS[personaId];
  const requested = languageBase(locale);
  const hint = detectLanguageHint(text);
  const detected = Object.hasOwn(FEMALE_VOICES, hint.language) ? hint.language : "";
  const textLength = String(text || "").trim().length;
  const useDetected = Boolean(detected) && (
    hint.script === true
    || hint.score >= 2
    || (hint.score >= 1 && textLength >= 24)
    || !requested
  );
  let language = useDetected ? detected : (requested || detected || "en");
  if (!Object.hasOwn(FEMALE_VOICES, language)) language = "en";

  let selectedVoice;
  if (persona.kind === "female") {
    selectedVoice = FEMALE_VOICES[language];
  } else if (persona.kind === "male") {
    selectedVoice = MALE_VOICES[language] || FEMALE_VOICES[language];
  } else {
    selectedVoice = persona.voice;
  }
  return {
    voice: selectedVoice || "en-US-AvaMultilingualNeural",
    lang: voiceLocale(selectedVoice),
    language,
    persona: personaId,
    requestedLanguage: requested || "",
    detectedLanguage: useDetected ? detected : ""
  };
}

export function resolveSpeechStyle(value) {
  return SPEECH_STYLES[String(value || "").toLowerCase()] || SPEECH_STYLES.natural;
}

export function sanitizeNeuralText(value) {
  return String(value || "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:[a-z]+|#\d+|#x[\da-f]+);/gi, " ")
    .replace(/\bhttps?:\/\/\S+/gi, " link ")
    .replace(/[^\p{L}\p{M}\p{N}\s.,;:!?…¡¿'’\-。、，！？；：،؛؟।]/gu, " ")
    .replace(/\s+([.,;:!?…])/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NEURAL_TEXT);
}
