import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const preparePlugins = readFileSync(new URL("scripts/prepare-plugins.mjs", root), "utf8");
const speechRecognition = readFileSync(
  new URL(
    "node_modules/@capacitor-community/speech-recognition/android/src/main/java/com/getcapacitor/community/speechrecognition/SpeechRecognition.java",
    root
  ),
  "utf8"
);
const voiceBackground = readFileSync(
  new URL("android/app/src/main/java/com/jamddmaj/ai/VoiceBackgroundPlugin.java", root),
  "utf8"
);
const html = readFileSync(new URL("index.html", root), "utf8");

test("Android speech input prefers on-device recognition with fallback and diagnostics", () => {
  assert.match(preparePlugins, /createOnDeviceSpeechRecognizer/);
  assert.match(preparePlugins, /isOnDeviceRecognitionAvailable/);
  assert.match(preparePlugins, /JAMD_ANDROID_SPEECH_ON_DEVICE/);
  assert.match(speechRecognition, /JAMD_ANDROID_SPEECH_ON_DEVICE/);
  assert.match(speechRecognition, /createOnDeviceSpeechRecognizer\(bridge\.getContext\(\)\)/);
  assert.match(speechRecognition, /Using system speech recognizer/);
  assert.match(speechRecognition, /onError code=/);
  assert.match(voiceBackground, /public void logVoiceDebug\(PluginCall call\)/);
  assert.match(html, /VOICE_RECOGNITION_DEBUG/);
  assert.match(html, /logVoiceDebug/);
  assert.match(html, /debugSource: "voice"/);
  assert.match(html, /debugSource: "barge-in"/);
  assert.match(html, /function normalizeNativeSpeechError\(value\)/);
  assert.match(html, /normalizedError = normalizeNativeSpeechError\(rawError\)/);
  assert.ok((html.match(/voiceRecognitionDebug\(/g) || []).length >= 10);
});
