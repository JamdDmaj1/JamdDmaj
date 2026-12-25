import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import api from "../agent-actions.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const packageVersion = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const baseSettings = () => {
  const settings = {};
  for (const spec of api.listSpecs()) settings[spec.key] = spec.defaultValue;
  return settings;
};
const change = (text, settings = baseSettings(), fallbackLanguage = "en") =>
  api.resolveChangeCommand(text, { settings, fallbackLanguage });

test("reversible agent allowlist covers only safe settings with real DOM controls", () => {
  const specs = api.listSpecs();
  assert.equal(specs.length, 15);
  for (const spec of specs) {
    assert.ok(html.includes(`id="${spec.inputId}"`), `${spec.key} must have a real control`);
    assert.ok(!["liveWeb", "allowPaidImages", "apiKey", "chatModel", "imageModel", "systemPrompt", "userBubble", "assistantBubble"].includes(spec.key));
    assert.ok(spec.labelEn && spec.labelEs, spec.key);
  }
  assert.deepEqual(
    specs.map((spec) => spec.key).sort(),
    ["animations", "autoSpeak", "background", "compact", "creativity", "font", "personality", "responseLength", "speechLanguage", "themeMode", "voiceBargeIn", "voiceName", "voiceStreaming", "voiceStyle", "voiceWakeRequired"].sort()
  );
});

test("Spanish commands resolve to the exact safe setting value with before/after and language", () => {
  const cases = [
    ["desactiva la protección de ruido", "voiceWakeRequired", false, "es"],
    ["quiero que desactives las animaciones", "animations", false, "es"],
    ["apaga las animaciones", "animations", false, "es"],
    ["activa el chat compacto", "compact", true, "es"],
    ["pon el tema en oscuro", "themeMode", "dark", "es"],
    ["cambia el tema a claro", "themeMode", "light", "es"],
    ["cambia al modo oscuro", "themeMode", "dark", "es"],
    ["pon la voz en Emma", "voiceName", "jamd:emma", "es"],
    ["cambia la voz a andrew", "voiceName", "jamd:andrew", "es"],
    ["pon el estilo de voz en calmado", "voiceStyle", "calm", "es"],
    ["cambia la voz a calma", "voiceStyle", "calm", "es"],
    ["pon las respuestas en detallado", "responseLength", "detailed", "es"],
    ["haz las respuestas más cortas", "responseLength", "concise", "es"],
    ["cambia la creatividad a más creativa", "creativity", "creative", "es"],
    ["pon la personalidad en profesor paciente", "personality", "teacher", "es"],
    ["pon el idioma de voz en inglés", "speechLanguage", "en-US", "es"],
    ["pon la voz en español", "speechLanguage", "es-ES", "es"],
    ["cambia el fondo a minimalista", "background", "flat", "es"],
    ["pon la fuente de la interfaz en monoespaciada", "font", "mono", "es"],
    ["activa la voz en Emma", "voiceName", "jamd:emma", "es"]
  ];
  for (const [text, key, value, language] of cases) {
    const result = change(text);
    assert.ok(result, text);
    assert.equal(result.key, key, text);
    assert.equal(result.value, value, text);
    assert.equal(result.language, language, text);
    assert.equal(result.before, baseSettings()[key], text);
    assert.equal(result.same, false, text);
  }
  const activeVoice = change("desactiva el modo de voz", { ...baseSettings(), autoSpeak: true });
  assert.equal(activeVoice.key, "autoSpeak");
  assert.equal(activeVoice.value, false);
  assert.equal(activeVoice.before, true);
  assert.equal(activeVoice.same, false);
});

test("English commands and polite phrasing resolve without requiring a model call", () => {
  const cases = [
    ["disable animations", "animations", false],
    ["turn off noise protection", "voiceWakeRequired", false],
    ["enable compact layout", "compact", true],
    ["set the theme to dark", "themeMode", "dark"],
    ["change the voice to Emma", "voiceName", "jamd:emma"],
    ["put the voice style on calm", "voiceStyle", "calm"],
    ["switch the response length to detailed", "responseLength", "detailed"],
    ["set the language of the voice to Spanish", "speechLanguage", "es-ES"],
    ["set background to minimal", "background", "flat"],
    ["use monospace font", "font", "mono"],
    ["please turn off noise protection", "voiceWakeRequired", false]
  ];
  for (const [text, key, value] of cases) {
    const result = change(text, baseSettings(), "en");
    assert.ok(result, text);
    assert.equal(result.key, key, text);
    assert.equal(result.value, value, text);
    assert.equal(result.language, "en", text);
  }
});

test("no-op rights and current value are reported instead of proposing a fake change", () => {
  const current = { ...baseSettings(), voiceWakeRequired: false, compact: false, themeMode: "light" };
  assert.equal(change("desactiva la protección de ruido", current).same, true);
  assert.equal(change("pon el tema en claro", current).same, true);
  const activate = change("activa la protección de ruido", current);
  assert.equal(activate.same, false);
  assert.equal(activate.before, false);
  assert.equal(activate.value, true);
  assert.equal(api.readSettingValue("voiceWakeRequired", {}), true);
  assert.equal(api.readSettingValue("animations", {}), true);
});

test("questions, negations, ambiguous values, unsupported settings and compound orders are never auto-changed", () => {
  const unsafe = [
    "cómo activo la protección de ruido",
    "¿cómo desactivo las animaciones?",
    "how do I turn on noise protection?",
    "what happens if I change the theme to dark?",
    "¿modo oscuro?",
    "no abras ajustes",
    "no actives la protección de ruido",
    "activa la protección de ruido y desactiva las animaciones",
    "activa la protección de ruido y compra BTC",
    "activa el modo oscuro y gasta mis fondos",
    "cambia la voz a Emma y envía un pago",
    "abre ajustes y cambia la voz a Emma",
    "activa las notificaciones",
    "pon el tema en rosa",
    "activa live web search",
    "activa la búsqueda web en vivo de pago",
    "activa la generación de imágenes de pago",
    "borra mis conversaciones",
    "pon el modelo de chat en openrouter/free",
    "quiero que guardes mi clave de API",
    "shut down my account",
    "change the voice to nobody"
  ];
  for (const text of unsafe) assert.equal(change(text), null, text);
  assert.equal(change(""), null);
  assert.equal(change("   "), null);
});

test("confirmation, undo and activity intents are tight and bilingual", () => {
  for (const text of ["sí", "sí, aplícalo", "aplica el cambio", "claro que sí", "hazlo", "sí, por favor aplica el cambio", "claro, adelante", "por supuesto", "yes", "yes, apply it", "yes please apply it", "sure thing", "sure, go ahead", "confirm"]) {
    assert.equal(api.detectConfirmation(text)?.kind, "yes", text);
  }
  for (const text of ["no", "cancela", "no lo hagas", "mejor no", "no, gracias", "no por ahora", "no, mejor no", "cancel", "no thanks", "not now", "don't apply"]) {
    assert.equal(api.detectConfirmation(text)?.kind, "no", text);
  }
  for (const text of ["sí, pero desactiva las animaciones", "no sé", "sí y cambia el tema", "apply and then trade"]) {
    assert.equal(api.detectConfirmation(text), null, text);
  }
  assert.equal(api.detectConfirmation("sí")?.language, "es");
  assert.equal(api.detectConfirmation("yes")?.language, "en");
  assert.ok(api.detectUndoCommand("deshaz el último cambio"));
  assert.ok(api.detectUndoCommand("undo the last change"));
  assert.equal(api.detectUndoCommand("deshaz la conversación"), null);
  assert.ok(api.detectActivityCommand("abre la actividad de la IA"));
  assert.ok(api.detectActivityCommand("muéstrame el historial de cambios de la IA"));
  assert.ok(api.detectActivityCommand("show AI changes"));
  assert.equal(api.detectActivityCommand("borra la actividad de la IA"), null);
  assert.equal(api.detectActivityCommand("¿dónde está la actividad de la IA?"), null);
});

test("value labels and the prompt knowledge are factual and include no paid/financial capability", () => {
  assert.equal(api.settingLabel("voiceWakeRequired", "es"), "Protección de ruido");
  assert.equal(api.valueLabel("voiceWakeRequired", true, "es"), "Sí");
  assert.equal(api.valueLabel("themeMode", "dark", "en"), "Dark");
  assert.equal(api.describeChange({ key: "themeMode", before: "light", after: "dark" }, "es"), "Tema: Claro → Oscuro");
  const knowledge = api.buildAgentKnowledge();
  assert.match(knowledge, /REVERSIBLE AGENT/);
  assert.match(knowledge, /before → after/);
  assert.match(knowledge, /Nothing changes until the user presses Apply/);
  assert.match(knowledge, /Noise protection \[voiceWakeRequired\]/);
  assert.match(knowledge, /undo the last change/i);
  assert.match(knowledge, /does NOT include paid live web search, paid image generation/);
  assert.match(knowledge, /trading, signing, sending, authorization, backups, exports, deletions/);
  assert.match(knowledge, /not auto-executed/i);
});

test("agent-actions is wired into the web build and versioned script tag", () => {
  const build = readFileSync(new URL("../scripts/build-web.mjs", import.meta.url), "utf8");
  assert.ok(build.includes(`"agent-actions.js"`));
  assert.ok(html.includes(`<script type="module" src="agent-actions.js?v=${packageVersion}"></script>`));
});

test("the model prompt receives the complete reversible-agent know-how", () => {
  const source = html.slice(html.indexOf("function productGuideEntries("), html.indexOf("function buildApiMessages("));
  const context = {
    resolvedLanguage: () => "es",
    document: { getElementById: () => null },
    window: { JamdAgentActions: api }
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  const promptContext = context.productGuideContext();
  assert.match(promptContext, /REVERSIBLE AGENT/);
  assert.match(promptContext, /Noise protection \[voiceWakeRequired\]/);
  assert.match(promptContext, /undo the last change/i);
  assert.match(promptContext, /Noise protection.*not include paid live web search/is);
});

test("chat, receipts, history, undo and backup are wired to the local agent", () => {
  assert.ok(html.includes('typeof resolveLocalAgentTurn === "function" ? resolveLocalAgentTurn(prompt) : null'));
  assert.ok(html.includes("productGuideHelp(prompt, getCurrentChat()?.messages || [])"));
  assert.ok(html.includes("if (localProductHelp?.agentTurn)"));
  assert.ok(html.includes("createAgentReceiptElement(message.agentProposal)"));
  assert.ok(html.includes("renderAgentChangesSummary();"));
  assert.ok(html.includes('document.getElementById("agentActivityBtn")?.addEventListener("click", openAgentActivityDialog)'));
  assert.ok(html.includes('id="agentActivityDialog"'));
  assert.ok(html.includes('agentChanges: "jamdV1AgentChanges"'));
  assert.match(html, /memories: explicitMemories,\s*agentChanges,\s*accountProfile/);
  assert.ok(html.includes("if (Array.isArray(data.agentChanges))"));
  assert.match(html, /else \{\s*agentChanges = \[\];\s*agentPersistChanges\(\);\s*\}/);
});
