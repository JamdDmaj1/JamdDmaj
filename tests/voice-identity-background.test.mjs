import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { sanitizeNeuralText } from "../lib/neural-voice.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const serverChat = readFileSync(new URL("../api/chat.js", import.meta.url), "utf8");
const manifest = readFileSync(new URL("../android/app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
const mainActivity = readFileSync(new URL("../android/app/src/main/java/com/jamddmaj/ai/MainActivity.java", import.meta.url), "utf8");
const voicePlugin = readFileSync(new URL("../android/app/src/main/java/com/jamddmaj/ai/VoiceBackgroundPlugin.java", import.meta.url), "utf8");
const voiceService = readFileSync(new URL("../android/app/src/main/java/com/jamddmaj/ai/VoiceBackgroundService.java", import.meta.url), "utf8");
const voiceMonitor = readFileSync(new URL("../android/app/src/main/java/com/jamddmaj/ai/VoiceSpeechMonitor.java", import.meta.url), "utf8");

function extract(startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `${startMarker} not found`);
  return html.slice(start, end);
}

const identitySource = extract("const NEURAL_VOICE_PERSONA_NAMES = {", "let activeNeuralAudio = null;");
function identityContext(voiceName) {
  const context = { settings: { voiceName } };
  vm.createContext(context);
  vm.runInContext(identitySource, context);
  return context;
}

test("the assistant answers name questions with the active voice name", () => {
  const context = identityContext("jamd:emma");
  assert.equal(context.activeNeuralVoiceName(), "Emma");
  assert.equal(context.localVoiceIdentityReply("¿Cómo te llamas?"), "Me llamo Emma.");
  assert.equal(context.localVoiceIdentityReply("Hola, ¿cómo te llamas?"), "Me llamo Emma.");
  assert.equal(context.localVoiceIdentityReply("¿Cómo se llama?"), "Me llamo Emma.");
  assert.equal(context.localVoiceIdentityReply("¿Cómo se llama tu voz?"), "Mi voz se llama Emma.");
  assert.equal(context.localVoiceIdentityReply("What is your name?"), "My name is Emma.");
  assert.equal(context.localVoiceIdentityReply("What's the name of your voice?"), "My voice is called Emma.");
  assert.equal(context.localVoiceIdentityReply("¿CÓMO TE LLAMAS?"), "Me llamo Emma.");

  context.settings.voiceName = "jamd:brian";
  assert.equal(context.localVoiceIdentityReply("¿Cómo te llamas?"), "Me llamo Brian.");
});

test("name detection never hijacks questions about another person or object", () => {
  const context = identityContext("jamd:ava");
  assert.equal(context.localVoiceIdentityReply("¿Cómo se llama el presidente de Colombia?"), "");
  assert.equal(context.localVoiceIdentityReply("¿Cómo se llama tu hermano?"), "");
  assert.equal(context.localVoiceIdentityReply("What is the name of that company?"), "");
  assert.equal(context.localVoiceIdentityReply("¿Cómo se llama la aplicación?"), "");
});

test("local voice identity replies are rendered, persisted and spoken", () => {
  assert.match(html, /const localVoiceIdentity = typeof localVoiceIdentityReply === "function" && !resumeContinuation[^\n]*localVoiceIdentityReply\(prompt\)/);
  assert.match(html, /if \(localVoiceIdentity\) \{\s*\n\s*assistantMessage\.content = localVoiceIdentity;[\s\S]{0,500}?if \(settings\.autoSpeak\) await speakAssistantReply\(assistantMessage\);\s*\n\s*return;/);
  assert.ok(html.indexOf("if (localVoiceIdentity) {") < html.indexOf("          if (localProductHelp) {"), "identity branch should run before product help");
  assert.match(html, /const previewVoice = activeVoiceIdentityName\(\);/);
});

test("client and server prompts carry the active voice persona", () => {
  assert.match(html, /const activeVoicePersona = activeNeuralVoiceName\(\);/);
  assert.match(html, /Your active voice persona is \$\{activeVoicePersona\}\./);
  assert.match(html, /not with the app or website name JamdDmaj AI/);
  assert.match(html, /const languageInstruction = languageInstructionBase \+ voiceIdentityInstruction;/);
  assert.match(html, /const voicePersona = activeNeuralVoiceName\(\);\s*\n\s*body = \{ \.\.\.body, trialRequestId: crypto\.randomUUID\(\), voice: Boolean\(voiceConversationActive\), mode: getAiMode\(\), \.\.\.\(voicePersona \? \{ voicePersona \} : \{\}\) \};/);
  assert.match(serverChat, /const voicePersona = \["Ava", "Andrew", "Emma", "Brian"\]\.includes\(String\(input\.voicePersona \|\| ""\)\)/);
  assert.match(serverChat, /Active voice persona: \$\{voicePersona\}\./);
  assert.match(serverChat, /Do not present "JamdDmaj AI" or "Jamd AI" as your personal name/);
});

test("the temporary voice switcher expands on activation, auto-minimizes and stays available as a pill", () => {
  assert.match(html, /<div class="voice-dock" id="voiceDock" hidden>/);
  assert.match(html, /id="voiceDockToggle"/);
  assert.match(html, /id="voiceDockOptions"/);
  assert.equal((html.match(/class="voice-dock-option"/g) || []).length, 4);
  for (const voice of ["jamd:ava", "jamd:andrew", "jamd:emma", "jamd:brian"]) {
    assert.match(html, new RegExp(`class="voice-dock-option"[^>]*data-voice="${voice}"`));
  }
  assert.match(html, /const wasActive = voiceConversationActive;/);
  assert.match(html, /if \(!wasActive\) revealVoiceDockTemporarily\(\);/);
  assert.match(html, /initVoiceInput\(\);\s*\n\s*initVoiceDock\(\);/);
  assert.match(html, /const visible = voiceConversationActive && settings\.autoSpeak;/);
  assert.equal((html.match(/els\.voiceDock\.hidden =/g) || []).length, 1, "only voice mode visibility should hide the dock, not the auto-minimize timer");
  assert.match(html, /voiceDockCollapseTimer = setTimeout\(\(\) => \{[\s\S]{0,500}?els\.voiceDockOptions\.hidden = true;[\s\S]{0,300}?\}, 5000\);/);
  assert.match(html, /function chooseVoiceFromQuickPicker\(id\) \{[\s\S]{0,700}?settings\.voiceName = id;[\s\S]{0,200}?localStorage\.setItem\(STORAGE\.settings, JSON\.stringify\(settings\)\);[\s\S]{0,150}?if \(els\.voice\) els\.voice\.value = id;/);
  assert.match(html, /showToast\(resolvedLanguage\(\) === "es" \? `Voz: \$\{name\}` : `Voice: \$\{name\}`\);/);
});

test("voice mode starts and stops the Android foreground service with the conversation", () => {
  for (const permission of ["FOREGROUND_SERVICE", "FOREGROUND_SERVICE_MICROPHONE", "FOREGROUND_SERVICE_MEDIA_PLAYBACK", "WAKE_LOCK"]) {
    assert.match(manifest, new RegExp(`<uses-permission android:name="android\\.permission\\.${permission}"`));
  }
  assert.match(manifest, /<service\s+android:name="\.VoiceBackgroundService"[\s\S]{0,250}?android:foregroundServiceType="microphone\|mediaPlayback"[\s\S]{0,120}?\/>/);
  assert.match(manifest, /android:stopWithTask="true"/);
  assert.match(mainActivity, /registerPlugin\(VoiceBackgroundPlugin\.class\);/);
  assert.match(voicePlugin, /@CapacitorPlugin\(name = "VoiceBackground"\)/);
  assert.match(voicePlugin, /ContextCompat\.startForegroundService\(getContext\(\), intent\)/);
  assert.match(voicePlugin, /if \(!microphoneAllowed\) \{[\s\S]{0,200}?"microphone-permission"/);
  assert.match(voiceService, /startForeground\(NOTIFICATION_ID, notification, types\)/);
  assert.match(voiceService, /FOREGROUND_SERVICE_TYPE_MICROPHONE/);
  assert.match(voiceService, /PARTIAL_WAKE_LOCK/);
  assert.match(voiceService, /onTaskRemoved\(Intent rootIntent\)/);
  assert.match(html, /function nativeVoiceBackgroundPlugin\(\) \{\s*\n\s*return isNativeApp\(\) \? getNativePlugin\("VoiceBackground"\) : null;/);
  assert.match(html, /Promise\.resolve\(plugin\.start\(\)\)/);
  assert.match(html, /Promise\.resolve\(plugin\.stop\(\)\)/);
  assert.match(html, /if \(!voiceConversationActive\) \{\s*\n\s*stopVoiceBackgroundService\(\);\s*\n\s*\} else if \(\["ready", "listening", "thinking", "speaking", "reconnecting"\]\.includes\(state\)\) \{\s*\n\s*startVoiceBackgroundService\(\);\s*\n\s*\}/);
  assert.match(html, /getNativePlugin\("App"\)\?\.addListener\?\.\("appStateChange"/);
});

test("hands-free interruption while speaking uses an echo-cancelled monitor instead of the system recognizer", () => {
  assert.match(voicePlugin, /@PluginMethod\s*\n\s*public void startVoiceBargeMonitor\(PluginCall call\)/);
  assert.match(voicePlugin, /@PluginMethod\s*\n\s*public void markVoiceBargePlaybackStarted\(PluginCall call\)/);
  assert.match(voicePlugin, /@PluginMethod\s*\n\s*public void stopVoiceBargeMonitor\(PluginCall call\)/);
  assert.match(voicePlugin, /notifyListeners\("speechDetected", data\)/);
  assert.match(voiceMonitor, /new AudioRecord\(/);
  assert.match(voiceMonitor, /MediaRecorder\.AudioSource\.VOICE_COMMUNICATION/);
  assert.match(voiceMonitor, /AcousticEchoCanceler\.isAvailable\(\)/);
  assert.match(voiceMonitor, /AcousticEchoCanceler\.create\(/);
  assert.doesNotMatch(`${voicePlugin}\n${voiceMonitor}`, /requestAudioFocus/);
  assert.match(html, /nativeVoiceMonitor\.addListener\("speechDetected"/);
  assert.match(html, /if \(voiceMonitorAvailable\) \{\s*\n\s*void startNativeVoiceMonitorBargeIn\(\);/);
  assert.match(html, /voiceMonitorPlugin\.startVoiceBargeMonitor\(\{ generation \}\)/);
  assert.match(html, /voiceMonitorPlugin\.markVoiceBargePlaybackStarted\(\{/);
  assert.match(html, /voiceMonitorPlugin\.stopVoiceBargeMonitor\(\)/);
  assert.match(html, /neuralVoicePlaying = true;\s*\n\s*markNativeVoiceMonitorPlaybackStarted\(\);/);
  assert.match(html, /updateVoiceStatus\("speaking"\);\s*\n\s*markNativeVoiceMonitorPlaybackStarted\(\);/);
  assert.match(html, /if \(voiceMonitorAvailable\) return;/g);
  assert.match(html, /function handleNativeVoiceMonitorSpeech\(event\) \{[\s\S]{0,500}?interruptSpokenReply\(\);/);
});

test("hands-free barge-in turns back on once for users who had the temporary opt-out", () => {
  assert.match(html, /voiceBargeIn: true,/);
  assert.match(html, /if \(localStorage\.getItem\(STORAGE\.voiceBargeInDefault\) !== "true"\) \{\s*\n\s*settings\.voiceBargeIn = true;\s*\n\s*localStorage\.setItem\(STORAGE\.voiceBargeInDefault, "true"\);\s*\n\s*localStorage\.setItem\(STORAGE\.settings, JSON\.stringify\(settings\)\);/);
});

test("background voice is not aborted when the Android page becomes hidden", () => {
  assert.match(html, /function voiceBackgroundSupported\(\) \{\s*\n\s*return Boolean\(isNativeApp\(\) && getNativePlugin\("VoiceBackground"\)\?\.start\);/);
  assert.match(html, /if \(document\.hidden && voiceConversationActive\) \{\s*\n\s*if \(!voiceBackgroundSupported\(\)\) \{\s*\n\s*clearVoiceRestart\(\);\s*\n\s*try \{ voiceRecognition\?\.abort\(\); \} catch \{\}/);
  assert.match(html, /if \(document\.hidden && !voiceBackgroundSupported\(\)\) \{\s*\n\s*scheduleVoiceRestart\(1200\);/);
  assert.match(html, /if \(voiceConversationActive && !activeController && voiceState !== "speaking" && !window\.speechSynthesis\?\.speaking\) \{\s*\n\s*shouldRestartVoice = true;\s*\n\s*scheduleVoiceRestart\(400\);/);
});

test("client speech normalization removes emojis, HTML, markdown and symbols while keeping prosody punctuation", () => {
  const source = extract("function normalizeSpeechText(", "function getExpressiveSpeechStyle(");
  const context = { resolvedLanguage: () => "en" };
  vm.createContext(context);
  vm.runInContext(source, context);

  const clean = context.normalizeSpeechText("Hola 😀 **amigo** <b>mundo</b> → 100% #1 [enlace](https://x.test/ruta) https://y.test/ruta2 &amp; listo &amp; ¿Cómo estás?");
  assert.match(clean, /Hola/);
  assert.match(clean, /amigo/);
  assert.match(clean, /mundo/);
  assert.match(clean, /100/);
  assert.match(clean, /enlace/);
  assert.match(clean, /link/);
  assert.match(clean, /listo/);
  assert.ok(clean.includes("¿Cómo estás?"));
  assert.doesNotMatch(clean, /[\p{Extended_Pictographic}\p{So}\p{Sk}\p{Sc}]/u);
  assert.doesNotMatch(clean, /https?:\/\/|&amp;|\*\*|<b>|%|#1|→|😀/);
  assert.match(clean, /^[\p{L}\p{M}\p{N}\s.,;:!?…¡¿'’\-。、，！？；：،؛؟।]+$/u);
  assert.equal(
    context.normalizeSpeechText("¿Cómo estás? ¡Bien! Mañana, seguimos."),
    "¿Cómo estás? ¡Bien! Mañana, seguimos."
  );
  assert.equal(context.normalizeSpeechText("Hola <b>mundo</b> y <i>adiós</i>."), "Hola mundo y adiós.");
});

test("server speech sanitization strips symbols before playback and keeps sentence punctuation", () => {
  const clean = sanitizeNeuralText("Hola 😀 **amigo** <b>mundo</b> → 100% #1 https://x.test/ruta &amp; ¿Cómo estás?");
  assert.match(clean, /Hola/);
  assert.match(clean, /amigo/);
  assert.match(clean, /mundo/);
  assert.match(clean, /100/);
  assert.match(clean, /link/);
  assert.ok(clean.includes("¿Cómo estás?"));
  assert.doesNotMatch(clean, /[\p{Extended_Pictographic}\p{So}\p{Sk}\p{Sc}]/u);
  assert.doesNotMatch(clean, /https?:\/\/|&amp;|\*\*|<b>|%|#1|→|😀/);
  assert.match(clean, /^[\p{L}\p{M}\p{N}\s.,;:!?…¡¿'’\-。、，！？；：،؛؟।]+$/u);
  assert.equal(
    sanitizeNeuralText("¿Cómo estás? ¡Bien! Mañana, seguimos."),
    "¿Cómo estás? ¡Bien! Mañana, seguimos."
  );
});
