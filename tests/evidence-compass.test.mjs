import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import api from "../evidence-compass.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const packageVersion = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const NOW = Date.parse("2026-12-25T00:00:00Z");
const REPORT_OPTIONS = (topic, results, language = "es", now = NOW) => ({
  topic,
  language,
  payload: { query: topic, results, retrievedAt: "2026-12-25T00:00:00Z" },
  now
});
const result = (title, url, type, published = "", snippet = "") => ({ title, url, type, published, snippet });

test("evidence commands parse any topic in Spanish and English", () => {
  const cases = [
    ["brújula de evidencia de la fotosíntesis", "la fotosíntesis", "es"],
    ["muéstrame la brújula de evidencia: agujeros negros", "agujeros negros", "es"],
    ["¿Puedes mostrar el mapa de evidencia sobre el café?", "el café", "es"],
    ["¿Qué evidencia hay sobre la fotosíntesis?", "la fotosíntesis", "es"],
    ["estado de la evidencia sobre el nuevo estándar", "el nuevo estándar", "es"],
    ["¿Qué tan establecido está un tema inventado?", "un tema inventado", "es"],
    ["evidence compass for photosynthesis", "photosynthesis", "en"],
    ["show me the evidence compass for quantum computing", "quantum computing", "en"],
    ["What is the state of the evidence on sleep?", "sleep", "en"],
    ["What's the evidence for cold fusion?", "cold fusion", "en"],
    ["how established is photosynthesis?", "photosynthesis", "en"],
    ["evidence map for DeepSeek Harness", "DeepSeek Harness", "en"],
    ["knowledge horizon: un tema completamente nuevo", "un tema completamente nuevo", "en"],
    ["brújula de evidencia de 量子力学", "量子力学", "es"],
    ["brújula de evidencia de X", "X", "es"],
    ["evidence compass for X", "X", "en"]
  ];
  for (const [text, topic, language] of cases) {
    const parsed = api.parseEvidenceCommand(text);
    assert.ok(parsed, text);
    assert.equal(parsed.topic, topic, text);
    assert.equal(parsed.language, language, text);
  }
  for (const text of ["brújula de evidencia", "hola", "abre ajustes", "¿dónde está la fotosíntesis?", "what is a quasar?", "evidence compass for", ""]) {
    assert.equal(api.parseEvidenceCommand(text), null, text);
  }
});

test("ordinary questions become clean topics without losing the subject", () => {
  assert.deepEqual(api.topicFromQuestion("¿Qué es la fotosíntesis?"), { topic: "la fotosíntesis", language: "es" });
  assert.equal(api.topicFromQuestion("¿Cómo funciona la fotosíntesis?").topic, "la fotosíntesis");
  assert.equal(api.topicFromQuestion("cuéntame sobre los agujeros negros").topic, "los agujeros negros");
  assert.equal(api.topicFromQuestion("What is a newly invented thing?").topic, "a newly invented thing");
  assert.equal(api.topicFromQuestion("What is X?").topic, "X");
  assert.equal(api.topicFromQuestion("dime sobre DeepSeek Harness").topic, "DeepSeek Harness");
  assert.equal(api.topicFromQuestion("Explain how photosynthesis works.").topic, "how photosynthesis works");
  assert.equal(api.topicFromQuestion("   ").topic, "");
  assert.equal(api.topicFromQuestion("hello", { fallbackLanguage: "es" }).topic, "hello");
});

test("an evidence report counts only lexically relevant sources and reports its gaps honestly", () => {
  const results = [
    result("Fotosíntesis - Wikipedia", "https://es.wikipedia.org/wiki/Fotosintesis", "wikipedia_result", "", "La fotosíntesis es un proceso fundamental para la vida."),
    result("Cómo funciona la fotosíntesis", "https://www.nationalgeographic.com/ciencia/fotosintesis", "web_result", "2026-12-20T00:00:00Z", "La fotosíntesis convierte luz en energía química."),
    result("Nuevo estudio sobre fotosíntesis artificial", "https://arxiv.org/abs/2612.12345", "web_result", "2026-12-23T00:00:00Z", "Investigación reciente de fotosíntesis artificial."),
    result("Fotosíntesis y cambio climático", "https://news.google.com/rss/articles/abc", "news_result", "2026-11-01T00:00:00Z", "Noticias sobre fotosíntesis."),
    result("Receta de café", "https://example.com/coffee", "web_result", "", "Café con leche."),
    result("Fotosíntesis duplicada", "https://www.nationalgeographic.com/ciencia/fotosintesis", "web_result", "2026-12-20T00:00:00Z", "Duplicado.")
  ];
  const report = api.buildEvidenceReport(REPORT_OPTIONS("fotosíntesis", results));
  assert.equal(report.language, "es");
  assert.equal(report.coverage.key, "partial");
  assert.equal(report.coverage.count, 4);
  assert.equal(report.coverage.domains, 4);
  assert.equal(report.coverage.rawCount, 6);
  assert.equal(report.coverage.discarded, 1);
  assert.equal(report.coverage.discardedDuplicate, 1);
  assert.deepEqual(report.kindCounts, { reference: 1, web: 1, research: 1, news: 1 });
  assert.equal(report.freshness.key, "very_recent");
  assert.equal(report.freshness.newestAgeDays, 2);
  assert.equal(report.novelty.key, "recent");
  assert.equal(report.sources[0].domain, "es.wikipedia.org");
  assert.equal(report.sources[0].kind, "reference");
  assert.equal(report.sources[0].ageDays, null);
  assert.match(report.gaps.join(" "), /Se descartó 1 resultado por baja relación/);
  assert.match(report.gaps.join(" "), /Solo 3 de 4 fuentes relevantes incluyen fecha/);
  assert.ok(report.suggestions.some((line) => /verifica las afirmaciones/.test(line)));
  const summary = api.summarizeEvidenceReport(report);
  assert.match(summary, /Brújula de evidencia para «fotosíntesis»: 4 fuentes relevantes de 4 dominios/);
  assert.match(summary, /Cobertura: parcial/);
  assert.match(summary, /medir la búsqueda no es medir la verdad/);
});

test("a new or thinly attested topic is marked as such with singular grammar", () => {
  const report = api.buildEvidenceReport(REPORT_OPTIONS("DeepSeek Harness", [
    result("DeepSeek Harness announcement", "https://example.org/harness", "web_result", "2026-12-24T00:00:00Z", "DeepSeek Harness is new.")
  ], "es"));
  assert.equal(report.coverage.key, "narrow");
  assert.equal(report.coverage.label, "Limitada");
  assert.equal(report.freshness.label, "Muy reciente");
  assert.equal(report.novelty.key, "very_new");
  assert.equal(report.novelty.label, "Solo fuentes recientes");
  assert.match(report.gaps.join(" "), /Solo se encontró 1 resultado relevante/);
  assert.match(report.gaps.join(" "), /Hay solo 1 dominio independiente representado/);
  assert.match(report.gaps.join(" "), /podría ser un tema muy nuevo o una noticia reciente/);
  assert.match(api.summarizeEvidenceReport(report), /1 fuente relevante de 1 dominio/);
});

test("a brand-new name with unrelated search results yields no evidence and no invented verdict", () => {
  const report = api.buildEvidenceReport(REPORT_OPTIONS("zafirotricolina", [
    result("Receta de café", "https://example.com/coffee", "web_result", "2025-01-01T00:00:00Z", "Café con leche.")
  ]));
  assert.equal(report.coverage.key, "none");
  assert.equal(report.coverage.count, 0);
  assert.equal(report.coverage.discarded, 1);
  assert.equal(report.novelty.key, "no_trace");
  assert.match(report.gaps.join(" "), /no demuestra que no exista/i);
  assert.match(report.gaps.join(" "), /no parecía relevante/);
  assert.match(api.summarizeEvidenceReport(report), /no implica que no exista/i);
  assert.equal(report.suggestions.length, 3);
  assert.match(report.suggestions.join(" "), /fuente primaria/);
  assert.equal(api.parseEvidenceCommand("zafirotricolina"), null);
});

test("empty results, undated results, invalid URLs and future dates are handled deterministically", () => {
  const empty = api.buildEvidenceReport(REPORT_OPTIONS("un tema sin fuentes", [], "en"));
  assert.equal(empty.coverage.key, "none");
  assert.equal(empty.freshness.key, "unknown");
  assert.equal(empty.novelty.key, "no_trace");
  assert.match(empty.gaps.join(" "), /does not prove it does not exist/i);
  const undated = api.buildEvidenceReport(REPORT_OPTIONS("historia local", [
    result("Historia local", "https://example.org/local", "web_result", "", "Historia local."),
    result("Historia local 2", "javascript:alert(1)", "web_result", "", "No válido."),
    result("Historia local 3", "https://example.net/history", "web_result", "", "Historia local.")
  ], "en"));
  assert.equal(undated.coverage.count, 2);
  assert.equal(undated.freshness.key, "unknown");
  assert.equal(undated.novelty.key, "unknown");
  assert.match(undated.gaps.join(" "), /No source includes a publication date/);
  assert.match(undated.gaps.join(" "), /Only 2 relevant results were found/);
  assert.match(undated.gaps.join(" "), /Only 2 independent domains are represented/);
  assert.ok(undated.sources.every((source) => source.url.startsWith("https://")));
});

test("broad multi-kind coverage and deterministic dates are computed from the retrieved sources", () => {
  const results = [
    result("Photosynthesis overview", "https://en.wikipedia.org/wiki/Photosynthesis", "wikipedia_result", "", "Photosynthesis in plants."),
    result("Photosynthesis study", "https://arxiv.org/abs/2612.11111", "web_result", "2026-12-20T00:00:00Z", "Photosynthesis research."),
    result("Photosynthesis report", "https://www.nature.com/articles/photosynthesis", "web_result", "2026-12-19T00:00:00Z", "Photosynthesis."),
    result("Photosynthesis news", "https://news.example.com/photosynthesis", "news_result", "2026-12-18T00:00:00Z", "Photosynthesis news."),
    result("Photosynthesis agency", "https://www.energy.gov/photosynthesis", "web_result", "2026-12-17T00:00:00Z", "Photosynthesis."),
    result("Photosynthesis video", "https://www.youtube.com/watch?v=photosynthesis", "video_result", "2026-12-16T00:00:00Z", "Photosynthesis."),
    result("Photosynthesis Q&A", "https://www.bbc.co.uk/photosynthesis", "web_result", "2026-12-15T00:00:00Z", "Photosynthesis.")
  ];
  const report = api.buildEvidenceReport(REPORT_OPTIONS("photosynthesis", results, "en"));
  assert.equal(report.coverage.key, "broad");
  assert.equal(report.coverage.label, "Broad");
  assert.equal(report.coverage.count, 7);
  assert.equal(report.coverage.domains, 7);
  assert.equal(report.freshness.label, "Very recent");
  assert.equal(report.novelty.key, "very_new");
  const later = api.buildEvidenceReport(REPORT_OPTIONS("photosynthesis", results, "en", NOW + 400 * 24 * 60 * 60 * 1000));
  assert.equal(later.freshness.key, "older");
  assert.equal(later.freshness.newestAgeDays, 405);
  assert.equal(later.novelty.key, "established");
  assert.match(later.gaps.join(" "), /The newest dated source is more than a year old/);
});

test("title relevance rejects passing mentions and Bing news redirects resolve to the publisher", () => {
  const bingNews = "https://www.bing.com/news/apiclick.aspx?ref=x&aid=1&url=https%3a%2f%2fexample.org%2fnews%2fphotosynthesis&c=1";
  const results = [
    result("The Angel in the Clock", "https://en.wikipedia.org/wiki/The_Angel_in_the_Clock", "wikipedia_result", "", "Una película mexicana titulada Fotosíntesis."),
    result("FotoSÍNTEsis - YouTube", "https://www.youtube.com/watch?v=abc", "video_result", "2025-07-15T07:00:00Z", "FotoSÍNTEsis YouTube"),
    result("Los árboles intensificaron la fotosíntesis", bingNews, "news_result", "2026-12-21T13:40:00Z", "La fotosíntesis de los árboles.")
  ];
  const report = api.buildEvidenceReport(REPORT_OPTIONS("fotosíntesis", results, "es"));
  assert.equal(report.coverage.rawCount, 3);
  assert.equal(report.coverage.count, 2);
  assert.equal(report.coverage.discarded, 1);
  assert.equal(report.coverage.discardedDuplicate, 0);
  assert.ok(!report.sources.some((source) => source.domain === "bing.com"));
  assert.ok(!report.sources.some((source) => source.domain === "en.wikipedia.org"));
  const publisher = report.sources.find((source) => source.domain === "example.org");
  assert.ok(publisher);
  assert.equal(publisher.url, "https://example.org/news/photosynthesis");
  assert.equal(publisher.kind, "news");
  assert.ok(report.sources.some((source) => source.domain === "youtube.com" && source.kind === "video"));
});

test("non-Latin and stopword-only topics require a real title match instead of accepting every result", () => {
  const cases = [
    ["量子力学", "量子力学 - 维基百科"],
    ["人工智能 最新进展", "人工智能最新进展综述"],
    ["人工知能", "人工知能 - Wikipedia"],
    ["인공지능", "인공지능 - 위키백과"],
    ["Путин", "Владимир Путин — Википедия"],
    ["كرة القدم", "كرة القدم - ويكيبيديا"],
    ["τεχνητή νοημοσύνη", "Τεχνητή νοημοσύνη - Βικιπαίδεια"],
    ["癌", "癌 - 维基百科"],
    ["AI", "AI regulation news"],
    ["new", "What’s new in the universe"]
  ];
  for (const [topic, relevantTitle] of cases) {
    const report = api.buildEvidenceReport(REPORT_OPTIONS(topic, [
      result(relevantTitle, "https://example.org/relevant", "web_result", "2026-12-20T00:00:00Z"),
      result("Unrelated article about sports results", "https://example.org/irrelevant", "web_result", "2026-12-20T00:00:00Z")
    ], "en"));
    assert.equal(report.coverage.count, 1, topic);
    assert.equal(report.coverage.rawCount, 2, topic);
    assert.equal(report.coverage.discarded, 1, topic);
    assert.equal(report.sources[0].title, relevantTitle, topic);
  }
  const ai = api.buildEvidenceReport(REPORT_OPTIONS("AI", [
    result("OpenAI company news", "https://example.org/openai", "web_result", "2026-12-20T00:00:00Z"),
    result("AI regulation news", "https://example.org/ai", "web_result", "2026-12-20T00:00:00Z")
  ], "en"));
  assert.equal(ai.coverage.count, 1);
  assert.equal(ai.sources[0].title, "AI regulation news");
});

test("the prompt knowledge is explicit about limits, privacy and non-existence", () => {
  const knowledge = api.buildEvidenceKnowledge();
  assert.match(knowledge, /EVIDENCE COMPASS/);
  assert.match(knowledge, /any topic|any-topic/i);
  assert.match(knowledge, /not truth scores/);
  assert.match(knowledge, /not proof of absence|never proof of nonexistence|does not imply the topic is false/i);
  assert.match(knowledge, /Private-looking queries/);
  assert.match(knowledge, /lexically relevant/);
  assert.match(knowledge, /Recent page dates do not prove a topic is new/);
  assert.match(knowledge, /brújula de evidencia/);
});

test("the model prompt receives the Evidence Compass capability when the module is loaded", () => {
  const source = html.slice(html.indexOf("function productGuideEntries("), html.indexOf("function buildApiMessages("));
  const context = {
    resolvedLanguage: () => "es",
    document: { getElementById: () => null },
    window: { JamdEvidenceCompass: api }
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  const promptContext = context.productGuideContext();
  assert.match(promptContext, /EVIDENCE COMPASS/);
  assert.match(promptContext, /not truth scores/);
  assert.match(promptContext, /any topic/i);
});

test("evidence compass is wired to the live horizon request, the chat renderer and the web build", () => {
  const build = readFileSync(new URL("../scripts/build-web.mjs", import.meta.url), "utf8");
  assert.ok(build.includes(`"evidence-compass.js"`));
  assert.ok(html.includes(`<script type="module" src="evidence-compass.js?v=${packageVersion}"></script>`));
  assert.ok(html.includes('mode: "horizon"'));
  assert.ok(html.includes('typeof resolveEvidenceLocalTurn === "function" ? resolveEvidenceLocalTurn(prompt) : null'));
  assert.ok(html.includes("if (localProductHelp?.evidenceRequest)"));
  assert.ok(html.includes("await completeEvidenceRequest(localProductHelp.evidenceRequest, assistantMessage, { speak: true })"));
  assert.ok(html.includes("createEvidenceCompassElement(message.evidenceCompass, message)"));
  assert.ok(html.includes("evidenceButtonForMessage(message)"));
  assert.ok(html.includes("await refreshEvidenceMessage(message)"));
  assert.ok(html.includes('id="evidenceCompassStyle"'));
  assert.ok(html.includes('id="agentActivityDialog"'));
});
