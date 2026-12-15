(() => {
  const INTERRUPT_EXACT = /^(wait|stop|hold on|hold|pause|no|nope|hey|hello|hola|excuse me|actually|listen|quiet|shh|silence|what|why|how|who|when|where|yes|yeah|ok|okay|right|espera|para|oye|silencio|escucha|basta|que|qué|cómo|como|por que|por qué|quien|quién|cuando|cuándo|donde|dónde|si|sí|bueno|mira)$/i;
  const STRONG_INTERRUPT = /\b(wait|stop|hold on|hold|pause|quiet|shh|silence|excuse me|actually|listen|sorry|espera|para|oye|silencio|escucha|perdona|perdón|un momento)\b/i;
  const STRONG_COMMAND = /^(wait|stop|hold on|hold|pause|no|nope|quiet|shh|silence|shut up|excuse me|listen|basta|espera|para|oye|silencio|escucha|perdona|perdón|un momento)\b/i;

  function normalizeText(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}'\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function words(value) {
    const clean = normalizeText(value);
    return clean ? clean.split(" ") : [];
  }

  function isInterruptPhrase(value) {
    const clean = normalizeText(value);
    if (!clean) return false;
    if (INTERRUPT_EXACT.test(clean)) return true;
    return clean.length <= 60 && STRONG_INTERRUPT.test(clean);
  }

  function isLikelyBargeIn(transcript, assistantText) {
    const clean = normalizeText(transcript);
    const spoken = words(transcript);
    if (!spoken.length) return false;
    const assistantWords = new Set(words(assistantText));
    const matched = spoken.filter((word) => assistantWords.has(word)).length;
    const overlap = matched / spoken.length;
    if (STRONG_COMMAND.test(clean) && spoken.length <= 5) return true;
    if (isInterruptPhrase(clean)) return overlap < 0.7;
    if (spoken.length < 2) return false;
    if (!assistantWords.size) return true;
    return overlap < 0.5;
  }

  const model = { normalizeText, words, isInterruptPhrase, isLikelyBargeIn };
  if (typeof window !== "undefined") window.JamdBargeInModel = model;
  if (typeof globalThis !== "undefined") globalThis.JamdBargeInModel = model;
})();
