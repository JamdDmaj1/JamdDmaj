const LANGUAGE_HINTS = {
  en: new Set(["the", "is", "are", "what", "who", "how", "latest", "current", "news", "price", "today", "yesterday", "show", "find", "best", "please", "tell", "hello", "hi", "help", "thanks", "you", "your", "can"]),
  es: new Set(["el", "los", "las", "quien", "cuando", "cuanto", "precio", "precios", "noticias", "hoy", "ayer", "manana", "presidente", "porque", "esta", "estan", "del", "una", "uno", "buscar", "ultima", "ultimo", "hola", "soy", "puedes", "ayudar", "gracias", "bien", "estas", "estoy", "tengo", "para", "con", "respuesta", "aqui", "claro"]),
  fr: new Set(["le", "les", "des", "du", "qui", "quoi", "prix", "aujourdhui", "dernier", "derniere", "nouvelles", "actualite", "dans", "avec", "comment", "quel", "bonjour", "merci", "je", "suis", "peux", "aider", "vous", "oui"]),
  de: new Set(["der", "die", "das", "wer", "was", "wie", "preis", "heute", "gestern", "morgen", "neu", "neueste", "nachrichten", "ist", "und", "nicht", "aktuell", "hallo", "danke", "ich", "bin", "kann", "helfen", "sie", "mit", "ja"]),
  pt: new Set(["quem", "qual", "preco", "noticias", "hoje", "ontem", "amanha", "ultimo", "ultima", "voce", "nao", "uma", "dos", "das", "em", "como", "ola", "obrigado", "obrigada", "eu", "sou", "posso", "ajudar", "com", "sim", "aqui"]),
  it: new Set(["chi", "cosa", "come", "prezzo", "notizie", "oggi", "ieri", "domani", "ultimo", "ultima", "della", "che", "sono", "perche", "quale", "ciao", "grazie", "io", "posso", "aiutare", "tu", "con", "si", "qui"])
};

export function detectLanguageHint(value) {
  const text = String(value || "");
  if (/[\u3040-\u30ff]/.test(text)) return { language: "ja", score: 10, script: true };
  if (/[\uac00-\ud7af]/.test(text)) return { language: "ko", score: 10, script: true };
  if (/[\u0600-\u06ff]/.test(text)) return { language: "ar", score: 10, script: true };
  if (/[\u0900-\u097f]/.test(text)) return { language: "hi", score: 10, script: true };
  if (/[\u4e00-\u9fff]/.test(text)) return { language: "zh", score: 10, script: true };
  if (/[\u0400-\u04ff]/.test(text)) return { language: "ru", score: 10, script: true };
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const tokens = normalized.split(/[^a-z0-9']+/).filter(Boolean);
  let best = "en";
  let bestScore = 0;
  for (const [language, words] of Object.entries(LANGUAGE_HINTS)) {
    let score = 0;
    for (const token of tokens) {
      if (words.has(token)) score += 1;
    }
    if (score > bestScore) {
      best = language;
      bestScore = score;
    }
  }
  return { language: best, score: bestScore, script: false };
}

export function detectTextLanguage(value) {
  return detectLanguageHint(value).language;
}
