import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import catalog, {
  SETTINGS_PANELS,
  PUBLIC_SITE_PAGES,
  buildAppKnowledge,
  getAction,
  listActions,
  resolveGuideQuestion,
  resolveOpenCommand,
  actionAvailable
} from "../app-catalog.js";
import { COMMAND_DEFINITIONS } from "../command-center.js";

const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const build = readFileSync(new URL("../scripts/build-web.mjs", import.meta.url), "utf8");
const packageVersion = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

function settingsDialogSource() {
  const start = index.indexOf('<dialog id="settingsDialog">');
  const end = index.indexOf("</dialog>", start);
  assert.ok(start > 0 && end > start);
  return index.slice(start, end);
}

test("every main Command Center destination is covered or intentionally manual", () => {
  const actions = listActions();
  const clickActions = actions.filter((action) => action.type === "click");
  const targets = new Set(clickActions.flatMap((action) => [action.target, ...(action.fallbackTargets || [])]));
  const settingsMapped = new Set(["voice", "theme", "backup", "social", "settings"]);
  const intentionalManual = new Set(["save", "rename", "export"]);
  for (const definition of COMMAND_DEFINITIONS) {
    if (intentionalManual.has(definition.id)) {
      assert.equal(clickActions.some((action) => action.id === definition.id), false, definition.id);
      continue;
    }
    if (settingsMapped.has(definition.id)) continue;
    assert.ok(targets.has(definition.target), `${definition.id} -> ${definition.target}`);
  }
  assert.equal(resolveOpenCommand("abre backup").actionId, "settings:backup");
  assert.equal(resolveOpenCommand("abre social").actionId, "settings:social");
  assert.equal(resolveOpenCommand("abre tema").actionId, "settings:themeModeInput");
  assert.equal(resolveOpenCommand("abre modo de voz").actionId, "settings:autoSpeakInput");
  assert.equal(resolveOpenCommand("open settings").actionId, "settings");
  assert.equal(resolveOpenCommand("abre exportar conversación"), null);
  for (const action of clickActions) {
    if (action.target.startsWith("#")) {
      const id = action.target.slice(1);
      assert.match(index, new RegExp(`id="${id}"`), `${action.id} target ${action.target}`);
    } else {
      const href = /href="([^"]+)"/.exec(action.target)?.[1];
      assert.ok(href, `${action.id} selector ${action.target}`);
      assert.ok(index.includes(`href="${href}"`), `${action.id} href ${href}`);
    }
  }
});

test("all interactive Settings controls and all Settings tabs are catalogued", () => {
  const dialog = settingsDialogSource();
  const excluded = new Set(["backupFileInput", "saveSettingsBtn", "skipCoachBtn", "nextCoachBtn"]);
  const controlIds = [...new Set([...dialog.matchAll(/<(?:input|select|textarea|button)\b[^>]*\bid="([^"]+)"/g)].map((match) => match[1]))];
  assert.ok(controlIds.length >= 50, `settings controls found: ${controlIds.length}`);
  for (const id of controlIds) {
    if (excluded.has(id)) continue;
    assert.ok(getAction(`settings:${id}`), `missing Settings option ${id}`);
  }
  const panels = [...dialog.matchAll(/data-settings-panel="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(panels, SETTINGS_PANELS.map((panel) => panel.id));
  for (const panel of panels) assert.ok(getAction(`settings:${panel}`), `missing Settings panel ${panel}`);
  for (const id of ["advancedConnection", "cloudBackupSection", "speechLanguageInput"]) {
    assert.ok(index.includes(`id="${id}"`), `expected id ${id}`);
    assert.ok(getAction(`settings:${id}`), `missing Settings option ${id}`);
  }
  const actions = listActions();
  for (const action of actions.filter((item) => item.type === "settings-focus")) {
    assert.ok(SETTINGS_PANELS.some((panel) => panel.id === action.panel), `${action.id} panel`);
    assert.ok(action.pathEn.startsWith("Settings → "), action.id);
    assert.ok(action.pathEs.startsWith("Ajustes → "), action.id);
  }
});

test("open commands execute Spanish and English navigation targets", () => {
  const cases = [
    ["abre ajustes", "settings", "es"],
    ["open settings", "settings", "en"],
    ["abre la configuración de voz", "settings:voiceInput", "es"],
    ["open voice settings", "settings:voiceInput", "en"],
    ["abre la opción de protección de ruido", "settings:voiceWakeInput", "es"],
    ["abre la opción de ver actualizaciones", "settings:updates", "es"],
    ["abre tema", "settings:themeModeInput", "es"],
    ["abre cuenta", "settings:account", "es"],
    ["open backup", "settings:backup", "en"],
    ["abre la opción de búsqueda web", "settings:liveWebInput", "es"],
    ["abre la opción de exportar backup", "settings:exportBackupBtn", "es"],
    ["abre el micrófono", "settings:autoSpeakInput", "es"],
    ["abre la opción de copiar sync id", "settings:copySyncIdBtn", "es"],
    ["abre futuros", "futures", "es"],
    ["abre el centro de comandos", "command-center", "es"],
    ["abre el menú", "menu", "es"],
    ["abre ayuda", "tutorial", "es"],
    ["abre settings para cambiar la voz", "settings:voiceInput", "es"],
    ["quiero que abras los ajustes", "settings", "es"],
    ["me gustaría que abrieras la configuración de voz", "settings:voiceInput", "es"],
    ["¿me llevas a ajustes?", "settings", "es"],
    ["podrías abrir la pestaña de backup", "settings:backup", "es"],
    ["open the appearance settings", "settings:appearance", "en"]
  ];
  for (const [query, expected, language] of cases) {
    const result = resolveOpenCommand(query, { fallbackLanguage: "en" });
    assert.ok(result, query);
    assert.equal(result.actionId, expected, query);
    assert.equal(result.autoOpen, true, query);
    assert.equal(result.language, language, query);
    assert.match(result.text, language === "es" ? /^Listo\./ : /^Done\./, query);
  }
  assert.match(resolveOpenCommand("abre la configuración de voz").text, /Ajustes → IA → Voz/);
  assert.doesNotMatch(resolveOpenCommand("abre la configuración de voz").text, /Ajustes → Ajustes de IA/);
});

test("questions and dangerous compound instructions never auto-open", () => {
  for (const query of [
    "abre la puerta",
    "abre futuros y compra BTC",
    "abre settings y activa la voz",
    "abre settings y cambia la voz a Emma",
    "abre settings and execute the trade",
    "abre la opción de exportar conversación",
    "no abras ajustes",
    "¿dónde está ajustes?",
    "abre languageInput",
    "cómo funciona el modo de voz"
  ]) {
    assert.equal(resolveOpenCommand(query, { fallbackLanguage: "en" }), null, query);
  }
});

test("where/how questions resolve to a guide and button without auto-opening", () => {
  const noise = resolveGuideQuestion("dónde está la protección de ruido", { fallbackLanguage: "en" });
  assert.ok(noise);
  assert.equal(noise.actionId, "settings:voiceWakeInput");
  assert.equal(noise.autoOpen, false);
  assert.match(noise.text, /Ajustes → IA → Protección de ruido/);
  const voice = resolveGuideQuestion("how do i open voice settings", { fallbackLanguage: "en" });
  assert.ok(voice);
  assert.equal(voice.actionId, "settings:voiceInput");
  assert.equal(voice.autoOpen, false);
  assert.match(voice.text, /^Settings → AI → Voice/);
  assert.equal(resolveGuideQuestion("where is the search button", { fallbackLanguage: "en" }).actionId, "command-center");
  for (const query of ["where is my sandwich", "cómo llegar al botón inexistente", "hola amigo"]) {
    assert.equal(resolveGuideQuestion(query, { fallbackLanguage: "en" }), null, query);
  }
});

test("availability respects real UI targets and the first-visit access gate", () => {
  const elements = {};
  const target = (id) => (elements[id] ||= { id });
  const doc = {
    getElementById(id) {
      return id === "first-visit-access" ? elements.firstVisit || null : (elements[id] || (id === "settingsDialog" || id === "settingsBtn" || id === "topSettingsBtn" || id === "voiceWakeInput" ? target(id) : null));
    },
    querySelector() { return null; }
  };
  assert.equal(actionAvailable("settings:voiceWakeInput", doc), true);
  assert.equal(actionAvailable("settings", doc), true);
  elements.firstVisit = { open: true, hasAttribute: () => true };
  assert.equal(actionAvailable("settings:voiceWakeInput", doc), false);
  assert.equal(actionAvailable("settings", doc), false);
  elements.firstVisit = { open: false, hasAttribute: () => false };
  assert.equal(actionAvailable("settings:doesNotExist", doc), false);
});

test("the prompt knowledge contains the complete app, settings and public-site maps", () => {
  const knowledge = buildAppKnowledge();
  assert.match(knowledge, /COMPLETE VERIFIED APP MAP FOR THIS BUILD/);
  assert.match(knowledge, /never toggles settings, confirms dialogs, signs, sends, trades, withdraws, exports or deletes data/);
  for (const panel of SETTINGS_PANELS) {
    assert.match(knowledge, new RegExp(`${panel.tabEn}:`));
    assert.ok(knowledge.includes(panel.tabEn), panel.tabEn);
  }
  const lowerKnowledge = knowledge.toLowerCase();
  for (const needle of [
    "noise protection", "voice mode", "immediate voice", "hands-free interruption",
    "live web search", "memory you control", "encrypted cloud backup",
    "check for updates", "google sign-in", "enable passkey", "personal openrouter"
  ]) {
    assert.ok(lowerKnowledge.includes(needle), needle);
  }
  for (const page of PUBLIC_SITE_PAGES) assert.ok(knowledge.includes(page.path), page.path);
  assert.ok(knowledge.includes("/discover.html"));
  assert.ok(knowledge.includes("/rewards.html"));
  assert.ok(knowledge.includes("/terms.html"));
  assert.ok(knowledge.includes("/privacy.html"));
  assert.ok(lowerKnowledge.includes("other manual controls"));
  assert.ok(knowledge.length < 30000, `knowledge is too large: ${knowledge.length}`);
  assert.doesNotMatch(knowledge, /syncAccountId|backupRecoveryCode|sk-or-v1-/);
});

test("the index wires the catalog to voice/typed commands and real settings opening", () => {
  assert.ok(index.includes(`<script type="module" src="app-catalog.js?v=${packageVersion}"></script>`));
  assert.match(build, /"app-catalog\.js"/);
  assert.match(index, /catalog\.resolveOpenCommand\(prompt/);
  assert.match(index, /catalog\.resolveGuideQuestion\(prompt/);
  assert.match(index, /catalog\.buildAppKnowledge\(\)/);
  assert.match(index, /assistantMessage\.navigationAction = localProductHelp\.action \|\| null/);
  assert.match(index, /if \(localProductHelp\.autoOpen && localProductHelp\.action\) executeAppNavigation\(localProductHelp\.action\)/);
  assert.match(index, /function executeAppNavigation\(actionId\)/);
  assert.match(index, /message\.navigationAction && catalog\?\.getAction/);
  assert.match(index, /openSettings\("", \{ explicit: true, suppressCoach: true \}\)/);
  assert.match(index, /if \(!settingsUserActive && !options\?\.explicit\) return;/);
  assert.match(index, /assistant-nav-focus/);
  assert.match(index, /"speechLanguageInput", "voiceStyleInput"/);
});

test("productGuideHelp returns an auto-open action without clicking it itself", async () => {
  const start = index.indexOf("function productGuideEntries(");
  const end = index.indexOf("function buildApiMessages(", start);
  const source = index.slice(start, end);
  let clicks = 0;
  const fake = () => ({ click() { clicks += 1; }, open: false, hasAttribute: () => false });
  const context = {
    resolvedLanguage: () => "en",
    window: { JamdAppCatalog: catalog },
    document: {
      getElementById: () => fake(),
      querySelector: () => null
    }
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  const command = context.productGuideHelp("abre ajustes");
  assert.ok(command);
  assert.equal(command.action, "settings");
  assert.equal(command.autoOpen, true);
  assert.equal(clicks, 0);
  const specific = context.productGuideHelp("abre la opción de protección de ruido");
  assert.equal(specific.action, "settings:voiceWakeInput");
  assert.equal(specific.autoOpen, true);
  assert.equal(clicks, 0);
  const question = context.productGuideHelp("dónde está la protección de ruido");
  assert.equal(question.action, "settings:voiceWakeInput");
  assert.equal(question.autoOpen, false);
  assert.equal(clicks, 0);
  const oldRoute = context.productGuideHelp("dónde está Pro Signals");
  assert.equal(oldRoute.id, "sideSignalsBtn");
  assert.match(oldRoute.text, /barra lateral/);
  assert.equal(oldRoute.autoOpen, undefined);
  const facts = context.productGuideHelp("cuantos mensajes gratis tengo");
  assert.equal(facts.id, "settingsBtn");
  assert.match(facts.text, /50 mensajes gratis cada 5 horas/);
  assert.match(context.productGuideContext(), /COMPLETE VERIFIED APP MAP FOR THIS BUILD/);
});
