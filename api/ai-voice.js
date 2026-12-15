import { EdgeTTS } from "node-edge-tts";
import {
  corsHeaders,
  enforceVoiceRateLimits,
  jsonResponse
} from "../lib/server.js";
import {
  MAX_NEURAL_TEXT,
  NEURAL_SPEECH_FORMAT,
  resolveNeuralVoice,
  resolveSpeechStyle,
  sanitizeNeuralText
} from "../lib/neural-voice.js";

export const config = { runtime: "nodejs", maxDuration: 30 };

const MAX_BODY_BYTES = 12_000;
const MAX_INPUT_CHARS = 4_000;

export default async function handler(request) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  if (request.method !== "POST") {
    return jsonResponse(request, { error: { message: "Method not allowed." } }, 405);
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return jsonResponse(request, { error: { message: "The voice request is too large." } }, 413);
  }

  const deviceId = normalizeDeviceId(request.headers.get("x-jamddmaj-device"));
  if (!deviceId) {
    return jsonResponse(request, { error: { message: "The device could not be identified." } }, 400);
  }

  let input;
  try {
    input = await request.json();
  } catch {
    return jsonResponse(request, { error: { message: "Invalid JSON request." } }, 400);
  }
  if (String(input?.text || "").length > MAX_INPUT_CHARS) {
    return jsonResponse(request, { error: { message: "The voice text is too long." } }, 413);
  }
  const text = sanitizeNeuralText(input?.text);
  if (!text) {
    return jsonResponse(request, { error: { message: "The voice text is empty." } }, 400);
  }

  try {
    await enforceVoiceRateLimits(request, deviceId);
  } catch (error) {
    if (Number(error?.status) === 429) {
      return jsonResponse(request, { error: { code: "voice-rate-limit", message: String(error.message || "Voice limit reached.") } }, 429);
    }
    console.error("neural-voice-rate-limit-failed", String(error?.message || error).slice(0, 180));
    return jsonResponse(request, { error: { code: "voice-rate-unavailable" } }, 503);
  }

  const voice = resolveNeuralVoice(input?.locale);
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
    return new Response(Buffer.concat(chunks), {
      status: 200,
      headers: {
        ...corsHeaders(request),
        "Content-Type": "audio/mpeg",
        "Content-Length": String(chunks.reduce((total, chunk) => total + chunk.length, 0)),
        "Cache-Control": "no-store",
        "X-Jamd-Voice": voice.voice
      }
    });
  } catch (error) {
    console.error("neural-voice-generation-failed", String(error?.message || error).slice(0, 180));
    return jsonResponse(request, { error: { code: "voice-unavailable" } }, 503);
  }
}

function normalizeDeviceId(value) {
  const clean = String(value || "").trim();
  return /^[a-zA-Z0-9_-]{16,100}$/.test(clean) ? clean : "";
}
