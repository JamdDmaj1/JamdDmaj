// JamdDmaj reversible agent: safe settings changes with a preview,
// explicit confirmation, an undoable receipt and a local change history.
//
// This module is pure data and parsing. The app remains the only code with
// access to its settings object, DOM and persistence. Only the allowlisted,
// reversible settings below can be changed by the local agent layer.

const AGENT_ACTION_VERSION = 1;

export function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function list(value) {
  return (Array.isArray(value) ? value : []).map(normalizeText).filter(Boolean);
}

const BOOLEAN_TRUE_ALIASES = [
  "on", "enabled", "enable", "true", "encendido", "encendida", "activado",
  "activada", "habilitado", "habilitada", "verdadero", "cierto"
];
const BOOLEAN_FALSE_ALIASES = [
  "off", "disabled", "disable", "false", "apagado", "apagada", "desactivado",
  "desactivada", "deshabilitado", "deshabilitada", "falso"
];

const SPEC_DEFINITIONS = [
  {
    key: "autoSpeak", inputId: "autoSpeakInput", type: "boolean", defaultValue: false,
    labelEn: "Voice mode", labelEs: "Modo de voz",
    aliasesEn: ["voice mode", "voice", "voice conversation", "auto speak", "autospeak", "read aloud", "read replies aloud", "spoken replies"],
    aliasesEs: ["modo de voz", "modo voz", "voz", "conversacion por voz", "dictado por voz", "dictado", "microfono", "micro", "leer respuestas en voz alta", "leer en voz alta", "voz hablada"]
  },
  {
    key: "voiceStreaming", inputId: "voiceStreamingInput", type: "boolean", defaultValue: true,
    labelEn: "Immediate voice", labelEs: "Voz inmediata",
    aliasesEn: ["immediate voice", "voice streaming", "streaming voice", "stream voice answers", "speak while writing"],
    aliasesEs: ["voz inmediata", "streaming de voz", "voz en streaming", "respuesta inmediata de voz", "respuestas mientras se escriben", "hablar mientras escribe"]
  },
  {
    key: "voiceBargeIn", inputId: "voiceBargeInInput", type: "boolean", defaultValue: true,
    labelEn: "Hands-free interruption", labelEs: "Interrupción manos libres",
    aliasesEn: ["hands-free interruption", "handsfree interruption", "hands free interruption", "barge in", "barge-in", "hands free barge in", "voice interruption"],
    aliasesEs: ["interrupcion manos libres", "interrupciones manos libres", "manos libres", "interrupcion por voz", "interrumpir por voz", "interrupcion manos libres por voz"]
  },
  {
    key: "voiceWakeRequired", inputId: "voiceWakeInput", type: "boolean", defaultValue: true,
    labelEn: "Noise protection", labelEs: "Protección de ruido",
    aliasesEn: ["noise protection", "noise filter", "noise protection mode", "wake phrase", "wake word", "wake word required", "voice wake phrase", "wake protection"],
    aliasesEs: ["proteccion de ruido", "proteccion contra ruido", "proteccion del ruido", "proteccion de ruido de fondo", "filtro de ruido", "palabra clave", "palabra de activacion", "frase de activacion", "activacion por voz", "proteccion de activacion", "hey assistant"]
  },
  {
    key: "compact", inputId: "compactInput", type: "boolean", defaultValue: false,
    labelEn: "Compact chat layout", labelEs: "Diseño de chat compacto",
    aliasesEn: ["compact chat", "compact chat layout", "compact layout", "compact mode", "compact interface"],
    aliasesEs: ["chat compacto", "diseno compacto", "diseno de chat compacto", "modo compacto", "vista compacta", "interfaz compacta", "layout compacto"]
  },
  {
    key: "animations", inputId: "animationsInput", type: "boolean", defaultValue: true,
    labelEn: "Interface animations", labelEs: "Animaciones de la interfaz",
    aliasesEn: ["animations", "interface animations", "ui animations", "animation"],
    aliasesEs: ["animaciones", "animaciones de la interfaz", "animaciones de interfaz", "animacion de la interfaz"]
  },
  {
    key: "voiceName", inputId: "voiceInput", type: "enum", defaultValue: "jamd:ava",
    labelEn: "Voice", labelEs: "Voz",
    aliasesEn: ["voice", "neural voice", "ai voice", "voice persona", "voice name", "voice of the assistant"],
    aliasesEs: ["voz", "voz neural", "voz de la ia", "voz del asistente", "voz de la asistente", "nombre de la voz", "voz para respuestas"],
    values: [
      { value: "jamd:ava", labelEn: "Ava", labelEs: "Ava", aliases: ["ava"] },
      { value: "jamd:andrew", labelEn: "Andrew", labelEs: "Andrew", aliases: ["andrew", "andres"] },
      { value: "jamd:emma", labelEn: "Emma", labelEs: "Emma", aliases: ["emma", "ema"] },
      { value: "jamd:brian", labelEn: "Brian", labelEs: "Brian", aliases: ["brian", "bryan"] },
      { value: "__system__", labelEn: "System default", labelEs: "Voz del sistema", aliasesEn: ["system default", "default voice", "system voice", "system"], aliasesEs: ["voz del sistema", "voz predeterminada", "voz por defecto", "sistema", "predeterminada"] }
    ]
  },
  {
    key: "voiceStyle", inputId: "voiceStyleInput", type: "enum", defaultValue: "natural",
    labelEn: "Voice style", labelEs: "Estilo de voz",
    aliasesEn: ["voice style", "style of voice", "voice tone", "tone of voice", "voice"],
    aliasesEs: ["estilo de voz", "estilo de la voz", "tono de voz", "voz"],
    values: [
      { value: "natural", labelEn: "Natural", labelEs: "Natural", aliases: ["natural", "normal", "neutra", "neutro"] },
      { value: "calm", labelEn: "Calm", labelEs: "Calma", aliases: ["calm", "calma", "calmado", "calmada", "sereno", "serena", "tranquila", "tranquilo", "suave", "relajada", "relajado"] },
      { value: "energetic", labelEn: "Energetic", labelEs: "Enérgica", aliases: ["energetic", "energetico", "energetica", "energico", "energica", "viva", "vivo", "alegre", "activa", "activo"] },
      { value: "deep", labelEn: "Deep", labelEs: "Profunda", aliases: ["deep", "profundo", "profunda", "grave", "baja"] },
      { value: "fast", labelEn: "Fast", labelEs: "Rápida", aliases: ["fast", "rapido", "rapida", "veloz", "rapidamente"] }
    ]
  },
  {
    key: "speechLanguage", inputId: "speechLanguageInput", type: "enum", defaultValue: "auto",
    labelEn: "Voice language", labelEs: "Idioma de voz",
    aliasesEn: ["voice language", "spoken language", "speech language", "language of the voice", "voice speech language", "speech recognition language"],
    aliasesEs: ["idioma de voz", "idioma de la voz", "idioma para la voz", "idioma del asistente", "idioma hablado", "idioma de las respuestas habladas", "idioma del reconocimiento de voz"],
    values: [
      { value: "auto", labelEn: "Auto (browser)", labelEs: "Automático (navegador)", aliasesEn: ["auto", "automatic", "browser", "auto browser", "automatic browser"], aliasesEs: ["auto", "automatico", "automatica", "navegador", "el navegador", "del navegador", "deteccion automatica"] },
      { value: "en-US", labelEn: "English", labelEs: "Inglés", aliasesEn: ["english"], aliasesEs: ["ingles", "inglés"] },
      { value: "es-ES", labelEn: "Spanish", labelEs: "Español", aliasesEn: ["spanish", "castilian"], aliasesEs: ["espanol", "español", "castellano"] },
      { value: "fr-FR", labelEn: "French", labelEs: "Francés", aliasesEn: ["french"], aliasesEs: ["frances", "francés"] },
      { value: "de-DE", labelEn: "German", labelEs: "Alemán", aliasesEn: ["german"], aliasesEs: ["aleman", "alemán"] },
      { value: "pt-BR", labelEn: "Portuguese", labelEs: "Portugués", aliasesEn: ["portuguese"], aliasesEs: ["portugues", "portugués"] },
      { value: "it-IT", labelEn: "Italian", labelEs: "Italiano", aliasesEn: ["italian"], aliasesEs: ["italiano"] },
      { value: "ja-JP", labelEn: "Japanese", labelEs: "Japonés", aliasesEn: ["japanese"], aliasesEs: ["japones", "japonés"] },
      { value: "ko-KR", labelEn: "Korean", labelEs: "Coreano", aliasesEn: ["korean"], aliasesEs: ["coreano"] },
      { value: "zh-CN", labelEn: "Chinese", labelEs: "Chino", aliasesEn: ["chinese", "mandarin"], aliasesEs: ["chino", "mandarin"] },
      { value: "ar-SA", labelEn: "Arabic", labelEs: "Árabe", aliasesEn: ["arabic"], aliasesEs: ["arabe", "árabe"] },
      { value: "hi-IN", labelEn: "Hindi", labelEs: "Hindi", aliasesEn: ["hindi"], aliasesEs: ["hindi"] }
    ]
  },
  {
    key: "responseLength", inputId: "responseLengthInput", type: "enum", defaultValue: "balanced",
    labelEn: "Response length", labelEs: "Longitud de respuesta",
    aliasesEn: ["response length", "answer length", "response detail", "detail level", "response style", "answer style", "responses", "response", "answers"],
    aliasesEs: ["longitud de respuesta", "longitud de las respuestas", "longitud", "profundidad de respuesta", "nivel de detalle", "respuestas", "respuesta", "respuestas de la ia", "estilo de respuesta"],
    values: [
      { value: "concise", labelEn: "Concise", labelEs: "Conciso", aliases: ["concise", "short", "brief", "fast", "corta", "cortas", "corto", "cortos", "conciso", "concisa", "concisas", "concisos", "breve", "breves", "rapido", "rapida", "mas corta", "mas cortas", "mas corto", "mas cortos", "mas concisa", "mas concisas", "mas conciso", "mas concisos", "mas breves"] },
      { value: "balanced", labelEn: "Balanced", labelEs: "Equilibrado", aliases: ["balanced", "normal", "medium", "equilibrado", "equilibrada", "balanceado", "balanceada", "medias", "medio", "intermedio", "intermedia", "mas equilibrada", "mas equilibradas", "mas balanceada", "mas balanceadas"] },
      { value: "detailed", labelEn: "Detailed", labelEs: "Detallado", aliases: ["detailed", "long", "deep", "detallado", "detallada", "detalladas", "detallados", "largo", "larga", "largos", "largas", "profundo", "profunda", "profundas", "a fondo", "mas detallada", "mas detalladas", "mas detallado", "mas detallados", "mas larga", "mas largas", "mas largo", "mas largos", "mas profundas", "mas profundos"] }
    ]
  },
  {
    key: "creativity", inputId: "creativityInput", type: "enum", defaultValue: "balanced",
    labelEn: "Creativity", labelEs: "Creatividad",
    aliasesEn: ["creativity", "creativity level"],
    aliasesEs: ["creatividad", "nivel de creatividad"],
    values: [
      { value: "precise", labelEn: "More precise", labelEs: "Más precisa", aliases: ["precise", "more precise", "precisa", "preciso", "exacta", "exacto", "menos creativa", "menos creativo", "poco creativa", "poco creativo"] },
      { value: "balanced", labelEn: "Balanced", labelEs: "Equilibrada", aliases: ["balanced", "balanceada", "balanceado", "equilibrada", "equilibrado", "normal", "media"] },
      { value: "creative", labelEn: "More creative", labelEs: "Más creativa", aliases: ["creative", "more creative", "creativa", "creativo", "mas creativa", "mas creativo", "creativas", "creativos"] }
    ]
  },
  {
    key: "personality", inputId: "personalityInput", type: "enum", defaultValue: "direct",
    labelEn: "AI personality", labelEs: "Personalidad de la IA",
    aliasesEn: ["ai personality", "personality", "assistant tone", "ai tone"],
    aliasesEs: ["personalidad de la ia", "personalidad", "tono de la ia", "estilo de la ia"],
    values: [
      { value: "balanced", labelEn: "Balanced", labelEs: "Equilibrada", aliases: ["balanced", "equilibrada", "equilibrado", "balanceada", "balanceado", "normal", "neutra", "neutro"] },
      { value: "direct", labelEn: "Direct and candid", labelEs: "Directa y franca", aliases: ["direct", "direct and candid", "directa", "directo", "candida", "candido", "franca", "franco", "directa y franca"] },
      { value: "teacher", labelEn: "Patient teacher", labelEs: "Profesor paciente", aliases: ["teacher", "patient teacher", "profesor", "profesora", "maestra", "maestro", "paciente", "docente", "profesor paciente", "profesora paciente", "maestra paciente", "maestro paciente"] },
      { value: "expert", labelEn: "Technical expert", labelEs: "Experta técnica", aliases: ["expert", "technical expert", "experta", "experto", "tecnica", "tecnico", "experta tecnica", "experto tecnico", "tecnica experta", "tecnico experto"] },
      { value: "creative", labelEn: "Creative partner", labelEs: "Compañera creativa", aliases: ["creative partner", "creative", "creativa", "creativo", "socia creativa", "socio creativo"] },
      { value: "coach", labelEn: "Motivating coach", labelEs: "Entrenadora motivadora", aliases: ["coach", "motivating coach", "entrenador", "entrenadora", "motivadora", "motivador", "motivacional", "entrenadora motivadora", "entrenador motivador"] }
    ]
  },
  {
    key: "themeMode", inputId: "themeModeInput", type: "enum", defaultValue: "system",
    labelEn: "Theme", labelEs: "Tema",
    aliasesEn: ["theme", "color scheme", "appearance", "interface mode", "mode"],
    aliasesEs: ["tema", "tema de la interfaz", "esquema de color", "apariencia", "modo de apariencia", "modo", "tema visual"],
    values: [
      { value: "system", labelEn: "Follow device", labelEs: "Seguir al dispositivo", aliases: ["system", "auto", "automatic", "follow device", "device", "system theme", "sistema", "automatico", "automatica", "seguir al dispositivo", "segun el dispositivo", "modo del sistema", "modo sistema", "modo automatico", "tema automatico", "tema del sistema"] },
      { value: "dark", labelEn: "Dark", labelEs: "Oscuro", aliases: ["dark", "dark mode", "dark theme", "modo oscuro", "tema oscuro", "oscuro", "oscura", "modo nocturno", "tema nocturno"] },
      { value: "light", labelEn: "Light", labelEs: "Claro", aliases: ["light", "light mode", "light theme", "modo claro", "tema claro", "claro", "clara"] }
    ]
  },
  {
    key: "background", inputId: "backgroundInput", type: "enum", defaultValue: "glow",
    labelEn: "Background", labelEs: "Fondo",
    aliasesEn: ["background", "interface background", "background style", "wallpaper"],
    aliasesEs: ["fondo", "fondo de la interfaz", "estilo de fondo", "tapiz"],
    values: [
      { value: "glow", labelEn: "Glow", labelEs: "Resplandor", aliases: ["glow", "resplandor", "brillo", "luminoso", "degradado"] },
      { value: "soft", labelEn: "Soft color", labelEs: "Color suave", aliases: ["soft", "soft color", "color suave", "suave", "pastel"] },
      { value: "flat", labelEn: "Minimal", labelEs: "Minimalista", aliases: ["flat", "minimal", "minimalista", "plano", "liso", "simple"] }
    ]
  },
  {
    key: "font", inputId: "fontInput", type: "enum", defaultValue: "system",
    labelEn: "Interface font", labelEs: "Fuente de la interfaz",
    aliasesEn: ["interface font", "font", "typeface", "interface typeface"],
    aliasesEs: ["fuente de la interfaz", "fuente", "tipo de letra", "letra de la interfaz", "tipografia"],
    values: [
      { value: "system", labelEn: "System", labelEs: "Sistema", aliases: ["system", "sistema", "predeterminada", "default"] },
      { value: "modern", labelEn: "Modern", labelEs: "Moderna", aliases: ["modern", "moderna", "moderno"] },
      { value: "rounded", labelEn: "Rounded", labelEs: "Redondeada", aliases: ["rounded", "round", "redondeada", "redondeado", "redonda"] },
      { value: "mono", labelEn: "Monospace", labelEs: "Monoespaciada", aliases: ["mono", "monospace", "monoespaciada", "monoespaciado", "codigo"] }
    ]
  }
];

const SHORTCUT_DEFINITIONS = [
  { key: "themeMode", value: "dark", aliasesEn: ["dark mode", "dark theme", "nocturnal mode"], aliasesEs: ["modo oscuro", "tema oscuro", "modo nocturno", "tema nocturno"] },
  { key: "themeMode", value: "light", aliasesEn: ["light mode", "light theme"], aliasesEs: ["modo claro", "tema claro"] },
  { key: "themeMode", value: "system", aliasesEn: ["system theme", "follow device theme", "automatic theme", "auto theme"], aliasesEs: ["modo automatico", "modo del sistema", "modo sistema", "tema automatico", "tema del sistema", "seguir al dispositivo"] },
  { key: "responseLength", value: "concise", aliasesEn: ["short answers", "concise answers", "brief answers"], aliasesEs: ["respuestas cortas", "respuestas concisas", "respuestas breves"] },
  { key: "responseLength", value: "balanced", aliasesEn: ["balanced answers"], aliasesEs: ["respuestas equilibradas", "respuestas balanceadas"] },
  { key: "responseLength", value: "detailed", aliasesEn: ["detailed answers", "long answers", "deep research answers"], aliasesEs: ["respuestas detalladas", "respuestas largas", "respuestas profundas"] },
  { key: "compact", value: true, aliasesEn: ["compact mode", "compact layout"], aliasesEs: ["modo compacto", "vista compacta"] },
  { key: "voiceWakeRequired", value: true, aliasesEn: ["wake word mode", "noise protection mode"], aliasesEs: ["modo proteccion de ruido"] },
  { key: "font", value: "system", aliasesEn: ["system font"] },
  { key: "font", value: "modern", aliasesEn: ["modern font"] },
  { key: "font", value: "rounded", aliasesEn: ["rounded font", "round font"] },
  { key: "font", value: "mono", aliasesEn: ["monospace font", "mono font"] },
  { key: "speechLanguage", value: "en-US", aliasesEn: ["voice in english", "speak english"], aliasesEs: ["voz en ingles", "voz en idioma ingles", "hablar en ingles"] },
  { key: "speechLanguage", value: "es-ES", aliasesEn: ["voice in spanish", "speak spanish"], aliasesEs: ["voz en espanol", "voz en idioma espanol", "hablar en espanol"] },
  { key: "speechLanguage", value: "fr-FR", aliasesEs: ["voz en frances"] },
  { key: "speechLanguage", value: "de-DE", aliasesEs: ["voz en aleman"] },
  { key: "speechLanguage", value: "pt-BR", aliasesEs: ["voz en portugues"] },
  { key: "speechLanguage", value: "it-IT", aliasesEs: ["voz en italiano"] },
  { key: "speechLanguage", value: "ja-JP", aliasesEs: ["voz en japones"] },
  { key: "speechLanguage", value: "ko-KR", aliasesEs: ["voz en coreano"] },
  { key: "speechLanguage", value: "zh-CN", aliasesEs: ["voz en chino"] }
];

const SHORTCUT_OFF_DEFINITIONS = [
  { key: "themeMode", value: "light", aliasesEn: ["dark mode", "dark theme"], aliasesEs: ["modo oscuro", "tema oscuro", "modo nocturno"] },
  { key: "themeMode", value: "dark", aliasesEn: ["light mode", "light theme"], aliasesEs: ["modo claro", "tema claro"] }
];

// Spanish and English command verbs, separated only to improve language detection.
const ON_VERBS_ES = [
  "activa", "activar", "activas", "actives", "active", "activemos", "activaras", "activara",
  "enciende", "encender", "enciendes", "enciendas", "prende", "prender", "prendas",
  "habilita", "habilitar", "habilites", "habilita"
];
const OFF_VERBS_ES = [
  "desactiva", "desactivar", "desactivas", "desactives", "desactive", "desactivaras", "desactivara",
  "apaga", "apagar", "apagas", "apagues", "deshabilita", "deshabilitar", "deshabilites",
  "quita", "quitar", "quitas", "quites", "quitaras", "quitara"
];
const SET_VERBS_ES = [
  "pon", "poner", "pones", "pongas", "ponme", "ponle", "ponlo", "ponla", "ponerle",
  "cambia", "cambiar", "cambias", "cambies", "cambie", "cambien", "cambiaras", "cambiara",
  "establece", "establecer", "establezcas", "fija", "fijar", "fijes", "selecciona", "seleccionar",
  "selecciones", "usa", "usar", "uses", "elige", "elegir", "elijas", "configura", "configurar",
  "configures", "ajusta", "ajustar", "ajustes", "deja", "dejar", "dejes", "coloca", "colocar", "coloca",
  "haz", "hazme"
];
const ON_VERBS_EN = ["turn on", "turns on", "switch on", "switches on", "enable", "enables", "activate", "activates", "start", "starts"];
const OFF_VERBS_EN = ["turn off", "turns off", "switch off", "switches off", "disable", "disables", "deactivate", "deactivates", "stop", "stops"];
const SET_VERBS_EN = ["set", "sets", "change", "changes", "put", "puts", "switch", "switches", "select", "selects", "use", "uses", "choose", "chooses", "configure", "configures", "adjust", "adjusts"];

const WRAPPERS_ES = [
  "por favor", "porfavor", "porfa", "por fa", "quiero que", "me gustaria que", "necesito que", "quisiera que",
  "te pido que", "me puedes", "me podrias", "me ayudas a", "me ayudas", "ayudame a", "ayuda a",
  "puedes ayudarme a", "me gustaria", "quisiera", "quiero", "necesito", "deseo", "puedes", "podrias",
  "disculpa", "perdona", "oye", "hola", "hey", "asistente", "asistente virtual", "me", "por favor"
];
const WRAPPERS_EN = [
  "please", "kindly", "can you", "could you", "would you", "will you", "can u", "i want you to",
  "i need you to", "i want to", "i need to", "i would like to", "i would like", "help me to",
  "help me", "hey assistant", "hey jamd", "assistant", "hello", "hi", "hey", "me"
];
const TRAILING_ES = ["por favor", "porfavor", "porfa", "por fa", "gracias", "ahora mismo", "ahora", "ya mismo", "ya", "ahorita", "para mi", "por mi"];
const TRAILING_EN = ["please", "thank you", "thanks", "right now", "now", "for me"];
const CONNECTORS = ["a", "al", "en", "in", "on", "de", "del", "to", "as", "of", "como", "igual a"];
const ARTICLES = ["el", "la", "los", "las", "un", "una", "unos", "unas", "mi", "mis", "tu", "tus", "su", "sus", "the", "my", "your", "our", "this", "that"];

const YES_PHRASES_ES = [
  "si", "si claro", "claro", "claro que si", "confirmo", "confirmar", "confirma", "confirmas",
  "aplica", "aplicar", "aplicalo", "aplicala", "aplica el cambio", "hazlo", "hazlo ya", "adelante",
  "de acuerdo", "ok", "okay", "vale", "correcto", "por supuesto", "si aplicalo", "si aplica",
  "si hazlo", "si por favor", "si aplica el cambio", "si confirmo", "si adelante"
];
const YES_PHRASES_EN = [
  "yes", "yep", "yeah", "sure", "sure thing", "confirm", "confirm it", "apply", "apply it", "apply the change",
  "do it", "go ahead", "proceed", "please do", "yes do it", "yes apply", "yes apply it", "ok", "okay"
];
const NO_PHRASES_ES = [
  "no", "no gracias", "no por ahora", "cancela", "cancelar", "cancelalo", "cancelala", "cancela el cambio",
  "olvidalo", "olvidala", "mejor no", "no lo hagas", "no apliques", "no aplicalo", "no aplicala", "descarta",
  "descartar", "descarta el cambio", "rechaza", "rechazar", "no confirmo"
];
const NO_PHRASES_EN = [
  "no", "no thanks", "not", "not now", "cancel", "cancel it", "cancel the change", "never mind", "nevermind",
  "forget it", "dont", "do not", "do not apply", "stop", "reject", "reject it", "no apply", "dont apply"
];
const UNDO_PHRASES_ES = [
  "deshaz", "deshacer", "deshazlo", "deshazla", "revertir", "revierte", "anula", "anular",
  "deshaz el ultimo cambio", "deshacer el ultimo cambio", "deshaz el cambio anterior", "deshaz lo ultimo",
  "deshaz el ultimo cambio de la ia", "deshaz el ultimo ajuste", "revertir el ultimo cambio",
  "revierte el ultimo cambio", "vuelve al estado anterior", "devuelve el ajuste anterior",
  "quita el ultimo cambio", "restaura el estado anterior", "deshace el ultimo cambio"
];
const UNDO_PHRASES_EN = [
  "undo", "undo it", "undo that", "undo the last change", "undo last change", "revert", "revert it",
  "revert that", "revert the last change", "revert last change", "rollback", "roll back", "roll back the last change",
  "restore previous state", "undo the last ai change", "reverse the last change"
];

const ACTIVITY_TARGETS_ES = [
  "actividad de la ia", "actividad", "historial de cambios de la ia", "historial de cambios", "historial de la ia",
  "cambios de la ia", "cambios del asistente", "registro de cambios de la ia", "registro de cambios",
  "historial de ajustes", "actividad del asistente"
];
const ACTIVITY_TARGETS_EN = [
  "ai activity", "ai changes", "ai change history", "ai changes history", "change history", "activity history",
  "ai action history", "ai history", "history of ai changes", "assistant changes"
];

function buildVerbList() {
  const map = new Map();
  const add = (words, kind) => {
    for (const raw of words) {
      const verb = normalizeText(raw);
      if (!verb) continue;
      const existing = map.get(verb);
      if (existing && existing !== kind) {
        throw new Error(`Ambiguous command verb: ${verb}`);
      }
      map.set(verb, kind);
    }
  };
  add(ON_VERBS_ES.concat(ON_VERBS_EN), "on");
  add(OFF_VERBS_ES.concat(OFF_VERBS_EN), "off");
  add(SET_VERBS_ES.concat(SET_VERBS_EN), "set");
  return [...map.entries()].map(([verb, kind]) => ({ verb, kind })).sort((a, b) => b.verb.length - a.verb.length || a.verb.localeCompare(b.verb));
}

const VERB_LIST = buildVerbList();

const SPECS = Object.create(null);
for (const definition of SPEC_DEFINITIONS) {
  const spec = { ...definition };
  spec.key = definition.key;
  spec.aliases = list((definition.aliasesEn || []).concat(definition.aliasesEs || []));
  if (spec.type === "enum") {
    spec.valueMap = Object.create(null);
    spec.values = (definition.values || []).map((value) => {
      const aliases = list((value.aliases || []).concat(value.aliasesEn || [], value.aliasesEs || []));
      for (const alias of aliases) spec.valueMap[alias] = value.value;
      return { ...value, aliases, aliasesEn: list(value.aliasesEn), aliasesEs: list(value.aliasesEs) };
    });
    spec.aliases.sort((a, b) => b.length - a.length || a.localeCompare(b));
    for (const value of spec.values) value.aliases.sort((a, b) => b.length - a.length || a.localeCompare(b));
  }
  SPECS[spec.key] = spec;
}
Object.freeze(SPEC_DEFINITIONS);

const SHORTCUTS = Object.create(null);
const SHORTCUTS_OFF = Object.create(null);
const SHORTCUT_LANGUAGE = Object.create(null);
for (const definition of SHORTCUT_DEFINITIONS) {
  for (const raw of (definition.aliasesEn || []).concat(definition.aliasesEs || [])) {
    const phrase = normalizeText(raw);
    if (!phrase) continue;
    SHORTCUTS[phrase] = { key: definition.key, value: definition.value };
    const language = (definition.aliasesEs || []).map(normalizeText).includes(phrase) ? "es" : "en";
    SHORTCUT_LANGUAGE[phrase] = language;
  }
}
for (const definition of SHORTCUT_OFF_DEFINITIONS) {
  for (const raw of (definition.aliasesEn || []).concat(definition.aliasesEs || [])) {
    const phrase = normalizeText(raw);
    if (phrase) SHORTCUTS_OFF[phrase] = { key: definition.key, value: definition.value };
  }
}

const ES_SIGNALS = new Set();
const EN_SIGNALS = new Set();
function addSignals(signals, value) {
  for (const token of normalizeText(value).split(" ").filter(Boolean)) signals.add(token);
}
for (const definition of SPEC_DEFINITIONS) {
  for (const alias of list(definition.aliasesEs)) addSignals(ES_SIGNALS, alias);
  for (const alias of list(definition.aliasesEn)) addSignals(EN_SIGNALS, alias);
  for (const value of definition.values || []) {
    for (const alias of list((value.aliases || []).concat(value.aliasesEs || []))) addSignals(ES_SIGNALS, alias);
    for (const alias of list(value.aliasesEn)) addSignals(EN_SIGNALS, alias);
  }
}
for (const word of ON_VERBS_ES.concat(OFF_VERBS_ES, SET_VERBS_ES, WRAPPERS_ES, TRAILING_ES, YES_PHRASES_ES, NO_PHRASES_ES, UNDO_PHRASES_ES, ACTIVITY_TARGETS_ES)) addSignals(ES_SIGNALS, word);
for (const word of ON_VERBS_EN.concat(OFF_VERBS_EN, SET_VERBS_EN, WRAPPERS_EN, TRAILING_EN, YES_PHRASES_EN, NO_PHRASES_EN, UNDO_PHRASES_EN, ACTIVITY_TARGETS_EN)) addSignals(EN_SIGNALS, word);
for (const definition of SHORTCUT_DEFINITIONS) {
  for (const alias of definition.aliasesEs || []) addSignals(ES_SIGNALS, alias);
  for (const alias of definition.aliasesEn || []) addSignals(EN_SIGNALS, alias);
}
for (const token of ["el", "la", "los", "las", "de", "en", "que", "por", "favor", "mi", "mis", "tu", "tus", "un", "una", "del", "al", "como", "esta", "esto", "quiero", "puedes", "podrias", "activa", "activar", "pon", "poner", "cambia", "cambiar", "desactiva", "desactivar", "apaga", "apagar", "quita", "quitar"]) ES_SIGNALS.add(token);
for (const token of ["the", "my", "your", "to", "of", "please", "want", "can", "could", "would", "turn", "on", "off", "set", "change", "put", "enable", "disable", "show", "what", "how", "is", "are", "do", "does", "now"]) EN_SIGNALS.add(token);
for (const token of ["no", "ok", "okay", "a", "me"]) { ES_SIGNALS.add(token); EN_SIGNALS.add(token); }
ES_SIGNALS.add("si");
EN_SIGNALS.add("yes");

function wordTokens(text) {
  return normalizeText(text).split(" ").filter(Boolean);
}

export function detectLanguage(text, fallback = "en") {
  const tokens = wordTokens(text);
  let es = 0;
  let en = 0;
  for (const token of tokens) {
    if (ES_SIGNALS.has(token)) es += 1;
    if (EN_SIGNALS.has(token)) en += 1;
  }
  if (es > en) return "es";
  if (en > es) return "en";
  return fallback === "es" ? "es" : "en";
}

function stripLeadingOne(text, words) {
  const tokens = text.split(" ").filter(Boolean);
  if (tokens.length > 1 && words.includes(tokens[0])) return tokens.slice(1).join(" ");
  return text;
}

function stripLeadingArticle(text) {
  return stripLeadingOne(text, ARTICLES);
}

function stripLeadingConnector(text) {
  return stripLeadingOne(text, CONNECTORS);
}

function cleanRawText(raw) {
  return normalizeText(raw);
}

function cleanCommandText(raw) {
  let text = cleanRawText(raw);
  const rawQuestion = /^\s*[¿?]/.test(String(raw || "")) || /\?\s*$/.test(String(raw || ""));
  let hadWrapper = false;
  const wrappers = WRAPPERS_ES.concat(WRAPPERS_EN).map(normalizeText).filter(Boolean).sort((a, b) => b.length - a.length);
  const trailing = TRAILING_ES.concat(TRAILING_EN).map(normalizeText).filter(Boolean).sort((a, b) => b.length - a.length);
  for (let pass = 0; pass < 12; pass += 1) {
    let changed = false;
    for (const ending of trailing) {
      if (text.length > ending.length && text.endsWith(` ${ending}`)) {
        text = text.slice(0, -(ending.length + 1)).trim();
        changed = true;
        break;
      }
    }
    if (changed) continue;
    for (const wrapper of wrappers) {
      if (text === wrapper) {
        text = "";
        hadWrapper = true;
        changed = true;
        break;
      }
      if (text.startsWith(`${wrapper} `)) {
        text = text.slice(wrapper.length + 1).trim();
        hadWrapper = true;
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
  return { text, hadWrapper, rawQuestion };
}

function takeVerb(text) {
  for (const item of VERB_LIST) {
    if (text === item.verb) return { kind: item.kind, rest: "" };
    if (text.startsWith(`${item.verb} `)) return { kind: item.kind, rest: text.slice(item.verb.length + 1).trim() };
  }
  return null;
}

function contentVariants(text) {
  const variants = new Set();
  const add = (value) => { if (value) variants.add(value); };
  add(text);
  const noArticle = stripLeadingArticle(text);
  add(noArticle);
  const noConnector = stripLeadingConnector(noArticle);
  add(noConnector);
  add(stripLeadingArticle(noConnector));
  return [...variants];
}

function valueMatches(spec, tail) {
  const values = new Set();
  const candidates = new Set([tail, stripLeadingArticle(tail)]);
  const first = tail.split(" ")[0];
  if (CONNECTORS.includes(first) && tail.length > first.length + 1) {
    const rest = tail.slice(first.length + 1).trim();
    candidates.add(rest);
    candidates.add(stripLeadingArticle(rest));
  }
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (spec.type === "boolean") {
      if (BOOLEAN_TRUE_ALIASES.includes(candidate)) values.add(true);
      if (BOOLEAN_FALSE_ALIASES.includes(candidate)) values.add(false);
    } else if (spec.valueMap[candidate] !== undefined) {
      values.add(spec.valueMap[candidate]);
    }
  }
  return [...values];
}

function collectCandidates(context) {
  const { text, hadWrapper, rawQuestion } = context;
  if (!text) return [];
  const results = [];
  const add = (key, value) => {
    if (!SPECS[key]) return;
    if (!results.some((item) => item.key === key && item.value === value)) results.push({ key, value });
  };

  const verb = takeVerb(text);
  if (!verb) {
    if (!rawQuestion || hadWrapper) {
      for (const variant of contentVariants(text)) {
        const shortcut = SHORTCUTS[variant];
        if (shortcut) add(shortcut.key, shortcut.value);
      }
    }
    return results;
  }
  if (!verb.rest) return results;

  for (const variant of contentVariants(verb.rest)) {
    if (verb.kind === "off") {
      const shortcut = SHORTCUTS_OFF[variant];
      if (shortcut) add(shortcut.key, shortcut.value);
    } else {
      const shortcut = SHORTCUTS[variant];
      if (shortcut) add(shortcut.key, shortcut.value);
    }
    for (const definition of SPEC_DEFINITIONS) {
      const spec = SPECS[definition.key];
      if (!spec) continue;
      if (spec.type === "boolean") {
        if (verb.kind === "on" && spec.aliases.includes(variant)) add(spec.key, true);
        if (verb.kind === "off" && spec.aliases.includes(variant)) add(spec.key, false);
        if (verb.kind === "set") {
          for (const alias of spec.aliases) {
            if (variant.length <= alias.length || !variant.startsWith(`${alias} `)) continue;
            const tail = variant.slice(alias.length + 1).trim();
            for (const matched of valueMatches(spec, tail)) add(spec.key, matched);
          }
        }
        continue;
      }
      if (verb.kind === "off") continue;
      for (const alias of spec.aliases) {
        if (variant.length <= alias.length || !variant.startsWith(`${alias} `)) continue;
        const tail = variant.slice(alias.length + 1).trim();
        for (const matched of valueMatches(spec, tail)) add(spec.key, matched);
      }
    }
  }
  return results;
}

function isCompatibleValue(spec, value) {
  if (spec.type === "boolean") return typeof value === "boolean";
  return spec.values.some((item) => item.value === value);
}

export function getSpec(key) {
  return SPECS[key] || null;
}

export function listSpecs() {
  return Object.freeze(SPEC_DEFINITIONS.map((definition) => SPECS[definition.key]));
}

export function readSettingValue(key, settings) {
  const spec = SPECS[key];
  if (!spec) return undefined;
  const raw = settings ? settings[key] : undefined;
  if (spec.type === "boolean") {
    if (key === "voiceWakeRequired") return raw !== false;
    return typeof raw === "boolean" ? raw : spec.defaultValue;
  }
  return typeof raw === "string" && spec.values.some((item) => item.value === raw) ? raw : spec.defaultValue;
}

export function resolveChangeCommand(text, options = {}) {
  const raw = String(text ?? "");
  if (!raw.trim()) return null;
  const fallbackLanguage = options.fallbackLanguage === "es" ? "es" : "en";
  const cleaned = cleanCommandText(raw);
  if (!cleaned.text) return null;
  const candidates = collectCandidates(cleaned);
  if (candidates.length !== 1) return null;
  const candidate = candidates[0];
  const spec = SPECS[candidate.key];
  if (!spec || !isCompatibleValue(spec, candidate.value)) return null;
  const settings = options.settings || {};
  const before = readSettingValue(candidate.key, settings);
  return {
    language: detectLanguage(raw, fallbackLanguage),
    key: candidate.key,
    value: candidate.value,
    before,
    same: before === candidate.value
  };
}

export function detectConfirmation(text, fallbackLanguage = "en") {
  const cleaned = cleanCommandText(text);
  if (!cleaned.text) return null;
  const normalizedYesEs = new Set(YES_PHRASES_ES.map(normalizeText));
  const normalizedYesEn = new Set(YES_PHRASES_EN.map(normalizeText));
  const normalizedNoEs = new Set(NO_PHRASES_ES.map(normalizeText));
  const normalizedNoEn = new Set(NO_PHRASES_EN.map(normalizeText));
  let kind = null;
  if (normalizedYesEs.has(cleaned.text) || normalizedYesEn.has(cleaned.text)) kind = "yes";
  if (normalizedNoEs.has(cleaned.text) || normalizedNoEn.has(cleaned.text)) kind = "no";
  if (!kind) {
    const yesWords = new Set(YES_PHRASES_ES.concat(YES_PHRASES_EN).flatMap((phrase) => normalizeText(phrase).split(" ")).filter(Boolean));
    const noWords = new Set(NO_PHRASES_ES.concat(NO_PHRASES_EN).flatMap((phrase) => normalizeText(phrase).split(" ")).filter(Boolean));
    const fillers = new Set(["por", "favor", "gracias", "please", "thanks", "thank", "you", "ahora", "ya", "mismo", "a", "el", "la", "los", "las", "de", "del", "cambio", "it"]);
    const tokens = cleaned.text.split(" ").filter(Boolean);
    const strongYes = new Set(["si", "yes", "sure", "yep", "yeah", "claro", "confirmo", "confirma", "confirmar", "confirm", "aplica", "aplicar", "apply", "aplicalo", "aplicala", "hazlo", "adelante", "go", "proceed", "ok", "okay", "vale", "acuerdo", "correcto", "supuesto", "do"]);
    const strongNo = new Set(["no", "cancela", "cancelar", "cancelalo", "cancelala", "cancel", "olvidalo", "olvidala", "descarta", "rechaza", "reject", "stop", "dont", "not", "nevermind", "never"]);
    if (tokens.length > 0 && tokens.length <= 8) {
      const hasNoWord = tokens.some((token) => strongNo.has(token));
      const allYes = tokens.every((token) => yesWords.has(token) || fillers.has(token));
      if (allYes && tokens.some((token) => strongYes.has(token)) && !hasNoWord) kind = "yes";
      const hasYesWord = tokens.some((token) => strongYes.has(token));
      const allNo = tokens.every((token) => noWords.has(token) || fillers.has(token) || strongNo.has(token));
      if (allNo && tokens.some((token) => strongNo.has(token)) && !hasYesWord) kind = "no";
    }
  }
  if (!kind) return null;
  return { kind, language: detectLanguage(text, fallbackLanguage === "es" ? "es" : "en") };
}

export function detectUndoCommand(text, fallbackLanguage = "en") {
  const cleaned = cleanCommandText(text);
  if (!cleaned.text) return null;
  const phrases = new Set(UNDO_PHRASES_ES.concat(UNDO_PHRASES_EN).map(normalizeText));
  if (!phrases.has(cleaned.text)) return null;
  return { language: detectLanguage(text, fallbackLanguage === "es" ? "es" : "en") };
}

export function detectActivityCommand(text, fallbackLanguage = "en") {
  const cleaned = cleanCommandText(text);
  if (!cleaned.text) return null;
  const viewVerbs = ["abre", "abrir", "abres", "abreme", "muestra", "mostrar", "muestrame", "mostrarme", "ensename", "ver", "open", "show", "view", "display", "see"];
  const optionalBits = ["me", "la", "el", "los", "las", "the", "un", "una", "una", "opcion", "opciones", "option", "pestana", "ventana", "panel", "menu", "de", "del", "de la", "de las", "de los", "a"];
  let targetText = cleaned.text;
  const tokens = targetText.split(" ");
  if (tokens.length && viewVerbs.includes(tokens[0])) targetText = tokens.slice(1).join(" ");
  else return null;
  // Remove optional filler words from the front while preserving the matched target phrase.
  const targets = ACTIVITY_TARGETS_ES.concat(ACTIVITY_TARGETS_EN).map(normalizeText);
  for (let i = 0; i < 8; i += 1) {
    if (targets.includes(targetText)) return { language: detectLanguage(text, fallbackLanguage === "es" ? "es" : "en") };
    const first = targetText.split(" ")[0];
    if (!first || !optionalBits.includes(first)) break;
    targetText = targetText.slice(first.length + 1).trim();
  }
  return null;
}

export function settingLabel(key, language = "en") {
  const spec = SPECS[key];
  if (!spec) return "";
  return language === "es" ? spec.labelEs : spec.labelEn;
}

export function valueLabel(key, value, language = "en") {
  const spec = SPECS[key];
  if (!spec) return String(value);
  if (spec.type === "boolean") {
    if (language === "es") return value ? "Sí" : "No";
    return value ? "On" : "Off";
  }
  const found = spec.values.find((item) => item.value === value);
  if (!found) return String(value);
  return language === "es" ? found.labelEs : found.labelEn;
}

export function describeChange(change, language = "en") {
  return `${settingLabel(change.key, language)}: ${valueLabel(change.key, change.before, language)} → ${valueLabel(change.key, change.after, language)}`;
}

export function buildAgentKnowledge() {
  const lines = [];
  lines.push("REVERSIBLE AGENT — SAFE SETTINGS CHANGES WITH RECEIPTS (verified capability in this build):");
  lines.push("- A separate local agent layer can propose changes to an allowlist of safe, reversible settings. The model itself does not directly change settings. The client parses explicit change commands in English and Spanish (e.g. 'activa la protección de ruido', 'pon el tema en oscuro', 'change the theme to dark') and shows a proposal card with the exact before → after values. Nothing changes until the user presses Apply or confirms with a clear yes.");
  lines.push("- Allowed settings and values:");
  for (const definition of SPEC_DEFINITIONS) {
    const spec = SPECS[definition.key];
    if (spec.type === "boolean") lines.push(`  • ${spec.labelEn} [${spec.key}]: on/off.`);
    else lines.push(`  • ${spec.labelEn} [${spec.key}]: ${spec.values.map((value) => `${value.value} (${value.labelEn})`).join("; ")}.`);
  }
  lines.push("- After applying, the user gets an undoable receipt. The AI changes history is in Settings → AI → AI changes history; the client can open it for 'show AI changes' / 'abre la actividad de la IA'. 'undo the last change' / 'deshaz el último cambio' is handled locally. Undo is refused if a value was changed since the receipt; it never overwrites newer changes.");
  lines.push("- This allowlist does NOT include paid live web search, paid image generation, model/API keys or model names, custom instructions, colors, sliders, avatars, memory entries, accounts, passwords, wallets, trading, signing, sending, authorization, backups, exports, deletions or any financial action. Those remain manual. Do not claim to change an unlisted setting or a value outside this allowlist, and do not invent checkboxes, prices or permissions.");
  lines.push("- The local client only proposes a change for a clear explicit command. Questions, ambiguous requests, negations and compound requests mixing unrelated actions are not auto-executed. If the user asks how to change something, explain the manual route instead.");
  return lines.join("\n");
}

export const AGENT_ACTION_SPECS = Object.freeze(SPEC_DEFINITIONS.map((definition) => definition.key));
export const AGENT_ACTION_VERSION_VALUE = AGENT_ACTION_VERSION;

const API = Object.freeze({
  AGENT_ACTION_VERSION,
  AGENT_ACTION_KEYS: AGENT_ACTION_SPECS,
  normalizeText,
  detectLanguage,
  resolveChangeCommand,
  detectConfirmation,
  detectUndoCommand,
  detectActivityCommand,
  readSettingValue,
  getSpec,
  listSpecs,
  settingLabel,
  valueLabel,
  describeChange,
  buildAgentKnowledge
});

export default API;

if (typeof window !== "undefined") {
  window.JamdAgentActions = API;
}
