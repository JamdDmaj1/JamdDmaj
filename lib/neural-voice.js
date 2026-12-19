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

const VOICE_LOCALES = {
  en: "en-US",
  es: "es-US",
  fr: "fr-FR",
  de: "de-DE",
  it: "it-IT",
  pt: "pt-BR",
  ja: "ja-JP",
  ko: "ko-KR",
  zh: "zh-CN",
  ar: "ar-SA",
  hi: "hi-IN"
};

const SPEECH_STYLES = {
  natural: { rate: "-2%", pitch: "-1Hz" },
  calm: { rate: "-8%", pitch: "-2Hz" },
  energetic: { rate: "+4%", pitch: "+2Hz" },
  deep: { rate: "-4%", pitch: "-8Hz" }
};

export const NEURAL_SPEECH_FORMAT = "audio-24khz-96kbitrate-mono-mp3";
export const MAX_NEURAL_TEXT = 1200;

export function normalizeSpokenBrand(value) {
  return String(value || "")
    .replace(/(^|[^\w@./-])JamdDmaj(?![\w/-]|\.\w)/gi, "$1Jamd")
    .replace(/(^|[^\w@./-])Jamd\s+Dmaj\b/gi, "$1Jamd")
    .replace(/(^|[^\w@./-])Jam\s+D\s+Maj\b/gi, "$1Jamd")
    .replace(/(^|[^\w@./-])Jam\s+Dmaj\b/gi, "$1Jamd");
}

export function resolveNeuralVoice(locale) {
  const base = String(locale || "en").toLowerCase().split(/[-_]/)[0] || "en";
  const language = Object.hasOwn(FEMALE_VOICES, base) ? base : "en";
  return {
    voice: FEMALE_VOICES[language],
    lang: VOICE_LOCALES[language],
    language
  };
}

export function resolveSpeechStyle(value) {
  return SPEECH_STYLES[String(value || "").toLowerCase()] || SPEECH_STYLES.natural;
}

export function sanitizeNeuralText(value) {
  return String(value || "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NEURAL_TEXT);
}
