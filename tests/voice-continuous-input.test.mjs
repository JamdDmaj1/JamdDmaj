import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const engine = readFileSync(
  new URL("android/app/src/main/java/com/jamddmaj/ai/ContinuousVoiceInput.java", root),
  "utf8"
);
const plugin = readFileSync(
  new URL("android/app/src/main/java/com/jamddmaj/ai/VoiceBackgroundPlugin.java", root),
  "utf8"
);
const html = readFileSync(new URL("index.html", root), "utf8");

test("continuous Android voice input streams PCM into an on-device segmented recognizer", () => {
  assert.match(engine, /class ContinuousVoiceInput/);
  assert.match(engine, /AudioRecord/);
  assert.match(engine, /MediaRecorder\.AudioSource\.VOICE_COMMUNICATION/);
  assert.match(engine, /AcousticEchoCanceler/);
  assert.match(engine, /SpeechRecognizer\.createOnDeviceSpeechRecognizer/);
  assert.match(engine, /EXTRA_AUDIO_SOURCE\b/);
  assert.match(engine, /EXTRA_AUDIO_SOURCE_SAMPLING_RATE/);
  assert.match(engine, /EXTRA_SEGMENTED_SESSION/);
  assert.match(engine, /EXTRA_ENABLE_FORMATTING/);
  assert.match(engine, /onSegmentResults/);
  assert.match(engine, /onEndOfSegmentedSession/);
  assert.match(engine, /onPartialResults/);
  assert.match(engine, /FINALIZE_QUIET_MS/);
  assert.match(engine, /scheduleFinalize/);
});

test("continuous input reconnects silently and preserves the classic fallback", () => {
  assert.match(engine, /handleSessionFailure/);
  assert.match(engine, /ERROR_NO_MATCH/);
  assert.match(engine, /ERROR_SPEECH_TIMEOUT/);
  assert.match(engine, /cancelFinalize/);
  assert.match(engine, /onTranscript\(/);
  assert.match(engine, /ParcelFileDescriptor\.createPipe/);
  assert.match(plugin, /continuousVoiceInputAvailable\(PluginCall call\)/);
  assert.match(plugin, /startContinuousVoiceInput\(PluginCall call\)/);
  assert.match(plugin, /stopContinuousVoiceInput\(PluginCall call\)/);
  assert.match(plugin, /pendingContinuousVoiceCall/);
  assert.match(plugin, /new JSArray\(Collections\.singletonList\(text\)\)/);
  assert.match(plugin, /stopContinuousVoiceInputInternal/);
});

test("the voice wrapper prefers the continuous engine and falls back on failure", () => {
  assert.match(html, /continuousVoiceInputAvailable/);
  assert.match(html, /startContinuousVoiceInput/);
  assert.match(html, /stopContinuousVoiceInput/);
  assert.match(html, /wrapper\.continuous\.fallback/);
  assert.match(html, /this\.continuousActive/);
  assert.match(html, /this\.continuousDisabled/);
  const start = html.indexOf("startContinuousVoiceInput({ language: this.lang })");
  const classic = html.indexOf("nativeSpeech.start({", start);
  assert.ok(start > 0 && classic > start, "continuous start should be tried before the classic fallback");
});
