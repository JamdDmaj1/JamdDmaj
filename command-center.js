// JamdDmaj Command Center
//
// A fast launcher for the tools already exposed by the app. It deliberately
// indexes the existing controls instead of keeping a second navigation map, so
// labels and availability stay aligned with the app as it changes.

const STORAGE_KEY = "jamd.commandCenter.recent";
const MAX_RECENT = 5;

export const COPY = {
  en: {
    title: "Command Center",
    placeholder: "Search tools, features and actions…",
    empty: "No matching tools",
    hint: "↑↓ Navigate · Enter Open · Esc Close",
    recent: "Recent",
    close: "Close",
    search: "Search",
    ask: "Ask JamdDmaj AI",
    open: "Search or jump to"
  },
  es: {
    title: "Centro de comandos",
    placeholder: "Buscar herramientas, funciones y acciones…",
    empty: "No se encontraron herramientas",
    hint: "↑↓ Navegar · Enter Abrir · Esc Cerrar",
    recent: "Recientes",
    close: "Cerrar",
    search: "Buscar",
    ask: "Preguntar a JamdDmaj AI",
    open: "Buscar o ir a"
  },
  fr: {
    title: "Centre de commandes",
    placeholder: "Rechercher des outils, fonctionnalités et actions…",
    empty: "Aucun outil correspondant",
    hint: "↑↓ Naviguer · Entrée Ouvrir · Échap Fermer",
    recent: "Récents",
    close: "Fermer",
    search: "Rechercher",
    ask: "Demander à JamdDmaj AI",
    open: "Rechercher ou accéder"
  },
  de: {
    title: "Befehlszentrale",
    placeholder: "Tools, Funktionen und Aktionen suchen…",
    empty: "Keine passenden Tools",
    hint: "↑↓ Navigieren · Enter Öffnen · Esc Schließen",
    recent: "Zuletzt",
    close: "Schließen",
    search: "Suchen",
    ask: "JamdDmaj AI fragen",
    open: "Suchen oder springen"
  },
  pt: {
    title: "Central de comandos",
    placeholder: "Pesquisar ferramentas, recursos e ações…",
    empty: "Nenhuma ferramenta encontrada",
    hint: "↑↓ Navegar · Enter Abrir · Esc Fechar",
    recent: "Recentes",
    close: "Fechar",
    search: "Pesquisar",
    ask: "Perguntar ao JamdDmaj AI",
    open: "Pesquisar ou ir para"
  },
  it: {
    title: "Centro comandi",
    placeholder: "Cerca strumenti, funzioni e azioni…",
    empty: "Nessuno strumento corrispondente",
    hint: "↑↓ Naviga · Invio Apri · Esc Chiudi",
    recent: "Recenti",
    close: "Chiudi",
    search: "Cerca",
    ask: "Chiedi a JamdDmaj AI",
    open: "Cerca o vai a"
  },
  ja: {
    title: "コマンドセンター",
    placeholder: "ツール・機能・操作を検索…",
    empty: "一致するツールはありません",
    hint: "↑↓ 移動 · Enter 開く · Esc 閉じる",
    recent: "最近",
    close: "閉じる",
    search: "検索",
    ask: "JamdDmaj AI に質問",
    open: "検索または移動"
  },
  ko: {
    title: "명령 센터",
    placeholder: "도구, 기능 및 작업 검색…",
    empty: "일치하는 도구가 없습니다",
    hint: "↑↓ 이동 · Enter 열기 · Esc 닫기",
    recent: "최근",
    close: "닫기",
    search: "검색",
    ask: "JamdDmaj AI에 질문",
    open: "검색하거나 이동"
  },
  zh: {
    title: "命令中心",
    placeholder: "搜索工具、功能和操作…",
    empty: "没有匹配的工具",
    hint: "↑↓ 导航 · Enter 打开 · Esc 关闭",
    recent: "最近",
    close: "关闭",
    search: "搜索",
    ask: "询问 JamdDmaj AI",
    open: "搜索或跳转"
  },
  ar: {
    title: "مركز الأوامر",
    placeholder: "ابحث في الأدوات والميزات والإجراءات…",
    empty: "لا توجد أدوات مطابقة",
    hint: "↑↓ تنقل · Enter افتح · Esc إغلاق",
    recent: "الأخيرة",
    close: "إغلاق",
    search: "بحث",
    ask: "اسأل JamdDmaj AI",
    open: "ابحث أو انتقل"
  }
};

export const COMMAND_DEFINITIONS = [
  { id: "new-conversation", target: "#newChatBtn", icon: "+", keywords: ["new", "chat", "conversation", "nuevo", "nueva", "conversacion", "conversación", "start"] },
  { id: "markets", target: "#marketsBtn", icon: "◈", keywords: ["markets", "mercados", "market", "precio", "precios", "prices", "chart", "charts", "gráficos", "graficos"] },
  { id: "trade", target: "#tradingDemoBtn", icon: "⇅", keywords: ["trade", "trading", "operar", "comprar", "vender", "order", "orden", "spot"] },
  { id: "pro-signals", target: "#sideSignalsBtn", icon: "↗", keywords: ["pro", "signals", "señales", "senales", "scanner", "escáner", "escaner", "setups"] },
  { id: "live-trading", target: "#sideLiveBtn", icon: "◎", keywords: ["live", "trading", "en vivo", "real", "exchange", "bitget"] },
  { id: "sniper", target: "#sideSniperBtn", icon: "◎", keywords: ["sniper", "alerts", "alertas", "rug", "vigilancia"] },
  { id: "degen", target: "#sideDegenBtn", icon: "⚡", keywords: ["degen", "meme", "memes", "memecoins", "memecoin", "lanzamientos"] },
  { id: "futures", target: "#sideFuturesBtn", icon: "⇅", keywords: ["futures", "futuros", "perps", "perp", "apalancamiento", "leverage"] },
  { id: "automation", target: "#sideAutomationBtn", icon: "◷", keywords: ["automation", "automatización", "automatizacion", "24/7", "bot", "bots", "automated"] },
  { id: "fair-launch", target: "#fairLaunchBtn", icon: "✦", keywords: ["fair launch", "fairlaunch", "launch", "lanzamiento", "create token", "crear token", "token"] },
  { id: "wallet", target: "#sideWalletBtn", icon: "◎", keywords: ["wallet", "billetera", "cartera", "solana", "connect wallet"] },
  { id: "assets", target: "#sideAssetsBtn", icon: "◈", keywords: ["assets", "activos", "asset", "portfolio", "portafolio", "holdings", "balances", "saldos"] },
  { id: "rewards", target: "#sideRewardsBtn", icon: "✦", keywords: ["rewards", "recompensas", "recompensa", "tasks", "tareas", "earn", "ganar", "misiones"] },
  { id: "learn", target: "#sideLearnBtn", icon: "Jl", keywords: ["learn", "aprender", "learning", "lessons", "lecciones", "education", "educación", "educacion", "cursos"] },
  { id: "voice", target: "#voiceModeBtn", icon: "◉", keywords: ["voice", "voz", "audio", "dictation", "dictado", "speak", "hablar"] },
  { id: "save", target: "#sideSaveBtn", icon: "✓", keywords: ["save", "guardar", "project", "proyecto", "proyectos"] },
  { id: "rename", target: "#sideRenameBtn", icon: "A", keywords: ["rename", "renombrar", "title", "título", "titulo"] },
  { id: "export", target: "#sideExportBtn", icon: "↓", keywords: ["export", "exportar", "download", "descargar"] },
  { id: "tutorial", target: "#sideTutorialBtn", icon: "?", keywords: ["tutorial", "help", "ayuda", "guide", "guía", "guia", "quick tutorial"] },
  { id: "backup", target: "#sideBackupBtn", icon: "DB", keywords: ["data", "backup", "datos", "respaldo", "restore", "restaurar", "import", "importar"] },
  { id: "social", target: "#sideSocialBtn", icon: "@", keywords: ["social", "networks", "redes", "official", "oficial", "x", "twitter", "instagram", "facebook", "youtube", "github"] },
  { id: "theme", target: "#themeBtn", icon: "◐", keywords: ["theme", "tema", "dark", "light", "oscuro", "claro", "mode", "modo"] },
  { id: "settings", target: "#settingsBtn", icon: "⚙", keywords: ["settings", "ajustes", "configuración", "configuracion", "preferences", "preferencias"] },
  { id: "terms", target: 'a.side-action[href="/terms.html"]', icon: "§", keywords: ["terms", "términos", "terminos", "legal", "conditions", "condiciones"] },
  { id: "privacy", target: 'a.side-action[href="/privacy.html"]', icon: "§", keywords: ["privacy", "privacidad", "legal", "data", "datos"] }
];

const CSS = String.raw`
  .command-center-trigger { display: inline-flex; align-items: center; gap: 7px; }
  .command-center-trigger-icon { width: 15px; height: 15px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
  .command-center-kbd { border: 1px solid var(--line); background: var(--panel-2); color: var(--muted); border-radius: 6px; padding: 2px 6px; font-size: 0.65rem; font-weight: 700; line-height: 1.2; letter-spacing: 0.02em; white-space: nowrap; }
  dialog.command-center-dialog { width: min(680px, calc(100vw - 24px)); max-height: min(660px, 80vh); margin: 9vh auto auto; padding: 0; border: 1px solid var(--line); border-radius: 22px; background: var(--panel-solid); color: var(--text); box-shadow: var(--shadow); overflow: hidden; }
  dialog.command-center-dialog[open] { display: flex; flex-direction: column; }
  dialog.command-center-dialog::backdrop { background: rgba(3, 5, 10, 0.7); backdrop-filter: blur(6px); }
  .command-center-header { display: flex; align-items: center; gap: 10px; padding: 15px 17px 11px; border-bottom: 1px solid var(--line); }
  .command-center-title { margin: 0; flex: 1 1 auto; color: var(--muted); font-size: 0.72rem; font-weight: 800; letter-spacing: 0.11em; text-transform: uppercase; }
  .command-center-close { display: grid; place-items: center; width: 32px; height: 32px; border: 1px solid transparent; border-radius: 9px; background: transparent; color: var(--muted); font: inherit; font-size: 1.15rem; line-height: 1; cursor: pointer; }
  .command-center-close:hover, .command-center-close:focus-visible { border-color: var(--line); background: var(--panel-2); color: var(--text); }
  .command-center-close:focus-visible, .command-center-trigger:focus-visible { outline: 2px solid var(--accent-2); outline-offset: 2px; }
  .command-center-search { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-bottom: 1px solid var(--line); }
  .command-center-search:focus-within { box-shadow: inset 0 -2px 0 var(--accent); }
  .command-center-search-icon { color: var(--muted); font-size: 1rem; }
  .command-center-search input { flex: 1 1 auto; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--text); font: inherit; font-size: 1.02rem; padding: 4px 0; }
  .command-center-search input::placeholder { color: var(--muted); opacity: 0.9; }
  .command-center-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 8px 8px 4px; overscroll-behavior: contain; }
  .command-center-group { margin: 8px 8px 6px; color: var(--muted); font-size: 0.66rem; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; }
  .command-center-option { display: flex; align-items: center; gap: 12px; width: 100%; box-sizing: border-box; padding: 10px; border: 1px solid transparent; border-radius: 12px; color: var(--text); cursor: pointer; }
  .command-center-option + .command-center-option { margin-top: 2px; }
  .command-center-option:hover, .command-center-option[aria-selected="true"] { border-color: rgba(139, 92, 246, 0.34); background: var(--accent-soft); }
  .command-center-option-icon { display: grid; place-items: center; flex: 0 0 30px; width: 30px; height: 30px; border: 1px solid var(--line); border-radius: 9px; background: var(--panel-2); color: var(--accent-2); font-size: 0.76rem; font-weight: 800; }
  .command-center-option-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.9rem; }
  .command-center-option-enter { color: var(--muted); font-size: 0.7rem; opacity: 0; transition: opacity 120ms ease; }
  .command-center-option[aria-selected="true"] .command-center-option-enter { opacity: 1; }
  .command-center-empty { padding: 26px 16px; color: var(--muted); font-size: 0.88rem; text-align: center; }
  .command-center-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 16px 12px; border-top: 1px solid var(--line); color: var(--muted); font-size: 0.68rem; line-height: 1.4; }
  @media (max-width: 820px) {
    .top-actions .pill-btn#commandCenterBtn { display: inline-flex; order: -2; flex-shrink: 0; }
    .command-center-kbd { display: none; }
  }
  @media (max-width: 640px) {
    dialog.command-center-dialog { width: calc(100vw - 16px); max-height: 84vh; margin: 6vh auto auto; border-radius: 18px; }
    .command-center-header { padding: 13px 14px 9px; }
    .command-center-search { padding: 10px 14px; }
    .command-center-option { padding: 10px 8px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .command-center-option-enter { transition: none; }
  }
`;

export function normalizeSearchText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function searchItems(items, rawQuery) {
  const query = normalizeSearchText(rawQuery);
  if (!query) return items.slice();
  const tokens = query.split(" ").filter(Boolean);
  return items
    .map((item, index) => {
      const label = item.normalizedLabel || normalizeSearchText(item.label);
      const haystack = item.normalizedSearch || normalizeSearchText([item.label, ...(item.keywords || [])].join(" "));
      if (!tokens.every((token) => haystack.includes(token))) return null;
      let score = 3;
      if (label === query) score = 0;
      else if (label.startsWith(query)) score = 1;
      else if (label.includes(query)) score = 2;
      return { item, score, index };
    })
    .filter(Boolean)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.item);
}

let ui = null;
let activeIndex = -1;
let visibleItems = [];

function cleanLabel(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .trim();
}

function labelForElement(element) {
  if (!element) return "";
  if (element.classList?.contains("side-action")) {
    const spans = element.querySelectorAll("span");
    if (spans.length > 1) return cleanLabel(spans[spans.length - 1].textContent);
  }
  return cleanLabel(element.textContent) || cleanLabel(element.getAttribute("aria-label"));
}

function languageCode() {
  const language = String(document.documentElement.lang || "en").toLowerCase().split("-")[0];
  return Object.hasOwn(COPY, language) ? language : "en";
}

function copyFor(language) {
  return COPY[language] || COPY.en;
}

function shortcutHint() {
  const platform = String(navigator.userAgentData?.platform || navigator.platform || "");
  return /mac|iphone|ipad|ipod/i.test(platform) ? "⌘K" : "Ctrl K";
}

function loadRecentIds() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id) => typeof id === "string"))].slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

function saveRecentId(id) {
  try {
    const next = [id, ...loadRecentIds().filter((entry) => entry !== id)].slice(0, MAX_RECENT);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {}
}

function promptElement() {
  const prompt = document.getElementById("promptInput");
  if (!prompt || prompt.disabled || prompt.getClientRects().length === 0) return null;
  return prompt;
}

function askAi(query) {
  const prompt = promptElement();
  if (!prompt) return;
  const current = prompt.value.trim();
  const nextRaw = current ? `${current}\n${query}` : query;
  const limit = prompt.maxLength > 0 ? prompt.maxLength : 12000;
  const next = nextRaw.slice(0, limit);
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
  if (setter) setter.call(prompt, next);
  else prompt.value = next;
  prompt.dispatchEvent(new Event("input", {bubbles: true}));
  prompt.focus();
  try {
    prompt.setSelectionRange(next.length, next.length);
  } catch {}
  prompt.scrollIntoView({block: "nearest"});
}

function resolveItems() {
  const items = [];
  for (const definition of COMMAND_DEFINITIONS) {
    const element = document.querySelector(definition.target);
    if (!element || element.hidden || element.disabled || element.getAttribute("aria-disabled") === "true") continue;
    const label = labelForElement(element) || definition.id.replaceAll("-", " ");
    items.push({
      id: definition.id,
      label,
      icon: definition.icon || "•",
      keywords: definition.keywords || [],
      normalizedLabel: normalizeSearchText(label),
      normalizedSearch: normalizeSearchText([label, definition.id, ...(definition.keywords || [])].join(" ")),
      element
    });
  }
  return items;
}

function applyCopy(language) {
  if (!ui) return;
  const copy = copyFor(language);
  ui.title.textContent = copy.title;
  ui.input.placeholder = copy.placeholder;
  ui.input.setAttribute("aria-label", copy.placeholder);
  ui.empty.textContent = copy.empty;
  ui.hint.textContent = copy.hint;
  ui.closeButton.setAttribute("aria-label", copy.close);
  if (ui.triggerLabel) ui.triggerLabel.textContent = copy.search;
  const shortcut = shortcutHint();
  if (ui.triggerKbd) ui.triggerKbd.textContent = shortcut;
  ui.trigger.setAttribute("aria-label", copy.open);
  ui.trigger.title = `${copy.open} (${shortcut})`;
}

function setActive(index) {
  const options = [...ui.list.querySelectorAll(".command-center-option")];
  if (!options.length) {
    activeIndex = -1;
    ui.input.removeAttribute("aria-activedescendant");
    return;
  }
  activeIndex = ((index % options.length) + options.length) % options.length;
  options.forEach((option, optionIndex) => {
    option.setAttribute("aria-selected", optionIndex === activeIndex ? "true" : "false");
  });
  const active = options[activeIndex];
  ui.input.setAttribute("aria-activedescendant", active.id);
  active.scrollIntoView({block: "nearest"});
}

function optionElement(item) {
  const option = document.createElement("div");
  option.className = "command-center-option";
  option.id = `commandCenterOption-${item.id}`;
  option.dataset.commandId = item.id;
  option.setAttribute("role", "option");
  option.setAttribute("aria-selected", "false");

  const icon = document.createElement("span");
  icon.className = "command-center-option-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = item.icon;

  const name = document.createElement("span");
  name.className = "command-center-option-name";
  name.textContent = item.label;

  const enter = document.createElement("span");
  enter.className = "command-center-option-enter";
  enter.setAttribute("aria-hidden", "true");
  enter.textContent = "↵";

  option.append(icon, name, enter);
  return option;
}

function render() {
  if (!ui) return;
  const copy = copyFor(languageCode());
  const query = normalizeSearchText(ui.input.value);
  const rawQuery = ui.input.value.trim();
  const items = resolveItems();
  const fragment = document.createDocumentFragment();
  visibleItems = [];

  function appendOptions(list) {
    for (const item of list) {
      visibleItems.push(item);
      fragment.append(optionElement(item));
    }
  }

  if (query) {
    appendOptions(searchItems(items, query));
    if (promptElement()) {
      const preview = rawQuery.length > 80 ? `${rawQuery.slice(0, 77)}…` : rawQuery;
      appendOptions([{
        id: "ask-ai",
        label: `${copy.ask}: “${preview}”`,
        icon: "✦",
        run: () => askAi(rawQuery)
      }]);
    }
  } else {
    const recentIds = loadRecentIds();
    const recentItems = recentIds
      .map((id) => items.find((item) => item.id === id))
      .filter(Boolean);
    if (recentItems.length) {
      const heading = document.createElement("div");
      heading.className = "command-center-group";
      heading.id = "commandCenterRecentLabel";
      heading.setAttribute("role", "presentation");
      heading.textContent = copy.recent;
      fragment.append(heading);
      appendOptions(recentItems);
    }
    const recentSet = new Set(recentItems.map((item) => item.id));
    appendOptions(items.filter((item) => !recentSet.has(item.id)));
  }

  ui.list.replaceChildren(fragment);
  const hasItems = visibleItems.length > 0;
  ui.list.hidden = !hasItems;
  ui.empty.hidden = hasItems;
  ui.list.scrollTop = 0;
  ui.input.setAttribute("aria-expanded", String(hasItems));
  if (hasItems) setActive(0);
  else {
    activeIndex = -1;
    ui.input.removeAttribute("aria-activedescendant");
  }
}

function runCommand(item) {
  if (!item) return;
  if (typeof item.run === "function") {
    if (ui.dialog.open) ui.dialog.close();
    window.setTimeout(item.run, 0);
    return;
  }
  saveRecentId(item.id);
  const target = item.element;
  if (ui.dialog.open) ui.dialog.close();
  window.setTimeout(() => {
    try {
      target?.click();
    } catch {}
  }, 0);
}

function openCommandCenter() {
  if (!ui) return;
  if (ui.dialog.open) {
    ui.input.focus();
    return;
  }
  if (document.querySelector("dialog[open]:not(#commandCenterDialog)")) return;
  applyCopy(languageCode());
  ui.input.value = "";
  ui.dialog.showModal();
  ui.trigger.setAttribute("aria-expanded", "true");
  render();
  ui.input.focus();
}

function closeCommandCenter() {
  if (ui?.dialog.open) ui.dialog.close();
}

function createUi() {
  const style = document.createElement("style");
  style.id = "commandCenterStyles";
  style.textContent = CSS;
  document.head.append(style);

  const dialog = document.createElement("dialog");
  dialog.id = "commandCenterDialog";
  dialog.className = "command-center-dialog";
  dialog.setAttribute("aria-labelledby", "commandCenterTitle");
  dialog.innerHTML = `
    <div class="command-center-header">
      <h2 class="command-center-title" id="commandCenterTitle"></h2>
      <button class="command-center-close" id="commandCenterClose" type="button">×</button>
    </div>
    <div class="command-center-search">
      <svg class="command-center-trigger-icon command-center-search-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.5-3.5"></path></svg>
      <input id="commandCenterInput" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="commandCenterList" autocomplete="off" autocapitalize="off" spellcheck="false">
    </div>
    <div class="command-center-list" id="commandCenterList" role="listbox" aria-labelledby="commandCenterTitle"></div>
    <div class="command-center-empty" id="commandCenterEmpty" role="status" hidden></div>
    <div class="command-center-footer"><span id="commandCenterHint"></span></div>
  `;
  document.body.append(dialog);

  const trigger = document.getElementById("commandCenterBtn");
  const refs = {
    dialog,
    title: dialog.querySelector("#commandCenterTitle"),
    closeButton: dialog.querySelector("#commandCenterClose"),
    input: dialog.querySelector("#commandCenterInput"),
    list: dialog.querySelector("#commandCenterList"),
    empty: dialog.querySelector("#commandCenterEmpty"),
    hint: dialog.querySelector("#commandCenterHint"),
    trigger,
    triggerLabel: trigger.querySelector(".command-center-trigger-label"),
    triggerKbd: trigger.querySelector(".command-center-kbd")
  };

  trigger.addEventListener("click", (event) => {
    event.preventDefault();
    openCommandCenter();
  });
  refs.closeButton.addEventListener("click", closeCommandCenter);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeCommandCenter();
  });
  dialog.addEventListener("close", () => {
    refs.input.value = "";
    refs.input.removeAttribute("aria-activedescendant");
    trigger.setAttribute("aria-expanded", "false");
    visibleItems = [];
    activeIndex = -1;
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    if (!event.shiftKey && document.activeElement === refs.closeButton) {
      event.preventDefault();
      refs.input.focus();
    } else if (event.shiftKey && document.activeElement === refs.input) {
      event.preventDefault();
      refs.closeButton.focus();
    }
  });
  refs.input.addEventListener("input", render);
  refs.input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (!visibleItems.length) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeCommandCenter();
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive(activeIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive(activeIndex - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActive(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActive(visibleItems.length - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      runCommand(visibleItems[activeIndex]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeCommandCenter();
    }
  });
  refs.list.addEventListener("click", (event) => {
    const option = event.target.closest?.(".command-center-option");
    if (!option) return;
    const item = visibleItems.find((entry) => entry.id === option.dataset.commandId);
    if (item) runCommand(item);
  });
  refs.list.addEventListener("pointermove", (event) => {
    const option = event.target.closest?.(".command-center-option");
    if (!option) return;
    const index = visibleItems.findIndex((entry) => entry.id === option.dataset.commandId);
    if (index >= 0 && index !== activeIndex) setActive(index);
  });

  ui = refs;
  return refs;
}

function initCommandCenter() {
  if (ui) return;
  const trigger = document.getElementById("commandCenterBtn");
  if (!trigger) return;
  createUi();
  applyCopy(languageCode());
  document.addEventListener("keydown", (event) => {
    if (event.isComposing || event.repeat) return;
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    if (String(event.key).toLowerCase() !== "k" && event.code !== "KeyK") return;
    if (document.querySelector("dialog[open]:not(#commandCenterDialog)")) return;
    event.preventDefault();
    openCommandCenter();
  }, true);
  window.addEventListener("jamddmaj:languagechange", (event) => {
    const language = String(event?.detail?.language || document.documentElement.lang || "en").toLowerCase().split("-")[0];
    applyCopy(COPY[language] ? language : "en");
    if (ui.dialog.open) render();
  });
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initCommandCenter, {once: true});
  else initCommandCenter();
}
