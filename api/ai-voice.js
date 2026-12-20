import { EdgeTTS } from "node-edge-tts";
import {
  corsHeaders,
  enforceVoiceRateLimits
} from "../lib/server.js";
import {
  MAX_NEURAL_TEXT,
  NEURAL_SPEECH_FORMAT,
  normalizeSpokenBrand,
  resolveNeuralVoice,
  resolveSpeechStyle,
  sanitizeNeuralText
} from "../lib/neural-voice.js";

export const config = { maxDuration: 30, api: { bodyParser: false } };

const MAX_BODY_BYTES = 12_000;
const MAX_INPUT_CHARS = 4_000;

export default async function handler(req, res) {
  const webRequest = toWebRequest(req);
  const headers = corsHeaders(webRequest);
  if ((req.method || "GET") === "OPTIONS") {
    applyHeaders(res, headers);
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== "POST") {
    return sendJson(res, headers, 405, { error: { message: "Method not allowed." } });
  }

  const contentLength = Number(req.headers["content-length"] || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return sendJson(res, headers, 413, { error: { message: "The voice request is too large." } });
  }

  const deviceId = normalizeDeviceId(req.headers["x-jamddmaj-device"]);
  if (!deviceId) {
    return sendJson(res, headers, 400, { error: { message: "The device could not be identified." } });
  }

  let input;
  try {
    const raw = await readBody(req);
    if (raw.length > MAX_BODY_BYTES) {
      return sendJson(res, headers, 413, { error: { message: "The voice request is too large." } });
    }
    input = JSON.parse(raw.toString("utf8"));
  } catch {
    return sendJson(res, headers, 400, { error: { message: "Invalid JSON request." } });
  }
  if (String(input?.text || "").length > MAX_INPUT_CHARS) {
    return sendJson(res, headers, 413, { error: { message: "The voice text is too long." } });
  }
  const text = normalizeSpokenBrand(sanitizeNeuralText(input?.text));
  if (!text) {
    return sendJson(res, headers, 400, { error: { message: "The voice text is empty." } });
  }

  try {
    await enforceVoiceRateLimits(webRequest, deviceId);
  } catch (error) {
    if (Number(error?.status) === 429) {
      return sendJson(res, headers, 429, {
        error: { code: "voice-rate-limit", message: String(error.message || "Voice limit reached.") }
      });
    }
    console.error("neural-voice-rate-limit-failed", String(error?.message || error).slice(0, 180));
    return sendJson(res, headers, 503, { error: { code: "voice-rate-unavailable" } });
  }

  const voice = resolveNeuralVoice(input?.locale, input?.voice, text);
  const style = resolveSpeechStyle(input?.style);
  const tts = new EdgeTTS({
    voice: voice.voice,
    lang: voice.lang,
    outputFormat: NEURAL_SPEECH_FORMAT,
    rate: style.rate,
    pitch: style.pitch,
    volume: "+0%",
    timeout: 20000
  });

  try {
    const chunks = [];
    for await (const chunk of tts.streamAudio(text)) {
      if (Buffer.isBuffer(chunk) && chunk.length) chunks.push(chunk);
    }
    if (!chunks.length) throw new Error("The neural voice returned no audio.");
    const audio = Buffer.concat(chunks);
    applyHeaders(res, {
      ...headers,
      "Content-Type": "audio/mpeg",
      "Content-Length": String(audio.length),
      "Cache-Control": "no-store",
      "X-Jamd-Voice": voice.voice
    });
    res.statusCode = 200;
    return res.end(audio);
  } catch (error) {
    console.error("neural-voice-generation-failed", String(error?.message || error).slice(0, 180));
    return sendJson(res, headers, 503, { error: { code: "voice-unavailable" } });
  }
}

function toWebRequest(req) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers || {})) {
    if (value === undefined) continue;
    headers.set(key, Array.isArray(value) ? value.join(", ") : String(value));
  }
  return new Request("https://www.jamddmaj.com/api/ai-voice", {
    method: req.method || "GET",
    headers
  });
}

function applyHeaders(res, headers) {
  for (const [key, value] of Object.entries(headers || {})) res.setHeader(key, value);
}

function sendJson(res, headers, status, body) {
  applyHeaders(res, headers);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("body-too-large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function normalizeDeviceId(value) {
  const clean = String(value || "").trim();
  return /^[a-zA-Z0-9_-]{16,100}$/.test(clean) ? clean : "";
}
