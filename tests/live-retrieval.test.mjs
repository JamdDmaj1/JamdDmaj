import test from "node:test";
import assert from "node:assert/strict";
import {
  buildLiveContext,
  detectTextLanguage,
  extractPublicUrls,
  extractWeatherLocation,
  isEncyclopediaIntent,
  isNewsIntent,
  isPrivateNetworkHost,
  isWeatherIntent,
  parseBingRss,
  parseBingNewsRss,
  parseGoogleNewsRss,
  parseReaderPage,
  parseWikipediaResults,
  searchLive,
  simplifySearchQuery
} from "../lib/live-retrieval.js";

const BING_XML = `<?xml version="1.0" encoding="utf-8"?><rss version="2.0"><channel>
<item><title>OpenAI update - Example</title><link>http://example.com/openai</link><description>&lt;p&gt;A fresh announcement.&lt;/p&gt;</description><pubDate>Sat, 19 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>Second result</title><link>https://example.org/second</link><description>Second description</description></item>
</channel></rss>`;

const NEWS_XML = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
<item><title>AI news today - Example News</title><link>https://news.google.com/rss/articles/abc</link><description>&lt;a href="https://news.google.com/rss/articles/abc"&gt;AI news today&lt;/a&gt;</description><pubDate>Sat, 19 Dec 2026 12:00:00 GMT</pubDate><source url="https://example.com">Example News</source></item>
</channel></rss>`;

const WIKI_JSON = {
  query: {
    pages: {
      "2": { index: 2, title: "OpenAI", fullurl: "https://en.wikipedia.org/wiki/OpenAI", extract: "OpenAI is an AI research organization." },
      "1": { index: 1, title: "Artificial intelligence", fullurl: "https://en.wikipedia.org/wiki/Artificial_intelligence", extract: "Artificial intelligence is a field." }
    }
  }
};

test("live retrieval detects languages, editions and news/en encyclopedia intent", () => {
  assert.equal(detectTextLanguage("¿Quién es el presidente de Colombia hoy?"), "es");
  assert.equal(detectTextLanguage("Who is the president of Colombia?"), "en");
  assert.equal(detectTextLanguage("Qui est le président de la France ?"), "fr");
  assert.equal(detectTextLanguage("最新のAIニュース"), "ja");
  assert.equal(isNewsIntent("latest AI news today"), true);
  assert.equal(isNewsIntent("últimas noticias de cripto"), true);
  assert.equal(isNewsIntent("clima en Madrid hoy"), false);
  assert.equal(isWeatherIntent("clima en Madrid hoy"), true);
  assert.equal(isWeatherIntent("cuanto tiempo tarda en cargar"), false);
  assert.equal(extractWeatherLocation("clima en Madrid hoy"), "Madrid");
  assert.equal(extractWeatherLocation("what is the weather like in New York today?"), "New York");
  assert.equal(isEncyclopediaIntent("who is the president of Colombia"), true);
  assert.equal(isEncyclopediaIntent("latest AI news"), false);
});

test("search queries drop question filler and planner dates without losing meaning", () => {
  assert.equal(simplifySearchQuery("quien es el presidente de Colombia actual 2026-12-20"), "presidente de Colombia");
  assert.equal(simplifySearchQuery("who is the president of the United States"), "president of the United States");
  assert.equal(simplifySearchQuery("latest AI news today"), "latest AI news");
  assert.equal(simplifySearchQuery("clima en Madrid hoy"), "clima en Madrid");
  assert.equal(simplifySearchQuery("cuanto es 2 mas 2"), "cuanto es 2 mas 2");
  assert.equal(simplifySearchQuery("   "), "");
});

test("RSS and Wikipedia parsers normalize safe links and dates", () => {
  const bing = parseBingRss(BING_XML);
  assert.equal(bing.length, 2);
  assert.equal(bing[0].url, "https://example.com/openai");
  assert.equal(bing[0].snippet, "A fresh announcement.");
  assert.equal(bing[0].type, "web_result");
  assert.match(bing[0].published, /^2026-12-19T10:00:00/);
  const news = parseGoogleNewsRss(NEWS_XML);
  assert.equal(news.length, 1);
  assert.equal(news[0].source, "Example News");
  assert.equal(news[0].type, "news_result");
  assert.match(news[0].url, /^https:\/\/news\.google\.com\//);
  const bingNews = parseBingNewsRss(BING_XML);
  assert.equal(bingNews.length, 2);
  assert.equal(bingNews[0].type, "news_result");
  assert.equal(bingNews[0].source, "Bing News RSS");
  const wiki = parseWikipediaResults(WIKI_JSON);
  assert.equal(wiki.length, 2);
  assert.equal(wiki[0].title, "Artificial intelligence");
  assert.match(wiki[0].source, /Wikipedia/);
});

test("searchLive sends the simplified query to news and web providers", async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    if (String(url).startsWith("https://en.wikipedia.org/")) return Response.json(WIKI_JSON);
    return new Response(`<rss><channel><item><title>Result</title><link>https://example.com/result</link><description>Result</description></item></channel></rss>`, { status: 200 });
  };
  await searchLive("quien es el presidente de Colombia actual 2026-12-20", { fetchImpl });
  const decoded = urls.map((url) => decodeURIComponent(url));
  const newsUrl = decoded.find((url) => url.includes("news.google.com"));
  const bingNewsUrl = decoded.find((url) => url.includes("bing.com/news/search"));
  const bingWebUrl = decoded.find((url) => url.includes("bing.com/search"));
  const wikiUrl = decoded.find((url) => url.includes("wikipedia.org"));
  assert.ok(newsUrl && bingNewsUrl && bingWebUrl && wikiUrl);
  for (const url of [newsUrl, bingNewsUrl, bingWebUrl, wikiUrl]) {
    assert.match(url, /presidente de Colombia/);
    assert.doesNotMatch(url, /2026-12-20|quien es|actual/i);
  }
});

test("live retrieval only reads public HTTP URLs and extracts bounded page text", () => {
  assert.deepEqual(extractPublicUrls("lee https://example.com/a y https://example.org/b."), [
    "https://example.com/a",
    "https://example.org/b"
  ]);
  assert.deepEqual(extractPublicUrls("http://127.0.0.1/admin"), []);
  assert.deepEqual(extractPublicUrls("http://169.254.169.254/latest/meta-data"), []);
  assert.deepEqual(extractPublicUrls("https://user:pass@example.com/"), []);
  assert.equal(isPrivateNetworkHost("localhost"), true);
  assert.equal(isPrivateNetworkHost("192.168.1.2"), true);
  assert.equal(isPrivateNetworkHost("example.com"), false);
  const page = parseReaderPage("Title: Example article\nURL Source: https://example.com/a\nPublished Time: Sat, 19 Dec 2026 10:00:00 GMT\n\nMarkdown Content:\n# Heading\n\nA useful paragraph with [a link](https://example.com/source).", "https://example.com/a");
  assert.equal(page.title, "Example article");
  assert.match(page.content, /useful paragraph/);
  assert.doesNotMatch(page.content, /<h1>/);
});

test("multi-source live search runs in parallel and survives a provider failure", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith("https://www.bing.com/")) {
      return new Response(BING_XML, { status: 200 });
    }
    if (String(url).startsWith("https://news.google.com/")) {
      return new Response(NEWS_XML, { status: 200 });
    }
    if (String(url).startsWith("https://en.wikipedia.org/")) {
      return Response.json(WIKI_JSON);
    }
    if (String(url).startsWith("https://r.jina.ai/")) {
      return new Response("Title: Fetched page\n\nMarkdown Content:\nA detailed current page.", { status: 200 });
    }
    return new Response("not found", { status: 404 });
  };
  const live = await searchLive("latest AI news today", { fetchImpl });
  assert.equal(live.results[0].type, "news_result");
  assert.ok(live.results.some((item) => ["Bing RSS", "Bing News RSS"].includes(item.source)));
  assert.equal(live.diagnostics.bing.ok, true);
  assert.equal(live.diagnostics.wikipedia, undefined);
  assert.equal(calls.some((url) => url.includes("news.google.com")), true);

  const degradedFetch = async (url) => {
    if (String(url).startsWith("https://www.bing.com/")) throw new TypeError("bing blocked");
    if (String(url).startsWith("https://news.google.com/")) return new Response(NEWS_XML, { status: 200 });
    if (String(url).startsWith("https://r.jina.ai/")) return new Response("Title: Fetched page\n\nMarkdown Content:\nA detailed current page.", { status: 200 });
    return new Response("not found", { status: 404 });
  };
  const degraded = await searchLive("latest AI news today", { fetchImpl: degradedFetch });
  assert.equal(degraded.diagnostics.bing.ok, false);
  assert.ok(degraded.results.length > 0);
});

test("live page reading accepts shared URLs and deep mode enriches top results", async () => {
  const pageText = "A detailed article body with current facts, dates, figures and context that is long enough to represent a real article body read from the web.";
  const fetchImpl = async (url) => {
    if (String(url).startsWith("https://r.jina.ai/")) {
      return new Response(`Title: Read page\n\nMarkdown Content:\n${pageText}`, { status: 200 });
    }
    if (String(url).startsWith("https://www.bing.com/")) {
      return new Response("<rss><channel><item><title>Result A</title><link>https://example.com/a</link><description>Summary A</description></item><item><title>Result B</title><link>https://example.org/b</link><description>Summary B</description></item></channel></rss>", { status: 200 });
    }
    if (String(url).startsWith("https://en.wikipedia.org/")) return Response.json(WIKI_JSON);
    return new Response("not found", { status: 404 });
  };
  const shared = await searchLive("lee https://example.com/report", { fetchImpl });
  assert.equal(shared.results[0].type, "page");
  assert.match(shared.results[0].url, /example\.com\/report/);
  const deep = await searchLive("what is the latest AI update", { fetchImpl, depth: "deep" });
  assert.equal(deep.depth, "deep");
  assert.ok(deep.results.some((item) => item.type === "page" && item.source === "Jina Reader"));
});

test("weather uses structured current conditions instead of stale news", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith("https://geocoding-api.open-meteo.com/")) {
      return Response.json({ results: [{ name: "Madrid", country: "Spain", latitude: 40.4168, longitude: -3.7038, timezone: "Europe/Madrid" }] });
    }
    if (String(url).startsWith("https://api.open-meteo.com/")) {
      return Response.json({
        timezone: "Europe/Madrid",
        current: { time: "2026-12-20T01:30", temperature_2m: 5.1, apparent_temperature: 1.6, is_day: 0, precipitation: 0, weather_code: 3, wind_speed_10m: 13.6, relative_humidity_2m: 89 },
        daily: { time: ["2026-12-20", "2026-12-21"], temperature_2m_max: [11.7, 6.9], temperature_2m_min: [5, 5], precipitation_probability_max: [0, 14], weather_code: [3, 61] }
      });
    }
    if (String(url).startsWith("https://www.bing.com/")) {
      return new Response("<rss><channel></channel></rss>", { status: 200 });
    }
    return new Response("not found", { status: 404 });
  };
  const live = await searchLive("clima en Madrid hoy", { fetchImpl });
  assert.equal(live.results[0].type, "weather");
  assert.match(live.results[0].snippet, /Madrid/);
  assert.match(live.results[0].snippet, /5\.1°C/);
  assert.equal(live.diagnostics.googleNews, undefined);
  assert.equal(calls.some((url) => url.includes("news.google.com")), false);
});

test("live context is visibly bounded and marked as untrusted data", () => {
  const context = buildLiveContext("latest news", [{ type: "wikipedia_result", title: "Topic", url: "https://en.wikipedia.org/wiki/Topic", snippet: "Some context", source: "Wikipedia" }], Date.parse("2026-12-20T00:00:00Z"));
  assert.match(context, /BEGIN_UNTRUSTED_SOURCE_DATA/);
  assert.match(context, /END_UNTRUSTED_SOURCE_DATA/);
  assert.match(context, /https:\/\/en\.wikipedia\.org\/wiki\/Topic/);
  assert.match(context, /2026-12-20T00:00:00\.000Z/);
  assert.ok(context.length < 12000);
});
