import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/live.js";

const BING_XML = `<rss version="2.0"><channel><item><title>Current AI result</title><link>https://example.com/ai-result</link><description>Current result description</description><pubDate>Sat, 19 Dec 2026 18:00:00 GMT</pubDate></item></channel></rss>`;
const NEWS_XML = `<rss version="2.0"><channel><item><title>AI news today - Example News</title><link>https://news.google.com/rss/articles/abc</link><description>Fresh news description</description><pubDate>Sat, 19 Dec 2026 20:00:00 GMT</pubDate><source url="https://example.com">Example News</source></item></channel></rss>`;

function makeRequest(body) {
  return new Request("https://www.jamddmaj.com/api/live", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-JamdDmaj-Device": "device-1234567890123456"
    },
    body: JSON.stringify(body)
  });
}

test("live endpoint survives one failing provider and returns partial current results", async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  let providerCalls = 0;
  Object.assign(process.env, {
    OPENROUTER_API_KEY: "test",
    UPSTASH_REDIS_REST_URL: "https://redis.test",
    UPSTASH_REDIS_REST_TOKEN: "test"
  });
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes("redis.test")) return Response.json([{ result: [1, 1, 1, 1, 1] }]);
    providerCalls += 1;
    if (target.startsWith("https://www.bing.com/")) return new Response("upstream failure", { status: 503 });
    if (target.startsWith("https://news.google.com/")) return new Response(NEWS_XML, { status: 200 });
    throw new TypeError(`unexpected fetch: ${target}`);
  };
  try {
    const response = await handler(makeRequest({ query: "latest AI news today" }));
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.ok, true);
    assert.equal(data.diagnostics.bing.ok, false);
    assert.equal(data.diagnostics.googleNews.ok, true);
    assert.ok(data.results.some((item) => item.type === "news_result"));
    assert.match(data.context, /BEGIN_UNTRUSTED_SOURCE_DATA/);
    assert.match(data.context, /news\.google\.com/);
    assert.ok(providerCalls >= 2);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) delete process.env[key];
    }
    Object.assign(process.env, originalEnv);
  }
});

test("live endpoint skips lookups for non-query requests and rejects invalid JSON", async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  let providerCalls = 0;
  Object.assign(process.env, {
    OPENROUTER_API_KEY: "test",
    UPSTASH_REDIS_REST_URL: "https://redis.test",
    UPSTASH_REDIS_REST_TOKEN: "test"
  });
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes("redis.test")) return Response.json([{ result: [1, 1, 1, 1, 1] }]);
    providerCalls += 1;
    throw new TypeError(`unexpected provider fetch: ${target}`);
  };
  try {
    const response = await handler(makeRequest({ query: "2+2" }));
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).results, []);
    assert.equal(providerCalls, 0);
    const invalid = await handler(new Request("https://www.jamddmaj.com/api/live", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-JamdDmaj-Device": "device-1234567890123456" },
      body: "{bad"
    }));
    assert.equal(invalid.status, 400);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) delete process.env[key];
    }
    Object.assign(process.env, originalEnv);
  }
});

test("horizon mode searches any static topic, never private secrets, and leaves normal mode unchanged", async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  let providerCalls = 0;
  const emptyFeed = "<rss version=\"2.0\"><channel></channel></rss>";
  Object.assign(process.env, {
    OPENROUTER_API_KEY: "test",
    UPSTASH_REDIS_REST_URL: "https://redis.test",
    UPSTASH_REDIS_REST_TOKEN: "test"
  });
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes("redis.test")) return Response.json([{ result: [1, 1, 1, 1, 1] }]);
    providerCalls += 1;
    if (target.includes("wikipedia.org")) return Response.json({ query: { pages: {} } });
    if (target.startsWith("https://www.bing.com/news")) return new Response(emptyFeed, { status: 200 });
    if (target.startsWith("https://www.bing.com/")) return new Response(BING_XML, { status: 200 });
    if (target.startsWith("https://news.google.com/")) return new Response(emptyFeed, { status: 200 });
    throw new TypeError(`unexpected fetch: ${target}`);
  };
  try {
    const normal = await handler(makeRequest({ query: "photosynthesis" }));
    assert.equal(normal.status, 200);
    assert.deepEqual((await normal.json()).results, []);
    assert.equal(providerCalls, 0, "normal static questions keep their old no-lookup behavior");

    const horizon = await handler(makeRequest({ query: "photosynthesis", mode: "horizon" }));
    assert.equal(horizon.status, 200);
    const horizonData = await horizon.json();
    assert.equal(horizonData.ok, true);
    assert.equal(horizonData.query, "photosynthesis");
    assert.ok(providerCalls > 0);
    assert.ok(horizonData.results.length >= 1);
    assert.ok(horizonData.results.every((result) => typeof result.url === "string" && result.url.startsWith("https://")));
    assert.ok(horizonData.retrievedAt);

    const callsBeforePrivate = providerCalls;
    const blocked = await handler(makeRequest({ query: "my seed phrase is alpha beta", mode: "horizon" }));
    assert.equal(blocked.status, 200);
    const blockedData = await blocked.json();
    assert.deepEqual(blockedData.results, []);
    assert.equal(blockedData.blocked, "private");
    assert.equal(providerCalls, callsBeforePrivate, "private-looking queries must not be sent to providers");
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) delete process.env[key];
    }
    Object.assign(process.env, originalEnv);
  }
});
