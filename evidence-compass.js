// JamdDmaj Evidence Compass: a topic-agnostic, live-search evidence lens.
//
// This module is pure data and deterministic analysis. It never asks a model
// to fill gaps. The client sends a topic to /api/live with mode "horizon" and
// renders the sources that were actually returned. Coverage, freshness and
// temporal signals are heuristics about those search results, never truth scores.

export const EVIDENCE_COMPASS_VERSION = 1;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TOPIC = 300;
const MAX_SNIPPET = 320;

const HTTP_URL = /^https?:\/\//i;

const KIND_LABELS = Object.freeze({
  reference: { en: "Reference", es: "Referencia" },
  news: { en: "News", es: "Prensa" },
  research: { en: "Research", es: "Investigación" },
  institutional: { en: "Institutional", es: "Institucional" },
  video: { en: "Video", es: "Video" },
  web: { en: "Web", es: "Web" }
});

const COVERAGE_LABELS = Object.freeze({
  none: { en: "No results", es: "Sin resultados" },
  narrow: { en: "Narrow", es: "Limitada" },
  partial: { en: "Partial", es: "Parcial" },
  broad: { en: "Broad", es: "Amplia" }
});

const FRESHNESS_LABELS = Object.freeze({
  unknown: { en: "No dates", es: "Sin fechas" },
  very_recent: { en: "Very recent", es: "Muy reciente" },
  recent: { en: "Recent", es: "Reciente" },
  year: { en: "Updated this year", es: "Actualizado este año" },
  older: { en: "Older", es: "Antiguo" }
});

const NOVELTY_LABELS = Object.freeze({
  no_trace: { en: "No trace in this search", es: "Sin rastro en esta búsqueda" },
  unknown: { en: "No dates to estimate it", es: "Sin fechas para estimarla" },
  very_new: { en: "Recent sources only", es: "Solo fuentes recientes" },
  recent: { en: "Recent activity", es: "Actividad reciente" },
  established: { en: "Includes older sources", es: "Incluye fuentes anteriores" }
});

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function decodeEntities(value) {
  return String(value ?? "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function cleanText(value, limit = MAX_SNIPPET) {
  const text = decodeEntities(String(value ?? "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
  return text.length > limit ? `${text.slice(0, limit - 1).trim()}…` : text;
}

const ES_HINTS = new Set([
  "que", "como", "cual", "cuales", "por", "para", "sobre", "evidencia", "brujula", "brújula", "mapa",
  "horizonte", "conocimiento", "tema", "estado", "nuevo", "nueva", "reciente", "hoy", "dime",
  "muestrame", "muéstrame", "puedes", "quiero", "saber", "sabes", "el", "la", "los", "las",
  "de", "del", "en", "es", "son", "una", "un", "que", "qué", "cómo", "cuéntame", "explica"
]);
const EN_HINTS = new Set([
  "what", "how", "is", "are", "the", "a", "an", "about", "for", "to", "of", "in", "on", "please",
  "can", "you", "show", "me", "evidence", "compass", "map", "topic", "new", "recent", "today",
  "explain", "tell", "known", "unknown", "latest", "state", "knowledge", "horizon", "what's"
]);

export function detectLanguage(text, fallback = "en") {
  const raw = String(text ?? "");
  const tokens = normalizeText(raw).split(" ").filter(Boolean);
  let es = 0;
  let en = 0;
  for (const token of tokens) {
    if (ES_HINTS.has(token)) es += 1;
    if (EN_HINTS.has(token)) en += 1;
  }
  if (/[¿¡ñáéíóúü]/i.test(raw)) es += 1;
  if (es > en) return "es";
  if (en > es) return "en";
  return fallback === "es" ? "es" : "en";
}

function stripRequestPrefixes(value) {
  let text = String(value ?? "").trim();
  const prefixes = [
    /^(?:por\s+favor|porfavor|porfa|please)[\s,:;\-]+/i,
    /^(?:oye|hey|hola|hello|hi)[\s,:;\-]+/i,
    /^(?:puedes|podr[ií]as|me\s+puedes|me\s+podr[ií]as|me\s+muestras|me\s+enseñas|me\s+dices|can\s+you|could\s+you|would\s+you)[\s]+/i,
    /^(?:mu[eé]strame|muestra|mostrar|ens[eé]ñame|dime|dame|hazme|prepara|abre|show\s+me|show|give\s+me|tell\s+me|let\s+me\s+see|open)[\s]+/i,
    /^(?:quiero\s+ver|quiero|necesito\s+ver|necesito|me\s+gustar[ií]a\s+ver|me\s+gustar[ií]a)[\s]+/i
  ];
  for (let pass = 0; pass < 8; pass += 1) {
    let changed = false;
    for (const prefix of prefixes) {
      const next = text.replace(prefix, "").trim();
      if (next !== text) {
        text = next;
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
  return text;
}

function cleanTopic(raw) {
  let value = String(raw ?? "").trim();
  value = value.replace(/^[¿?¡!.:;,\s]+/, "").replace(/[?.!,;:]+$/g, "").trim();
  value = value.replace(/^["'«»“”‘’]+|["'«»“”‘’]+$/g, "").trim();
  value = value.replace(/\s+/g, " ");
  value = value.replace(/^(?:de|sobre|acerca\s+de|del?|on|for|about|regarding|of)\s+/i, "").trim();
  if (!value || /^(?:de|del|sobre|acerca\s+de|para|en|on|for|about|regarding|of|the|a|an|el|la|los|las|un|una)$/i.test(value.trim())) return "";
  if (!value) return "";
  if (value.length > MAX_TOPIC) value = value.slice(0, MAX_TOPIC).trim();
  return value;
}

const COMMAND_PATTERNS = [
  { language: "es", regex: /^(?:la\s+)?br[uú]jula\s+(?:de\s+)?evidencia\s*(?::|-|—|–)?\s*(?:(?:de|sobre|acerca\s+de|para|del?|en)\s+)?(.+)$/i },
  { language: "es", regex: /^(?:el\s+)?(?:mapa|horizonte)\s+(?:de\s+)?(?:evidencia|conocimiento)\s*(?::|-|—|–)?\s*(?:(?:de|sobre|acerca\s+de|para|del?|en)\s+)?(.+)$/i },
  { language: "es", regex: /^(?:cu[aá]l\s+es\s+)?(?:el\s+)?(?:estado|nivel)\s+de\s+(?:la\s+)?evidencia\s*(?::|-|—|–)?\s*(?:(?:de|sobre|acerca\s+de|para|del?|en)\s+)?(.+)$/i },
  { language: "es", regex: /^(?:qu[eé]\s+evidencia\s+(?:hay|existe)|qu[eé]\s+se\s+sabe\s+y\s+qu[eé]\s+no\s+se\s+sabe|qu[eé]\s+se\s+conoce\s+y\s+qu[eé]\s+no)\s+(?:de|sobre|acerca\s+de|del?)\s+(.+)$/i },
  { language: "es", regex: /^qu[eé]\s+tan\s+(?:establecid[oa]|nuev[oa]|reciente|conocid[oa])\s+(?:est[aá]|es)\s+(.+)$/i },
  { language: "es", regex: /^(?:cu[aá]l\s+es\s+)?(?:la\s+)?(?:evidencia|informe\s+de\s+evidencia)\s+(?:de|sobre|acerca\s+de|del?)\s+(.+)$/i },
  { language: "en", regex: /^(?:the\s+)?evidence\s+compass\s*(?::|-|—|–)?\s*(?:(?:for|on|about|regarding|of)\s+)?(.+)$/i },
  { language: "en", regex: /^(?:the\s+)?(?:evidence\s+map|knowledge\s+horizon|knowledge\s+map|evidence\s+atlas)\s*(?::|-|—|–)?\s*(?:(?:for|on|about|regarding|of)\s+)?(.+)$/i },
  { language: "en", regex: /^(?:what(?:'s|\s+is)\s+)?(?:the\s+)?state\s+of\s+(?:the\s+)?evidence\s*(?::|-|—|–)?\s*(?:(?:for|on|about|regarding|of)\s+)?(.+)$/i },
  { language: "en", regex: /^(?:what\s+is\s+known\s+and\s+(?:what\s+is\s+)?unknown\s+about|what\s+do\s+we\s+know\s+and\s+not\s+know\s+about|how\s+established\s+is|how\s+new\s+is)\s+(.+)$/i },
  { language: "en", regex: /^(?:what(?:'s|\s+is)\s+)?(?:the\s+)?evidence\s+(?:on|for|about|regarding|of)\s+(.+)$/i }
];

export function parseEvidenceCommand(text, options = {}) {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  // A command itself is not a secret lookup. Private-looking queries remain
  // blocked by the server before any provider is called.
  let working = raw.replace(/^[¿?¡!]+/, "").replace(/[?.!]+$/g, "").trim();
  working = stripRequestPrefixes(working);
  for (const pattern of COMMAND_PATTERNS) {
    const match = working.match(pattern.regex);
    if (!match) continue;
    const topic = cleanTopic(match[1]);
    if (!topic) return null;
    const fallback = options.fallbackLanguage === "es" ? "es" : "en";
    return { topic, language: pattern.language || detectLanguage(raw, fallback), raw };
  }
  return null;
}

export function topicFromQuestion(text, options = {}) {
  const original = String(text ?? "")
    .replace(/\r/g, "")
    .replace(/\n\nAttached file:[\s\S]*$/i, "")
    .replace(/\n+/g, " ")
    .trim();
  if (!original) return { topic: "", language: options.fallbackLanguage === "es" ? "es" : "en" };
  const fallback = options.fallbackLanguage === "es" ? "es" : "en";
  const language = detectLanguage(original, fallback);
  let working = original.replace(/^[¿?¡!]+/, "").replace(/[?.!]+$/g, "").trim();
  working = stripRequestPrefixes(working);
  const prefixes = [
    /^(?:qué|que)\s+(?:es|son|significa|significan|fue|fueron)\s+/i,
    /^c[oó]mo\s+(?:funciona|funcionan|se\s+\w+)\s+/i,
    /^por\s+qu[eé]\s+/i,
    /^para\s+qu[eé]\s+sirve(?:n)?\s+/i,
    /^qui[eé]n(?:es)?\s+(?:es|son|fue|fueron)\s+/i,
    /^cu[aá]l\s+es\s+|^cu[aá]les\s+son\s+/i,
    /^cu[aá]ndo\s+|^d[oó]nde\s+/i,
    /^(?:h[aá]blame|cu[eé]ntame)\s+(?:de|sobre)\s+/i,
    /^expl[ií]came\s+(?:de|sobre|qu[eé]\s+es)?\s*/i,
    /^explica\s+/i,
    /^dime\s+(?:de|sobre|qu[eé]\s+es)?\s*/i,
    /^sobre\s+/i,
    /^what\s+(?:is|are|was|were)\s+/i,
    /^what\s+does\s+.+?\s+mean\s*/i,
    /^how\s+(?:does|do|did)\s+/i,
    /^why\s+|^who\s+(?:is|are|was|were)\s+|^when\s+|^where\s+/i,
    /^tell\s+me\s+(?:about|more\s+about)\s+/i,
    /^explain\s+(?:to\s+me\s+)?/i,
    /^describe\s+|^define\s+/i,
    /^about\s+/i,
    /^give\s+me\s+(?:info|information)\s+(?:on|about)\s+/i,
    /^information\s+(?:on|about)\s+/i
  ];
  for (let pass = 0; pass < 4; pass += 1) {
    let changed = false;
    for (const prefix of prefixes) {
      const next = working.replace(prefix, "").trim();
      if (next !== working) {
        working = next;
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
  let topic = cleanTopic(working);
  if (!topic) topic = cleanTopic(original);
  return { topic, language };
}

const TOPIC_STOP_WORDS = new Set([
  "what", "whats", "is", "are", "was", "were", "the", "a", "an", "of", "about", "on", "for", "in", "to",
  "and", "or", "how", "why", "who", "whom", "which", "when", "where", "does", "do", "did", "can",
  "could", "should", "would", "please", "tell", "me", "explain", "describe", "define", "mean",
  "means", "new", "latest", "recent", "news", "today", "current", "currently", "now", "evidence",
  "compass", "map", "horizon", "knowledge", "topic", "state", "known", "unknown", "research",
  "investigate", "source", "sources", "verification", "verify", "fact", "facts", "happen",
  "happened", "exactly", "overview", "information", "info", "about", "this", "that", "these", "those",
  "que", "qué", "es", "son", "fue", "fueron", "el", "la", "los", "las", "un", "una", "unos", "unas",
  "de", "del", "al", "en", "sobre", "por", "para", "con", "y", "o", "como", "cómo", "porque",
  "porqué", "quién", "quien", "quiénes", "quienes", "cuando", "cuándo", "donde", "dónde", "cual",
  "cuál", "cuales", "cuáles", "esta", "está", "están", "este", "esto", "eso", "más", "mas", "muy",
  "se", "lo", "le", "les", "mi", "mis", "tu", "tus", "su", "sus", "me", "te", "nos", "han", "hay",
  "tiene", "tienen", "haz", "hazme", "dime", "explica", "explícame", "cuéntame", "cuentame", "evidencia",
  "brújula", "brujula", "mapa", "horizonte", "conocimiento", "tema", "estado", "conocido",
  "desconocido", "nuevo", "nueva", "reciente", "recientes", "hoy", "actual", "actualmente", "ahora",
  "noticias", "investiga", "investigar", "busca", "buscar", "fuente", "fuentes", "información",
  "informacion"
]);

const CJK_CHAR_REGEX = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u;
const CJK_STOP_GRAMS = new Set([
  "什么", "是什", "怎么", "如何", "哪个", "哪些", "为何", "是否", "请问", "关于", "最新", "今天", "新闻", "消息",
  "とは", "です", "ます", "について", "무엇", "어떤", "대한", "관련", "최신", "뉴스"
]);

function normalizeForMatching(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function relevanceTerms(topic) {
  const raw = normalizeForMatching(topic).split(" ").filter(Boolean);
  const terms = [];
  for (const token of raw) {
    if (token.length < 2 || TOPIC_STOP_WORDS.has(token) || CJK_STOP_GRAMS.has(token)) continue;
    if (CJK_CHAR_REGEX.test(token)) {
      // Chinese, Japanese and Korean are often written without spaces. Search
      // for overlapping character bigrams instead of discarding the topic.
      const characters = [...token];
      for (let index = 0; index < characters.length - 1; index += 1) {
        const gram = characters[index] + characters[index + 1];
        if (!CJK_STOP_GRAMS.has(gram)) terms.push(gram);
      }
    } else {
      terms.push(token);
    }
  }
  if (!terms.length) {
    // All words were stopwords (for example a topic literally called "new").
    // Require a real title match rather than accepting every result.
    return [...new Set(raw)].slice(0, 16);
  }
  return [...new Set(terms)].slice(0, 24);
}

function isRelevantResult(topic, result) {
  const terms = relevanceTerms(topic);
  if (!terms.length) return false;
  // Title-level matching is deliberately stricter than matching the full
  // extracted article content: a passing mention inside an unrelated film
  // article or search snippet must not count as a source on the topic.
  const haystack = normalizeForMatching(result?.title || result?.url || "");
  return terms.some((term) => {
    if (/[^\x00-\x7F]/.test(term)) return haystack.includes(term);
    const stem = term.length >= 5 ? term.replace(/(?:es|s)$/i, "") : term;
    const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}[\\p{L}\\p{N}]*`, "u").test(haystack);
  });
}

function kindOf(result) {
  const type = String(result?.type || "").toLowerCase();
  const host = domainOf(result?.url);
  if (type.includes("wikipedia") || host.endsWith("wikipedia.org")) return "reference";
  if (type.includes("news") || host === "news.google.com" || host.includes("news.")) return "news";
  if (type.includes("video") || host.includes("youtube.com") || host.includes("youtu.be")) return "video";
  if (/(^|\.)(gov|edu|int)$/.test(host)) return "institutional";
  if (/(^|\.)(arxiv\.org|doi\.org|pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov|nature\.com|sciencedirect\.com|springer\.com|ieee\.org|acm\.org|researchgate\.net)$/.test(host)) return "research";
  return "web";
}

function domainOf(url) {
  try {
    const parsed = new URL(url);
    if (!/^https?:$/.test(parsed.protocol)) return "";
    return parsed.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

function canonicalResultUrl(value) {
  try {
    const parsed = new URL(value);
    if (!/^https?:$/.test(parsed.protocol)) return "";
    if (/(^|\.)bing\.com$/i.test(parsed.hostname) && /\/news\/apiclick\.aspx$/i.test(parsed.pathname)) {
      const target = parsed.searchParams.get("url");
      if (target) {
        const inner = new URL(target);
        if (/^https?:$/.test(inner.protocol)) return inner.href;
      }
    }
    return parsed.href;
  } catch {
    return "";
  }
}

function normalizePublished(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : "";
}

function ageDays(iso, now) {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  return Math.max(0, Math.floor((now - time) / DAY_MS));
}

function pickLabel(table, key, language) {
  return (table[key] && (table[key][language] || table[key].en)) || "";
}

function coverageOf(count, domains, kinds) {
  if (count === 0) return "none";
  if (count <= 2 || domains <= 1) return "narrow";
  if (count >= 6 && domains >= 4 && kinds >= 2) return "broad";
  return "partial";
}

export function buildEvidenceReport(options = {}) {
  const topic = String(options.topic || "").trim();
  const language = options.language === "es" ? "es" : "en";
  const es = language === "es";
  const payload = options.payload || {};
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const rawResults = Array.isArray(payload.results) ? payload.results : [];
  const sources = [];
  const seenUrls = new Set();
  let discarded = 0;
  let discardedDuplicate = 0;

  for (const raw of rawResults) {
    const url = String(raw?.url || "").trim();
    if (!url || !HTTP_URL.test(url)) {
      discarded += 1;
      continue;
    }
    const normalizedUrl = canonicalResultUrl(url);
    if (!normalizedUrl) { discarded += 1; continue; }
    if (seenUrls.has(normalizedUrl)) {
      discardedDuplicate += 1;
      continue;
    }
    if (!isRelevantResult(topic, raw)) {
      discarded += 1;
      continue;
    }
    seenUrls.add(normalizedUrl);
    const domain = domainOf(normalizedUrl);
    if (!domain) {
      discarded += 1;
      continue;
    }
    const kind = kindOf({ ...raw, url: normalizedUrl });
    const published = normalizePublished(raw?.published);
    sources.push({
      title: cleanText(raw?.title || domain || "Fuente", 180),
      url: normalizedUrl,
      domain,
      kind,
      kindLabel: pickLabel(KIND_LABELS, kind, language),
      snippet: cleanText(raw?.content || raw?.snippet || "", MAX_SNIPPET),
      published,
      ageDays: published ? ageDays(published, now) : null
    });
  }

  const count = sources.length;
  const domainSet = new Set(sources.map((source) => source.domain));
  const domains = domainSet.size;
  const kindCounts = {};
  for (const source of sources) kindCounts[source.kind] = (kindCounts[source.kind] || 0) + 1;
  const kindCount = Object.keys(kindCounts).length;
  const dated = sources.filter((source) => source.published).sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
  const datedCount = dated.length;
  const newestDate = dated[0]?.published || "";
  const oldestDate = dated[dated.length - 1]?.published || "";
  const newestAge = datedCount ? ageDays(newestDate, now) : null;
  const oldestAge = datedCount ? ageDays(oldestDate, now) : null;
  const topDomainEntry = [...sources.reduce((map, source) => {
    map.set(source.domain, (map.get(source.domain) || 0) + 1);
    return map;
  }, new Map()).entries()].sort((a, b) => b[1] - a[1])[0];
  const topDomain = topDomainEntry?.[0] || "";
  const topDomainCount = topDomainEntry?.[1] || 0;

  const coverageKey = coverageOf(count, domains, kindCount);
  const freshnessKey = !datedCount ? "unknown" : newestAge <= 7 ? "very_recent" : newestAge <= 30 ? "recent" : newestAge <= 365 ? "year" : "older";
  const noveltyKey = count === 0 ? "no_trace" : !datedCount ? "unknown" : oldestAge <= 30 ? "very_new" : newestAge <= 30 ? "recent" : "established";
  const coverage = {
    key: coverageKey,
    label: pickLabel(COVERAGE_LABELS, coverageKey, language),
    count,
    domains,
    datedCount,
    kindCount,
    rawCount: rawResults.length,
    discarded,
    discardedDuplicate
  };
  const freshness = {
    key: freshnessKey,
    label: pickLabel(FRESHNESS_LABELS, freshnessKey, language),
    newestDate,
    newestAgeDays: newestAge
  };
  const novelty = { key: noveltyKey, label: pickLabel(NOVELTY_LABELS, noveltyKey, language) };

  const gaps = [];
  const suggestions = [];
  const newsCount = kindCounts.news || 0;
  const researchCount = (kindCounts.research || 0) + (kindCounts.institutional || 0);
  const addGap = (en, esText) => { if (gaps.length < 6) gaps.push(es ? esText : en); };

  if (count === 0) {
    if (rawResults.length) {
      addGap(
        rawResults.length === 1
          ? "The search returned 1 result, but it did not look relevant to the topic; I did not count it as evidence."
          : `The search returned ${rawResults.length} results, but none looked relevant to the topic; I did not count them as evidence.`,
        rawResults.length === 1
          ? "La búsqueda devolvió 1 resultado, pero no parecía relevante para el tema; no lo conté como evidencia."
          : `La búsqueda devolvió ${rawResults.length} resultados, pero ninguno parecía relevante para el tema; no los conté como evidencia.`
      );
    }
    addGap(
      "No relevant sources were found for this topic in this live search. That does not prove it does not exist: it may be very new, written another way, or not indexed. Try an original-language name, a synonym, a primary source, or a more specific query.",
      "No se localizaron fuentes relevantes para este tema en esta búsqueda en vivo. Eso no demuestra que no exista: puede ser muy nuevo, estar escrito de otra forma o no estar indexado. Prueba el nombre original, un sinónimo, una fuente primaria o una búsqueda más específica."
    );
  } else {
    if (discarded) {
      addGap(
        discarded === 1
          ? "1 search result was left out for low topical relevance (a lexical heuristic)."
          : `${discarded} search results were left out for low topical relevance (a lexical heuristic).`,
        discarded === 1
          ? "Se descartó 1 resultado por baja relación con el tema (una heurística léxica)."
          : `Se descartaron ${discarded} resultados por baja relación con el tema (una heurística léxica).`
      );
    }
    if (count <= 2) {
      addGap(
        count === 1 ? "Only 1 relevant result was found." : `Only ${count} relevant results were found.`,
        count === 1 ? "Solo se encontró 1 resultado relevante." : `Solo se encontraron ${count} resultados relevantes.`
      );
    }
    if (domains <= 2) {
      addGap(
        domains === 1
          ? "Only 1 independent domain is represented; triangulation is limited."
          : `Only ${domains} independent domains are represented; triangulation is limited.`,
        domains === 1
          ? "Hay solo 1 dominio independiente representado; la triangulación es limitada."
          : `Hay solo ${domains} dominios independientes representados; la triangulación es limitada.`
      );
    } else if (topDomainCount > count * 0.5) {
      addGap(
        `${topDomainCount} of ${count} results come from the same domain (${topDomain}).`,
        `${topDomainCount} de ${count} resultados provienen del mismo dominio (${topDomain}).`
      );
    }
    if (!newsCount) {
      addGap(
        "No press or news results appeared in this search.",
        "No aparecieron resultados de prensa o noticias en esta búsqueda."
      );
    }
    if (!researchCount) {
      addGap(
        "No academic or institutional sources were detected among these results.",
        "No se detectaron fuentes académicas o institucionales entre estos resultados."
      );
    }
    if (!datedCount) {
      addGap(
        "No source includes a publication date; freshness cannot be measured from this search.",
        "Ninguna fuente incluye fecha de publicación; no se puede medir la frescura con esta búsqueda."
      );
    } else if (datedCount < count) {
      addGap(
        datedCount === 1
          ? `Only 1 of ${count} relevant sources includes a publication date.`
          : `Only ${datedCount} of ${count} relevant sources include a publication date.`,
        datedCount === 1
          ? `Solo 1 de ${count} fuentes relevantes incluye fecha de publicación.`
          : `Solo ${datedCount} de ${count} fuentes relevantes incluyen fecha de publicación.`
      );
    }
    if (noveltyKey === "very_new") {
      if (count <= 2 || domains <= 2) {
        addGap(
          "There are few relevant sources and all dated ones are from the last 30 days: this could be a very new topic or a recent story. Try other names, dates or primary sources.",
          "Hay pocas fuentes relevantes y todas las fechadas son de los últimos 30 días: podría ser un tema muy nuevo o una noticia reciente. Prueba otros nombres, fechas o fuentes primarias."
        );
      } else {
        addGap(
          "All dated sources are from the last 30 days; no older dated sources appeared in these results.",
          "Todas las fuentes fechadas son de los últimos 30 días; no aparecieron fuentes fechadas más antiguas en estos resultados."
        );
      }
    } else if (newestAge !== null && newestAge > 365) {
      addGap(
        "The newest dated source is more than a year old.",
        "La fuente fechada más reciente tiene más de un año."
      );
    }
  }

  if (count === 0) {
    suggestions.push(
      es ? "Prueba con el nombre original o un sinónimo del tema." : "Try the original name or a synonym for the topic.",
      es ? "Busca una fuente primaria: documento oficial, artículo, autor o anuncio original." : "Look for a primary source: an official document, paper, author or original announcement.",
      es ? "Si el tema es nuevo, intenta una búsqueda en otro idioma o una frase más específica." : "If the topic is new, try a search in another language or a more specific phrase."
    );
  } else {
    if (domains < 4) suggestions.push(es ? "Busca una fuente independiente adicional." : "Look for one more independent source.");
    if (!researchCount) suggestions.push(es ? "Busca una fuente primaria u oficial." : "Look for a primary or official source.");
    if (datedCount < count) suggestions.push(es ? "Comprueba las fechas en las fuentes originales." : "Check dates on the original sources.");
    if (noveltyKey === "very_new") suggestions.push(es ? "Busca antecedentes con otros nombres o fechas anteriores." : "Search for earlier mentions under other names or dates.");
    suggestions.push(es ? "Abre las fuentes y verifica las afirmaciones concretas." : "Open the sources and verify specific claims.");
    if (suggestions.length > 4) suggestions.length = 4;
  }

  return {
    version: EVIDENCE_COMPASS_VERSION,
    topic,
    language,
    query: String(payload.query || topic),
    retrievedAt: payload.retrievedAt || new Date(now).toISOString(),
    generatedAt: new Date(now).toISOString(),
    coverage,
    freshness,
    novelty,
    kindCounts,
    sources,
    gaps,
    suggestions
  };
}

export function summarizeEvidenceReport(report) {
  if (!report || !report.coverage) return "";
  const es = report.language === "es";
  if (!report.coverage.count) {
    return es
      ? `No localicé fuentes relevantes para «${report.topic}» en esta búsqueda en vivo. Puede ser un tema muy nuevo, estar escrito de otra forma o no estar indexado; no implica que no exista. Las sugerencias están en la tarjeta.`
      : `I did not find relevant sources for “${report.topic}” in this live search. It may be very new, written another way, or not indexed; this does not mean it does not exist. The card lists possible next steps.`;
  }
  const sources = report.coverage.count === 1 ? (es ? "1 fuente relevante" : "1 relevant source") : (es ? `${report.coverage.count} fuentes relevantes` : `${report.coverage.count} relevant sources`);
  const domains = report.coverage.domains === 1 ? (es ? "1 dominio" : "1 domain") : (es ? `${report.coverage.domains} dominios` : `${report.coverage.domains} domains`);
  return es
    ? `Brújula de evidencia para «${report.topic}»: ${sources} de ${domains}. Cobertura: ${report.coverage.label.toLowerCase()}; ${report.novelty.label.toLowerCase()}. La tarjeta muestra fuentes, vacíos y límites; medir la búsqueda no es medir la verdad.`
    : `Evidence compass for “${report.topic}”: ${sources} from ${domains}. Coverage: ${report.coverage.label.toLowerCase()}; ${report.novelty.label.toLowerCase()}. The card shows sources, gaps and limits; measuring the search is not measuring the truth.`;
}

export function getEvidenceKindLabel(kind, language = "en") {
  return pickLabel(KIND_LABELS, kind, language === "es" ? "es" : "en");
}

export function buildEvidenceKnowledge() {
  return [
    "EVIDENCE COMPASS — UNIVERSAL LIVE EVIDENCE LENS (verified build capability):",
    "- The local client can run a topic-agnostic live search and show a deterministic evidence card for any topic, including a brand-new or not-yet-indexed subject. It is available from the Evidence button on ordinary assistant replies and via explicit chat commands such as 'brújula de evidencia de <tema>' / 'evidence compass for <topic>', 'estado de la evidencia sobre <tema>', or 'how established is <topic>'.",
    "- It asks /api/live for mode horizon (a forced live search for general topics), then filters out sources whose title is not lexically relevant to the topic (Unicode-aware, including CJK and other non-Latin scripts). Bing news redirects are resolved to the publisher domain. The card shows coverage of the search (counts of relevant sources/domains and source kinds), freshness from publication dates, a cautious temporal signal (recent sources only, recent activity, older sources included, or insufficient dates), coverage gaps, and short excerpts plus links. Scores describe what this search found at that moment; they are not truth scores, ratings of source quality, or proof of absence. Recent page dates do not prove a topic is new. Never present them as certainty.",
    "- If no relevant sources are found, it says the search found no relevant sources and does not imply the topic is false or nonexistent. A missing result may mean a very new topic, another spelling/language, or no indexed sources. The card suggests primary sources or another search. Do not invent facts, sources, dates or a verdict to fill the gap.",
    "- The model itself cannot run this lookup. The client runs it before the login/model path and the results are deterministic. Do not claim to have performed an evidence search unless the card is actually present. Explain the capability accurately, including that coverage, freshness and temporal signals are heuristics over the retrieved sources, not a certification.",
    "- Private-looking queries (for example seed phrase, private key, password, email or wallet-address patterns) are blocked by the server and never sent to search providers. This lens is topic-level; it does not publish private chats or build a public wiki."
  ].join("\n");
}

const API = Object.freeze({
  EVIDENCE_COMPASS_VERSION,
  normalizeText,
  detectLanguage,
  parseEvidenceCommand,
  topicFromQuestion,
  buildEvidenceReport,
  summarizeEvidenceReport,
  getEvidenceKindLabel,
  buildEvidenceKnowledge
});

export default API;

if (typeof window !== "undefined") {
  window.JamdEvidenceCompass = API;
}
