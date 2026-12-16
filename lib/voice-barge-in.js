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


  const PAUSE_PATTERN = /^(?:no|nope|wait|stop|hold|hold on|pause|quiet|shh|silence|shut up|excuse me|listen|basta|espera|para|oye|silencio|escucha|perdona|perd\u00f3n|un momento|momento|calma|ok|okay|no gracias|no thank you|gracias|thanks|thank you)$/i;
  const RESUME_BASE_PATTERN = /^(?:continua|continuar|contin\u00faa|sigue|seguir|continue|go on|keep going|carry on|resume|pick up where you left off|finish|finish your (?:thought|answer|reply)|termina|termina tu respuesta|continue your answer|resume your answer)(?: (?:con|with)? ?(?:lo que estabas diciendo|lo que dec\u00edas|lo que decias|tu respuesta|la respuesta|el mensaje|la explicaci\u00f3n|la explicacion|la historia|la idea|tu explicaci\u00f3n|tu explicacion|lo que ibas diciendo|hablando|talking|donde estabas|por donde ibas|donde te quedaste|donde ibas|desde donde te quedaste|desde donde estabas|where you left off|where you stopped|what you were saying|your answer|the answer))?(?: (?:por favor|please))?$/i;
  const RESUME_QUESTION_PATTERN = /^(?:where were you|where were we|what were you saying|what was i saying|d\u00f3nde estabas|donde estabas|d\u00f3nde ibas|donde ibas|qu\u00e9 estabas diciendo|que estabas diciendo|qu\u00e9 dec\u00edas|que decias|en qu\u00e9 estabas|en que estabas|d\u00f3nde te quedaste|donde te quedaste|en qu\u00e9 est\u00e1bamos|en que estabamos|qu\u00e9 est\u00e1bamos diciendo|que estabamos diciendo|qu\u00e9 estabamos diciendo)(?: (?:por favor|please))?$/i;

  function stripLeadingFillers(value) {
    return normalizeText(value)
      .replace(/^(?:(?:no|nope|ok|okay|okey|si|s\u00ed|bueno|bien|vale|espera|wait|hold|hold on|pause|stop|para|actually|please|por favor|va|dale|as\u00ed|asi|claro|de acuerdo|oye|mira|a ver|vamos|pero|solo|s\u00f3lo|nada)\s+)+/i, "")
      .replace(/\s+(?:por favor|please)$/i, "")
      .trim();
  }

  function isPauseOnlyCommand(value) {
    const raw = normalizeText(value);
    if (!raw) return false;
    const stripped = stripLeadingFillers(raw);
    return PAUSE_PATTERN.test(raw) || PAUSE_PATTERN.test(stripped);
  }

  function isResumeCommand(value) {
    const raw = normalizeText(value);
    if (!raw) return false;
    const stripped = stripLeadingFillers(raw);
    if (isPauseOnlyCommand(raw)) return false;
    return RESUME_BASE_PATTERN.test(stripped) || RESUME_QUESTION_PATTERN.test(stripped);
  }

  function classifyInterruption(value) {
    if (isResumeCommand(value)) return "resume";
    if (isPauseOnlyCommand(value)) return "pause";
    return "other";
  }

  const model = { normalizeText, words, isInterruptPhrase, isLikelyBargeIn, isPauseOnlyCommand, isResumeCommand, classifyInterruption };
  if (typeof window !== "undefined") window.JamdBargeInModel = model;
  if (typeof globalThis !== "undefined") globalThis.JamdBargeInModel = model;
})();
