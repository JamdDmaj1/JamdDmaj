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
const monitor = readFileSync(
  new URL("android/app/src/main/java/com/jamddmaj/ai/VoiceSpeechMonitor.java", root),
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
  assert.match(engine, /runOnMainSync/);
  assert.match(engine, /CountDownLatch/);
  assert.match(engine, /startOnMain/);
  assert.match(engine, /stopOnMain/);
});

test("the voice wrapper prefers the continuous engine and falls back on failure", () => {
  assert.match(html, /continuousVoiceInputAvailable/);
  assert.match(html, /startContinuousVoiceInput/);
  assert.match(html, /stopContinuousVoiceInput/);
  assert.match(html, /wrapper\.continuous\.fallback/);
  assert.match(html, /this\.continuousActive/);
  assert.match(html, /this\.continuousDisabled/);
  const start = html.indexOf("startContinuousVoiceInput({", html.indexOf("async run(runId"));
  const classic = html.indexOf("nativeSpeech.start({", start);
  assert.ok(start > 0 && classic > start, "continuous start should be tried before the classic fallback");
});

test("barge-in monitoring requires a stronger, speech-like signal than broadband noise", () => {
  assert.match(monitor, /MIN_THRESHOLD_RMS = 800\.0/);
  assert.match(monitor, /CONFIRM_FRAMES = 8/);
  assert.match(monitor, /MAX_SPEECH_ZCR = 0\.42/);
  assert.match(monitor, /zeroCrossingRate\(/);
  assert.match(monitor, /rejected broadband signal/);
  assert.match(monitor, /speech detected rms=/);
});

test("external speech is ignored unless the user calls the assistant", () => {
  assert.match(engine, /WAKE_FOLLOWUP_MS = 8000L/);
  assert.match(engine, /start\(String requestedLanguage, String\[\] wakePhrases, boolean requireWake, long followUpMs\)/);
  assert.match(engine, /normalizeWakePhrases/);
  assert.match(engine, /extractWakeCommand/);
  assert.match(engine, /ignored external speech characters=/);
  assert.match(engine, /wake detected, waiting for command/);
  assert.match(engine, /freeListenUntil/);
  assert.match(plugin, /call\.getArray\("wakePhrases"\)/);
  assert.match(plugin, /call\.getInt\("followUpMs", 0\)/);
  assert.match(plugin, /wakePhrases\.toArray\(new String\[0\]\)/);
  assert.match(html, /voiceWakeRequired: true/);
  assert.match(html, /id="voiceWakeInput"/);
  assert.match(html, /voiceFollowUpUntil/);
  assert.match(html, /function armVoiceFollowUp/);
  assert.match(html, /function voiceWakePhrasesForLanguage/);
  assert.match(html, /"hey assistant"/);
  assert.match(html, /"the assistant", "an assistant", "a assistant"/);
  assert.match(html, /"a assistant"/);
  assert.match(engine, /extractWakeCommandOnce\(command, false\)/);
  assert.match(html, /wrapper\.run\.wake/);
  assert.match(html, /wakeRequired: wakeEnabled/);
  assert.match(html, /Noise protection: start with "Hey Assistant"/);
});

test("voice endpointing closes sooner once the recognizer reports end of speech", () => {
  assert.match(engine, /END_OF_SPEECH_FINALIZE_MS = 450L/);
  assert.match(engine, /endOfSpeechSeen \? END_OF_SPEECH_FINALIZE_MS : FINALIZE_QUIET_MS/);
  assert.match(engine, /endOfSpeechSeen = true/);
});
