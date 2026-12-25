import {
  corsHeaders,
  enforceRateLimits,
  isServiceConfigured,
  jsonResponse
} from "../lib/server.js";
import { isPrivateKnowledgeQuery, knowledgeLookupPlan } from "../lib/current-knowledge.js";
import {
  buildLiveContext,
  isNewsIntent,
  normalizeSearchText,
  searchLive
} from "../lib/live-retrieval.js";

export const config = { runtime: "edge" };

const MAX_QUERY_LENGTH = 500;
const MAX_BODY_BYTES = 64_000;
const FETCH_TIMEOUT_MS = 6000;

export default async function handler(request) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  if (request.method !== "POST") {
    return jsonResponse(request, { error: { message: "Metodo no permitido." } }, 405);
  }
  if (!isServiceConfigured()) {
    return jsonResponse(request, { error: { message: "La busqueda automatica no esta configurada." } }, 503);
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return jsonResponse(request, { error: { message: "La solicitud es demasiado grande." } }, 413);
  }

  const deviceId = normalizeDeviceId(request.headers.get("x-jamddmaj-device"));
  if (!deviceId) {
    return jsonResponse(request, { error: { message: "No se pudo identificar este dispositivo." } }, 400);
  }

  let input;
  try {
    await enforceRateLimits(request, deviceId, "live");
  } catch (error) {
    if (Number(error?.status) === 429) {
      return jsonResponse(request, { error: { message: String(error.message || "Demasiadas solicitudes.") } }, 429);
    }
    console.error("live-rate-limit-failed", JSON.stringify({ status: Number(error?.status) || 0 }));
    return jsonResponse(request, { error: { message: "El control de uso no esta disponible temporalmente." } }, 503);
  }
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
      return jsonResponse(request, { error: { message: "La solicitud es demasiado grande." } }, 413);
    }
    input = JSON.parse(raw);
  } catch {
    return jsonResponse(request, { error: { message: "La solicitud no contiene datos validos." } }, 400);
  }

  const query = String(input?.query || "").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY_LENGTH);
  if (!query) return jsonResponse(request, { ok: true, source: "free-live-search", query, context: "", results: [] });

  const plan = knowledgeLookupPlan(query);
  const horizonMode = input?.mode === "horizon";
  if (plan.kind === "private-query" || (horizonMode && isPrivateKnowledgeQuery(query))) {
    return jsonResponse(request, {
      ok: true,
      source: "free-live-search",
      query,
      context: "",
      results: [],
      ...(horizonMode ? { blocked: "private" } : {})
    });
  }
  if (!horizonMode && ["capabilities", "clarify-country"].includes(plan.kind)) {
    return jsonResponse(request, { ok: true, source: "free-live-search", query, context: "", results: [] });
  }

  const youtubeIntent = !horizonMode && hasYouTubeIntent(query);
  const needsWebLookup = horizonMode || plan.needsLookup || youtubeIntent || shouldUseFallbackLookup(query);
  if (!needsWebLookup) {
    return jsonResponse(request, { ok: true, source: "free-live-search", query, context: "", results: [] });
  }

  try {
    const depth = input?.depth === "deep" ? "deep" : "standard";
    const lookupQuery = horizonMode ? query : (plan.needsLookup && plan.query ? plan.query : query);
    let results = [];
    let webInfo = null;

    if (youtubeIntent) {
      const youtube = await findLatestYouTubeVideo(query).catch(() => null);
      if (youtube) {
        results = [youtube];
      } else {
        webInfo = await searchLive(lookupQuery, { depth });
        results = [...webInfo.results];
        const youtubeFromWeb = await findLatestFromWebChannel(webInfo.results);
        if (youtubeFromWeb) results.unshift(youtubeFromWeb);
      }
    } else {
      webInfo = await searchLive(lookupQuery, { depth });
      results = webInfo.results;
    }

    if (webInfo?.diagnostics) {
      for (const [name, diagnostic] of Object.entries(webInfo.diagnostics)) {
        if (diagnostic?.ok === false) {
          console.error("live-source-failure", JSON.stringify({ source: name, status: diagnostic.status || 0 }));
        }
      }
    }

    const retrievedAt = webInfo?.retrievedAt || new Date().toISOString();
    const context = buildLiveContext(query, results, Date.parse(retrievedAt) || Date.now());
    return jsonResponse(request, {
      ok: true,
      source: "free-live-search",
      query,
      context,
      results,
      retrievedAt,
      diagnostics: webInfo?.diagnostics || {}
    });
  } catch (error) {
    console.error("live-lookup-failed", JSON.stringify({ status: Number(error?.status) || 502 }));
    return jsonResponse(request, { error: { message: "No se pudo completar la busqueda automatica." } }, 502);
  }
}

function normalizeDeviceId(value) {
  const clean = String(value || "").trim();
  return /^[a-zA-Z0-9_-]{16,120}$/.test(clean) ? clean : "";
}

function shouldUseFallbackLookup(query) {
  if (isNewsIntent(query)) return true;
  const text = normalizeSearchText(query);
  return /\b(ultimo|ultima|latest|reciente|recent|hoy|today|ayer|yesterday|manana|tomorrow|noticia|news|actual|current|ahora|now|precio|price|busca|buscar|search|investiga|investigar|research|fuente|fuentes|source|sources|recomienda|recommend)\b/.test(text);
}

function hasYouTubeIntent(query) {
  const text = normalizeSearchText(query);
  return /\b(youtube|youtu\.be|ultimo video|last video|latest video|video mas reciente|newest video|canal|channel)\b/.test(text);
}

async function findLatestYouTubeVideo(query) {
  const channelQuery = extractYouTubeChannelQuery(query);
  if (!channelQuery) return null;
  const channelId = await resolveYouTubeChannelId(channelQuery);
  if (!channelId) return null;
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  const xml = await fetchText(feedUrl);
  const entry = xml.match(/<entry>([\s\S]*?)<\/entry>/i)?.[1] || "";
  if (!entry) return null;
  const title = decodeHtml(getXmlText(entry, "title"));
  const author = decodeHtml(getXmlText(entry, "name"));
  const published = getXmlText(entry, "published") || getXmlText(entry, "updated");
  const videoId = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/i)?.[1] || "";
  const link = entry.match(/<link[^>]+href="([^"]+)"/i)?.[1] || "";
  const url = videoId ? `https://www.youtube.com/watch?v=${videoId}` : link;
  if (!title || !url) return null;
  return {
    type: "youtube_latest",
    title,
    url,
    channel: author || channelQuery,
    published,
    source: "YouTube RSS"
  };
}

async function findLatestFromWebChannel(results) {
  for (const result of results || []) {
    try {
      const url = new URL(result.url);
      if (!/youtube\.com$/i.test(url.hostname.replace(/^www\./, ""))) continue;
      if (!url.pathname.startsWith("/@") && !url.pathname.startsWith("/channel/") && !url.pathname.startsWith("/c/") && !url.pathname.startsWith("/user/")) continue;
      const html = await fetchText(url.href);
      const channelId = parseChannelId(html);
      if (!channelId) continue;
      const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
      const xml = await fetchText(feedUrl);
      const entry = xml.match(/<entry>([\s\S]*?)<\/entry>/i)?.[1] || "";
      if (!entry) continue;
      const title = decodeHtml(getXmlText(entry, "title"));
      const author = decodeHtml(getXmlText(entry, "name"));
      const published = getXmlText(entry, "published") || getXmlText(entry, "updated");
      const videoId = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/i)?.[1] || "";
      if (!title || !videoId) continue;
      return {
        type: "youtube_latest",
        title,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        channel: author || result.title,
        published,
        source: "YouTube RSS via web result"
      };
    } catch {}
  }
  return null;
}

function extractYouTubeChannelQuery(query) {
  const text = String(query || " ");
  const urlHandle = text.match(/youtube\.com\/@([a-zA-Z0-9._-]+)/i)?.[1];
  if (urlHandle) return `@${urlHandle}`;
  const handle = text.match(/@([a-zA-Z0-9._-]{2,})/)?.[1];
  if (handle) return `@${handle}`;
  const patterns = [
    /(?:ultimo|ultima|last|latest|reciente|recent|newest)?\s*(?:video|short)?\s*(?:de|from|of)\s+([^?.!,\n]+)/i,
    /(?:canal|channel)\s+(?:de|from)?\s*([^?.!,\n]+)/i,
    /youtube\s+(?:de|from)?\s*([^?.!,\n]+)/i
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern)?.[1];
    if (match) return cleanChannelQuery(match);
  }
  return cleanChannelQuery(text);
}

function cleanChannelQuery(value) {
  const cleaned = String(value || "")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\b(mandame|manda|enviame|enviar|quiero|dame|send|give|show|can|you|me|the|a|an|el|la|los|las|ultimo|ultima|last|latest|newest|recent|video|videos|youtube|en|in|on|de|from|of|porfa|please|pero)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned;
}

async function resolveYouTubeChannelId(channelQuery) {
  const clean = cleanChannelQuery(channelQuery);
  const handle = clean.startsWith("@")
    ? clean
    : `@${clean.replace(/[^a-zA-Z0-9._-]+/g, "")}`;
  const directCandidates = [
    `https://www.youtube.com/${handle}`,
    `https://www.youtube.com/c/${encodeURIComponent(clean)}`,
    `https://www.youtube.com/user/${encodeURIComponent(clean)}`
  ];
  for (const url of directCandidates) {
    try {
      const html = await fetchText(url);
      const id = parseChannelId(html);
      if (id) return id;
    } catch {}
  }
  try {
    const searchHtml = await fetchText(`https://www.youtube.com/results?search_query=${encodeURIComponent(`${clean} channel`)}`);
    return parseChannelId(searchHtml);
  } catch {
    return "";
  }
}

function parseChannelId(html) {
  const text = String(html || "");
  return (
    text.match(/<link[^>]+href="[^"]*feeds\/videos\.xml\?channel_id=(UC[a-zA-Z0-9_-]{20,})"/i)?.[1]
    || text.match(/<link[^>]+rel="canonical"[^>]+href="https:\/\/www\.youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,})"/i)?.[1]
    || text.match(/"externalId":"(UC[a-zA-Z0-9_-]{20,})"/)?.[1]
    || text.match(/"browseId":"(UC[a-zA-Z0-9_-]{20,})"/)?.[1]
    || text.match(/"channelId":"(UC[a-zA-Z0-9_-]{20,})"/)?.[1]
    || text.match(/\/channel\/(UC[a-zA-Z0-9_-]{20,})/)?.[1]
    || text.match(/channel_id=(UC[a-zA-Z0-9_-]{20,})/)?.[1]
    || ""
  );
}

async function fetchText(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 JamdDmajAI/1.82",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.8,es;q=0.7"
      }
    });
    if (!response.ok) throw new Error(`Fetch failed ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

function getXmlText(xml, tagName) {
  return String(xml || "").match(new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "i"))?.[1]?.trim() || "";
}

function decodeHtml(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}
