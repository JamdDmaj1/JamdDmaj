import { redisRequest } from "./server.js";
import { auditPaperPerformance } from "./paper-performance-audit.js";
import { requireManualConfirmation, enqueueManualOrder } from "./manual-order-queue.js";
import { manualTradingReadiness } from "./manual-trading-readiness.js";
import { analyzeCandlesticks, candlestickDecision } from "../candlesticks.js";
import { buildSignalLevels, buildSignalEntry, FUTURES_SIGNAL_RULES } from "./futures-signal-rules.js";
export { buildSignalLevels, buildSignalEntry } from "./futures-signal-rules.js";

const STATUS_KEY = "jamd:pro:server:status";
const CONFIG_KEY = "jamd:pro:server:config";
const OPEN_KEY = "jamd:pro:server:open";
const HISTORY_KEY = "jamd:pro:server:history";
const MARKET_CAP_KEY = "jamd:pro:server:market-caps";
const PAPER_KEY = "jamd:pro:server:paper";
const EXECUTOR_STATUS_KEY = "jamd:pro:executor:status";
const EXECUTOR_TEST_KEY = "jamd:pro:executor:manual-test";
const CYCLE_LOCK_KEY = "jamd:pro:server:cycle-lock";
const TELEGRAM_DEDUP_PREFIX = "jamd:pro:telegram:sent";
const MAX_HISTORY = 360;
const SCAN_BATCH_SIZE = 30;
const MAX_DYNAMIC_ASSETS = 450;
const MIN_QUOTE_VOLUME = 3_000_000;
const MIN_VOLUME_RATIO = 0.7;
const DEFAULT_PROTECTION_TRIGGER_ROE = 4;
const DEFAULT_PROTECTION_LOCK_ROE = 2;
const PAPER_TP1_CLOSE_FRACTION = 0.7;
const PAPER_TP2_REMAINING_CLOSE_FRACTION = 0.5;
const PAPER_TP1_PROTECTION_ROE = 0;

function paperBreakEvenRoe(position) {
  const leverage = clamp(Number(position?.leverage) || 1, 1, 50);
  return roundMoney(leverage * 0.12);
}
const PAPER_MIN_REMAINING_FRACTION = 0.0001;
const MIN_SERVER_SCAN_INTERVAL_MS = 4.5 * 60 * 1000;
const MAX_SIGNAL_AGE_MS = 12 * 3600000;
const FETCH_TIMEOUT_MS = 7000;
const PAPER_MAX_REASONABLE_ROE = 300;
const LEARNING_MIN_SYMBOL_SAMPLES = 4;
const LEARNING_MIN_CATEGORY_SAMPLES = 8;
const LEARNING_MIN_SIDE_SAMPLES = 8;
const LEARNING_MIN_HOUR_SAMPLES = 6;
const LEARNING_COOLDOWN_HOURS = 24;
const LEARNING_RECENT_LOSS_LIMIT = 2;
const TELEGRAM_SIGNAL_MIN_SCORE = 12;
const BITGET_EXECUTION_MIN_SCORE = 12;
const BITGET_EXECUTION_MIN_ADX = 28;
const MIN_FRESH_ENTRY_SCORE = 11;

// App notifications keep being stored/returned; this flag only mutes Telegram.
export function telegramSignalsEnabled() {
  return String(process.env.TELEGRAM_SIGNALS_ENABLED ?? "true").trim().toLowerCase() !== "false";
}

export const PRO_ASSETS = [
  ["BTC", "Store of value"], ["ETH", "Smart contracts"], ["SOL", "Layer 1"],
  ["XRP", "Payments"], ["BNB", "Exchange ecosystem"], ["ADA", "Layer 1"],
  ["AVAX", "Layer 1"], ["DOGE", "Meme"], ["LINK", "Oracle"], ["SUI", "Layer 1"],
  ["NEAR", "Layer 1 / AI"], ["PEPE", "Meme"], ["INJ", "DeFi"], ["SEI", "Trading L1"],
  ["TIA", "Modular blockchain"], ["JUP", "DeFi"], ["WLD", "Identity / AI"],
  ["ONDO", "Real-world assets"], ["PENDLE", "Yield DeFi"], ["RENDER", "AI / compute"],
  ["FET", "AI"], ["HBAR", "Enterprise L1"], ["DOT", "Interoperability"],
  ["LTC", "Payments"], ["TRX", "Payments"], ["SHIB", "Meme"], ["ARB", "Layer 2"],
  ["OP", "Layer 2"], ["UNI", "DeFi"], ["AAVE", "Lending DeFi"], ["MKR", "Stablecoin DeFi"],
  ["WIF", "Meme"], ["BONK", "Meme"], ["FLOKI", "Meme"], ["TAO", "AI"],
  ["ICP", "Compute"], ["APT", "Layer 1"], ["FIL", "Storage"], ["ATOM", "Interoperability"],
  ["GRT", "Indexing"], ["RUNE", "Cross-chain DeFi"], ["ALGO", "Layer 1"], ["VET", "Enterprise"],
  ["IMX", "Gaming"], ["STX", "Bitcoin ecosystem"], ["ETC", "Proof of work"],
  ["ENA", "Stablecoin DeFi"], ["PYTH", "Oracle"], ["LDO", "Liquid staking"],
  ["CRV", "DeFi"], ["SAND", "Gaming"], ["MANA", "Gaming"], ["AXS", "Gaming"]
].map(([symbol, category]) => ({ symbol, pair: `${symbol}USDT`, category }));

const EXCLUDED_BASE_ASSETS = new Set([
  "USDC", "USDP", "TUSD", "FDUSD", "DAI", "USDE", "USD1", "BUSD", "AEUR", "EUR"
]);

const TOKENIZED_COMMODITIES = new Set(["XAU", "XAG", "PAXG", "GOLD", "SILVER", "COPPER", "WTIOIL"]);
const TOKENIZED_EQUITIES = new Set([
  "AAPL", "AMAT", "AMD", "AMZN", "ARM", "ASML", "AVGO", "BABA", "COIN", "CRCL", "CRWD", "CRWV", "CSCO", "DELL",
  "GOOGL", "HOOD", "IBM", "INTC", "IREN", "KLAC", "LLY", "META", "MRNA", "MRVL", "MSFT", "MSTR", "MU", "NBIS",
  "NET", "NFLX", "NVDA", "ORCL", "PANW", "PLTR", "QCOM", "QQQ", "SKHY", "SKHYNIX", "SNDK", "SPY", "SPCX", "TLT",
  "TSLA", "TSM", "TXN"
]);

const CATEGORY_GROUPS = [
  ["Community and meme coins", new Set(["DOGE", "SHIB", "PEPE", "BONK", "WIF", "FLOKI", "TURBO", "MEME", "BRETT", "POPCAT", "MEW", "PNUT", "MOG", "TRUMP", "FARTCOIN", "BOME", "DOGS", "NEIRO", "ACT", "GOAT", "FWOG", "PENGU", "CAT", "1000CAT", "BABYDOGE"])],
  ["AI, data and infrastructure", new Set(["FET", "RENDER", "TAO", "GRT", "FIL", "W", "ARKM", "WLD", "JASMY", "AIOZ", "AKT", "AR", "HYPE", "IO", "GRASS", "VIRTUAL", "COOKIE", "PHA", "OCEAN", "NMR", "LINK", "PYTH"] )],
  ["Gaming and culture", new Set(["SAND", "MANA", "GALA", "AXS", "APE", "CHZ", "ENJ", "ILV", "PIXEL", "PORTAL", "GMT", "YGG", "BEAM", "IMX"] )],
  ["DeFi and governance", new Set(["UNI", "AAVE", "MKR", "CRV", "LDO", "COMP", "CAKE", "ONDO", "PENDLE", "ENA", "JTO", "SNX", "DYDX", "1INCH", "RPL", "FXS", "GMX", "RAY", "JOE", "JST", "SUSHI", "BAL", "YFI", "ZRX", "AEVO", "INJ", "JUP", "RUNE"] )],
  ["Layer 2 scaling", new Set(["POL", "ARB", "OP", "STRK", "ZK", "ZRO", "METIS", "BLAST", "MNT"] )],
  ["Layer 1 networks", new Set(["ETH", "SOL", "BNB", "ADA", "AVAX", "DOT", "NEAR", "SUI", "APT", "ATOM", "HBAR", "ICP", "ETC", "VET", "ALGO", "EGLD", "KAVA", "SEI", "TIA", "STX", "KAS", "IOTA", "ROSE", "TON"] )],
  ["Payments and stores of value", new Set(["BTC", "XRP", "LTC", "BCH", "XLM", "TRX", "ZEC", "DASH", "XMR", "QNT"] )],
  ["Exchange ecosystem", new Set(["BNB", "OKB", "CRO", "LEO", "KCS", "GT", "BGB", "MX", "WOO"] )]
];

let buildRejections = {};
let selectionRejections = {};


const SIGNAL_ASSET_ALIASES = Object.freeze({ SKHYNIX: 'SKHY', SILVER: 'XAG' });
export function canonicalSignalAsset(value) {
 const symbol = String(value || '').toUpperCase().replace(/USDT$/, '');
 return SIGNAL_ASSET_ALIASES[symbol] || symbol;
}
export function dedupeOpenSignals(open) {
  const seen = new Set();
  const unique = [];
  const duplicates = [];
  for (const signal of Array.isArray(open) ? open : []) {
    const key = canonicalSignalAsset(signal.baseSymbol || signal.pair) + "|" + String(signal.side);
    if (seen.has(key)) {
      duplicates.push({ ...signal, status: "STALE", closedAt: new Date().toISOString(), closeReason: "DUPLICATE_OPEN" });
      continue;
    }
    seen.add(key);
    unique.push(signal);
  }
  return { open: unique, duplicates };
}
export async function getProServerState() {
  const results = await redisRequest("pipeline", [
    ["GET", CONFIG_KEY],
    ["GET", STATUS_KEY],
    ["GET", OPEN_KEY],
    ["GET", HISTORY_KEY],
    ["GET", PAPER_KEY],
    ["GET", EXECUTOR_STATUS_KEY],
    ["GET", EXECUTOR_TEST_KEY]
  ]);
  const config = normalizeConfig(parseJson(results?.[0]?.result, {}));
  const status = parseJson(results?.[1]?.result, {});
  const open = normalizeSignals(parseJson(results?.[2]?.result, []));
  const history = normalizeSignals(parseJson(results?.[3]?.result, []));
  const paper = normalizePaperPortfolio(parseJson(results?.[4]?.result, {}), config);
  paper.performanceAudit = auditPaperPerformance(paper.closed, paper.open);
  const executor = normalizeExecutorStatus(parseJson(results?.[5]?.result, {}));
  const executorTest = normalizeExecutorTest(parseJson(results?.[6]?.result, null));
  const learning = buildLearningProfile(history);
  return {
    config,
    status,
    open,
    history,
    stats: calculateStats(open, history),
    paper,
    executor,
    executorTest,
    learning
  };
}

export async function saveProServerConfig(value) {
  const config = normalizeConfig(value);
  await redisRequest("pipeline", [["SET", CONFIG_KEY, JSON.stringify(config)]]);
  return config;
}

export async function queueExecutorTestSignal(value = {}) {
  const requestId = requireManualConfirmation(value);
  const state = await getProServerState();
  const readiness = manualTradingReadiness(state);
  if (readiness.blockers.length) throw new Error(`Manual trading blocked: ${readiness.blockers.join(", ")}`);
  if (value.signal && state.executor?.manualOrderVersion !== 1) {
    throw new Error("El VPS necesita la actualizacion segura antes de aceptar ordenes manuales.");
  }
  const source = normalizeOwnerManualSignal(value.signal) || pickExecutorTestSource(state, value);
  if (!source) throw new Error("No hay una call abierta disponible para probar Bitget.");
  const now = new Date();
  const plannedUsd = clamp(Number(value.plannedUsd) || Math.min(Number(source.plannedUsd) || 5, 5), 1, 1000);
  const leverage = clamp(Math.round(Number(value.leverage) || Math.min(Number(source.leverage) || 3, 3)), 1, 10);
  const signal = {
    ...source,
    id: "manual-test-" + requestId,
    executorSource: "manual-test",
    manualTest: true,
    plannedUsd,
    leverage,
    score: Math.max(Number(source.score) || 0, 8),
    rawScore: Number(source.rawScore || source.score || 0),
    createdAt: now.toISOString(),
    validUntil: new Date(now.getTime() + 120000).toISOString(),
    status: "OPEN",
    reasons: [...(Array.isArray(source.reasons) ? source.reasons : []), "owner-confirmed manual Bitget order"]
  };
  const payload = {
    id: signal.id,
    requestedAt: now.toISOString(),
    expiresAt: signal.validUntil,
    mode: String(value.mode || "next-vps-cycle"),
    note: "Owner-confirmed manual order. VPS still applies freshness, risk, live-price and Bitget validation.",
    signal
  };
  await enqueueManualOrder(redisRequest, EXECUTOR_TEST_KEY, requestId, payload);
  return normalizeExecutorTest(payload);
}

export async function takeExecutorTestSignal() {
  const result = await redisRequest("pipeline", [["GETDEL", EXECUTOR_TEST_KEY]]);
  if (result?.[0]?.error) throw new Error("Manual queue read failed.");
  return normalizeExecutorTest(parseJson(result?.[0]?.result, null));
}

export async function resetPaperPortfolio() {
  const state = await getProServerState();
  const paper = createPaperPortfolio(state.config);
  await redisRequest("pipeline", [["SET", PAPER_KEY, JSON.stringify(paper)]]);
  return paper;
}

export async function saveExecutorHeartbeat(value = {}) {
  const payload = normalizeExecutorStatus({
    ...value,
    receivedAt: new Date().toISOString()
  });
  await redisRequest("pipeline", [[
    "SET",
    EXECUTOR_STATUS_KEY,
    JSON.stringify(payload),
    "EX",
    6 * 3600
  ]]);
  return payload;
}

export function normalizeOwnerManualSignal(value) {
  if (!value || typeof value !== "object") return null;
  const side = String(value.side || value.signal || "").trim().toUpperCase();
  const pair = String(value.pair || value.symbol || value.asset || "")
    .trim()
    .toUpperCase()
    .replace(/\s*PERP\b/g, "")
    .replace(/[^A-Z0-9]/g, "")
    .replace(/USDTUSDT$/g, "USDT");
  const entry = Number(value.entry);
  const sl = Number(value.sl ?? value.stopLoss);
  const targets = Array.isArray(value.targets) ? value.targets.map(Number).filter((item) => Number.isFinite(item) && item > 0) : [];
  const tp1 = Number(value.tp1) || targets[0];
  const tp2 = Number(value.tp2) || targets[1] || tp1;
  const tp3 = Number(value.tp3) || targets[2] || tp2;
  const confidence = clamp(Number(value.confidence) || 0, 0, 100);
  if (!["LONG", "SHORT"].includes(side)) throw new Error("La orden manual necesita direccion LONG o SHORT.");
  if (!/^[A-Z0-9]{2,20}USDT$/.test(pair)) throw new Error("Solo se permiten contratos cripto USDT compatibles con Bitget.");
  if (![entry, sl, tp1].every((item) => Number.isFinite(item) && item > 0)) {
    throw new Error("La orden manual necesita entrada, SL y TP1 numericos.");
  }
  const geometryOk = side === "LONG" ? sl < entry && tp1 > entry : sl > entry && tp1 < entry;
  if (!geometryOk) throw new Error("Los niveles de entrada, SL y TP no corresponden con la direccion elegida.");
  if (value.analysisIncomplete === true || confidence < 70) {
    throw new Error("El analisis visual necesita al menos 70% de confianza y evidencia completa.");
  }
  return {
    id: String(value.id || `owner-${pair}-${Date.now()}`).slice(0, 180),
    pair,
    symbol: pair,
    baseSymbol: pair.replace(/USDT$/, ""),
    side,
    entry,
  entryType: String(value.entryType || "market").slice(0, 24),
    currentPrice: entry,
    sl,
    tp1,
    tp2,
    tp3,
    confidence,
    score: Math.max(8, Number(value.score) || Math.round(confidence / 10)),
    rawScore: Number(value.rawScore || value.score || 0),
    category: String(value.category || "Owner manual chart").slice(0, 100),
    reasons: (Array.isArray(value.reasons) ? value.reasons : []).map((item) => String(item).slice(0, 180)).slice(0, 5),
    sourceKind: String(value.sourceKind || "owner-manual").slice(0, 40),
    status: "OPEN"
  };
}

export async function runProCycle(options = {}) {
  const token = crypto.randomUUID();
  const claimed = await redisRequest("pipeline", [["SET", CYCLE_LOCK_KEY, token, "NX", "EX", 600]]);
  if (claimed?.[0]?.result !== "OK") {
    const state = await getProServerState();
    return {
      ok: true,
      busy: true,
      message: "Another scanner cycle is already running.",
      stats: state.stats,
      paper: state.paper,
      signals: [],
      events: []
    };
  }
  try {
    return await runProCycleUnlocked(options);
  } finally {
    await releaseCycleLock(token).catch(() => {});
  }
}


export function shouldReuseRecentCycle(lastRunAt, force = false, now = Date.now()) {
  if (force) return false;
  const lastRun = Date.parse(lastRunAt || "");
  const current = Number(now);
  return Number.isFinite(lastRun)
    && Number.isFinite(current)
    && current >= lastRun
    && current - lastRun < MIN_SERVER_SCAN_INTERVAL_MS;
}

async function runProCycleUnlocked({ force = false } = {}) {
  const startedAt = new Date();
  const state = await getProServerState();
  const config = state.config;
  if (!config.enabled && !force) {
    const status = {
      ok: true,
      enabled: false,
      lastRunAt: startedAt.toISOString(),
      message: "Server scanner is disabled."
    };
    await persistState(state.open, state.history, status, state.paper);
    return { ...status, stats: state.stats, paper: state.paper, signals: [], events: [] };
  }


  if (shouldReuseRecentCycle(state.status?.lastRunAt, force)) {
    return {
      ...(state.status || {}),
      ok: true,
      skipped: true,
      busy: false,
      message: "Recent scanner cycle reused.",
      stats: state.stats,
      paper: state.paper,
      signals: [],
      open: state.open.slice(0, 30),
      openSignals: state.open.slice(0, 30),
      events: [],
      telegram: state.status?.telegram || {},
      learning: state.learning.summary,
      executor: buildExecutorPolicy(config)
    };
  }

  const universe = await loadProAssetUniverse().catch(() => ({
    assets: PRO_ASSETS.map((asset) => ({
      ...asset,
      contractMultiplier: 1,
      quoteVolume: MIN_QUOTE_VOLUME,
      fundingRate: 0,
      spreadPercent: 0
    })),
    source: "static fallback"
  }));
  const prioritySymbols = String(process.env.JAMDDMAJ_SCAN_PRIORITY || "").split(/[,\s]+/).map((value) => value.trim().toUpperCase()).filter(Boolean).slice(0, 40);
  const selection = chooseScanAssets(universe.assets, state.status, force, state.open, prioritySymbols);
  const scanAssets = selection.assets;
  buildRejections = {};
 const marketRows = await mapWithConcurrency(scanAssets, 8, async (asset) => {
    try {
      return await fetchMarketIndicators(asset);
    } catch {
      return null;
    }
  });
  const markets = marketRows.filter(Boolean);
  const marketDirection = calculateMarketDirection(markets, state.status?.marketDirection, startedAt.getTime());
  const marketMap = new Map(markets.map((item) => [item.symbol, item]));
  const universeMap = new Map(universe.assets.map((item) => [item.symbol, item]));
 const seenOpenPairs = new Set();
 const cleanedOpen = [];
 const duplicateOpen = [];
 for (const signal of state.open) {
  if (signal.status !== 'OPEN') { cleanedOpen.push(signal); continue; }
  const key = canonicalSignalAsset(signal.pair) + '|' + String(signal.side) + '|' + (signal.telegramEligible === true ? 'actionable' : 'study');
  if (seenOpenPairs.has(key)) {
   duplicateOpen.push({ ...signal, status: 'STALE', closedAt: new Date().toISOString(), closeReason: 'DUPLICATE_OPEN' });
   continue;
  }
  seenOpenPairs.add(key);
  cleanedOpen.push(signal);
 }
 const monitored = await monitorOpenSignals(cleanedOpen, marketMap, universeMap, config);
 let open = monitored.open;
 let history = mergeHistory(state.history, [...duplicateOpen, ...monitored.updated]);
  const learning = buildLearningProfile(history);

  const threshold = config.quality === "A" ? 12 : 11;
 const built = markets.map((market) => buildServerSignal(market, config, learning)).filter(Boolean);
 const candidates = built.map((signal) => applyMarketDirection(signal, marketDirection))
  .filter((signal) => signal && signal.score >= threshold)
  .sort((a, b) => signalPriority(b, history) - signalPriority(a, history));
  const created = selectDiverseSignals(candidates, open, history, config, monitored.reversalPairs);
  for (const reversalSignal of monitored.reversalSignals || []) {
    if (!created.some((signal) => signal.baseSymbol === reversalSignal.baseSymbol && signal.side === reversalSignal.side) && !open.some((signal) => signal.baseSymbol === reversalSignal.baseSymbol && signal.status === "OPEN")) {
      created.push(reversalSignal);
    }
  }
  for (const signal of created) {
    open.push(signal);
    history.unshift(signal);
  }

  open = open.filter((signal) => signal.status === "OPEN").slice(0, 30);
  const dedupedOpen = dedupeOpenSignals(open);
  open = dedupedOpen.open;
  history = mergeHistory(history, dedupedOpen.duplicates);
  history = mergeHistory(history, [...created, ...monitored.updated]).slice(0, MAX_HISTORY);
  const paper = updatePaperPortfolio(state.paper, config, created, [...open, ...monitored.updated], marketMap);
  const stats = calculateStats(open, history);
  const status = {
    ok: true,
    enabled: config.enabled,
    lastRunAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
    assetsRequested: scanAssets.length,
    assetsRead: markets.length,
    universeSize: universe.assets.length,
    universeSource: universe.source,
    rotationCursor: selection.nextCursor,
    fullRotationMinutes: Math.ceil(universe.assets.length / SCAN_BATCH_SIZE) * 5,
    created: created.length,
  rejections: { ...buildRejections },
  selectionRejections: { ...selectionRejections },
  signalsBuilt: built.length,
  candidates: candidates.length,
    events: monitored.events.length,
    open: open.length,
    paperEquity: paper.equity,
    marketDirection,
    learning: learning.summary,
    nextBatch: nextBatchLabel(universe.assets, selection.nextCursor),
    message: markets.length ? "Server scan completed." : "No market source responded."
  };

  const heartbeatDue = !state.status?.lastHeartbeatAt
    || Date.now() - Date.parse(state.status.lastHeartbeatAt) >= 60 * 60000;
  const reportDate = dailyReportKey(startedAt);
  const dailyReportDue = state.status?.lastDailyReportDate !== reportDate;
  const executorPolicy = buildExecutorPolicy(config);
  for (const signal of open) {
    if (signal.telegramEligible !== true && publicationEligible(signal)) signal.telegramEligible = true;
  }
  const publishable = new Map();
  for (const signal of created) if (signal?.id) publishable.set(signal.id, signal);
  for (const signal of open) if (signal?.id && signal.telegramEligible === true && !signal.telegramMessageId) publishable.set(signal.id, signal);
  const telegram = await sendCycleNotifications([...publishable.values()], monitored.events, {
    heartbeatDue,
    dailyReportDue,
    reportDate,
    assetsRead: markets.length,
    universeSize: universe.assets.length,
    openCalls: open.length,
    stats,
    learning: learning.summary,
    marketDirection,
    executor: executorPolicy,
    executorStatus: state.executor || null
  });
  status.telegram = telegram;
  status.lastHeartbeatAt = telegram.sent > 0 ? startedAt.toISOString() : (state.status?.lastHeartbeatAt || null);
  status.lastDailyReportDate = telegram.dailyReportSent ? reportDate : (state.status?.lastDailyReportDate || null);
  await persistState(open, history, status, paper);
  return {
    ...status,
    stats,
    paper,
    signals: created,
    open: open.slice(0, 30),
    openSignals: open.slice(0, 30),
    events: monitored.events,
    telegram,
    learning: learning.summary,
    executor: executorPolicy
  };
}

export async function monitorProOpenEvents() {
  const startedAt = new Date();
  const state = await getProServerState();
  if (!state.open.length) {
    return {
      ok: true,
      monitored: 0,
      eventCount: 0,
      message: "No open Pro signals to monitor.",
      stats: state.stats
    };
  }

  const universeMap = new Map(state.open.map((signal) => [signal.baseSymbol, assetFromSignal(signal)]));
  const monitored = await monitorOpenSignals(state.open, new Map(), universeMap, state.config);
  const reversalSignals = (monitored.reversalSignals || []).filter((signal) => !state.open.some((openSignal) => openSignal.baseSymbol === signal.baseSymbol && openSignal.status === "OPEN"));
  const open = [...monitored.open, ...reversalSignals];
  const history = mergeHistory(state.history, [...monitored.updated, ...reversalSignals]).slice(0, MAX_HISTORY);
  const stats = calculateStats(open, history);
  const telegram = await sendCycleNotifications(reversalSignals, monitored.events, {
    heartbeatDue: false,
    openCalls: open.length
  });
  const status = {
    ...(state.status || {}),
    ok: true,
    enabled: state.config.enabled,
    lastFastMonitorAt: startedAt.toISOString(),
    fastMonitorMs: Date.now() - startedAt.getTime(),
    fastMonitorEvents: monitored.events.length,
    open: open.length,
    telegram: {
      ...(state.status?.telegram || {}),
      fastMonitor: telegram
    },
    message: monitored.events.length
      ? "Fast TP monitor sent Pro events."
      : "Fast TP monitor checked open Pro signals."
  };
  await persistState(open, history, status, state.paper);
  return {
    ok: true,
    monitored: state.open.length,
    eventCount: monitored.events.length,
    events: monitored.events.map((event) => ({
      type: event.type,
      pair: event.signal?.pair || event.signal?.symbol || "",
      side: event.signal?.side || "",
      createdAt: event.signal?.createdAt || "",
      closedAt: event.signal?.closedAt || ""
    })),
    stats,
    telegram,
    status
  };
}

function assetFromSignal(signal = {}) {
  return {
    symbol: signal.baseSymbol || String(signal.pair || "").replace(/USDT.*$/i, ""),
    pair: signal.pair || signal.bitgetPair || signal.binancePair || "",
    category: signal.category || "",
    venue: signal.venue || (signal.bitgetPair ? "bitget" : "binance"),
    venues: signal.venues || [signal.venue].filter(Boolean),
    bitgetPair: signal.bitgetPair || signal.pair || "",
    binancePair: signal.binancePair || signal.pair || "",
    contractMultiplier: Number(signal.contractMultiplier) || 1
  };
}
async function releaseCycleLock(token) {
  const script = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
  await redisRequest("pipeline", [["EVAL", script, 1, CYCLE_LOCK_KEY, token]]);
}

async function persistState(open, history, status, paper) {
  await redisRequest("pipeline", [
    ["SET", OPEN_KEY, JSON.stringify(open)],
    ["SET", HISTORY_KEY, JSON.stringify(history.slice(0, MAX_HISTORY))],
    ["SET", STATUS_KEY, JSON.stringify(status)],
    ["SET", PAPER_KEY, JSON.stringify(paper || {})]
  ]);
}

async function loadProAssetUniverse() {
  const [binanceResult, bitgetResult, capResult] = await Promise.allSettled([
    loadBinanceUniverse(),
    loadBitgetUniverse(),
    loadMarketCaps()
  ]);
  const binance = binanceResult.status === "fulfilled" ? binanceResult.value : [];
  const bitget = bitgetResult.status === "fulfilled" ? bitgetResult.value : [];
  const marketCaps = capResult.status === "fulfilled" ? capResult.value : new Map();
  const merged = new Map();
  for (const asset of [...binance, ...bitget]) {
    const existing = merged.get(asset.symbol);
    if (!existing) {
      merged.set(asset.symbol, asset);
      continue;
    }
    const prefer = existing.venue === "binance" ? existing : asset;
    const alternate = prefer === existing ? asset : existing;
    merged.set(asset.symbol, {
      ...prefer,
      quoteVolume: Math.max(Number(prefer.quoteVolume) || 0, Number(alternate.quoteVolume) || 0),
      bitgetPair: prefer.bitgetPair || alternate.bitgetPair,
      binancePair: prefer.binancePair || alternate.binancePair,
      venues: [...new Set([...(prefer.venues || [prefer.venue]), ...(alternate.venues || [alternate.venue])])]
    });
  }
  const assets = [...merged.values()]
    .map((asset) => enrichMarketCap(asset, marketCaps.get(asset.symbol)))
    .filter((asset) => asset.quoteVolume >= MIN_QUOTE_VOLUME && asset.spreadPercent <= 0.0035)
    .sort((a, b) => b.quoteVolume - a.quoteVolume)
    .slice(0, MAX_DYNAMIC_ASSETS)
    .map((asset, index) => ({ ...asset, liquidityRank: index + 1 }));
  if (assets.length < 20) throw new Error("Not enough liquid futures markets");
  const sources = [binance.length ? "Binance" : "", bitget.length ? "Bitget" : ""].filter(Boolean).join(" + ");
  return { assets, source: `${sources || "dynamic"} USDT perpetual catalogs` };
}

async function loadBinanceUniverse() {
  const results = await Promise.allSettled([
    fetchJson("https://fapi.binance.com/fapi/v1/exchangeInfo"),
    fetchJson("https://fapi.binance.com/fapi/v1/ticker/24hr"),
    fetchJson("https://fapi.binance.com/fapi/v1/premiumIndex"),
    fetchJson("https://fapi.binance.com/fapi/v1/ticker/bookTicker")
  ]);
  const exchangeInfo = settledValue(results[0]);
  const tickers = settledValue(results[1]);
  const premiums = settledValue(results[2], []);
  const books = settledValue(results[3], []);
  if (!Array.isArray(exchangeInfo?.symbols) || !Array.isArray(tickers)) throw new Error("Binance futures catalog unavailable");
  const tickerMap = new Map(tickers.map((item) => [item.symbol, item]));
  const premiumMap = new Map((Array.isArray(premiums) ? premiums : []).map((item) => [item.symbol, item]));
  const bookMap = new Map((Array.isArray(books) ? books : []).map((item) => [item.symbol, item]));
  const now = Date.now();
  return exchangeInfo.symbols
    .filter((item) => (
      item.status === "TRADING"
      && item.contractType === "PERPETUAL"
      && item.quoteAsset === "USDT"
      && !EXCLUDED_BASE_ASSETS.has(item.baseAsset)
      && !/(UP|DOWN|BULL|BEAR)$/.test(item.baseAsset)
      && (!Number(item.onboardDate) || now - Number(item.onboardDate) >= 72 * 3600000)
    ))
    .map((item) => buildBinanceAsset(item, tickerMap.get(item.symbol), premiumMap.get(item.symbol), bookMap.get(item.symbol)))
    .filter((asset) => (
      asset
      && asset.quoteVolume >= MIN_QUOTE_VOLUME
      && asset.spreadPercent <= 0.0035
      && Number.isFinite(asset.lastPrice)
      && asset.lastPrice > 0
    ))
    .sort((a, b) => b.quoteVolume - a.quoteVolume);
}

function buildBinanceAsset(info, ticker, premium, book) {
  const contract = normalizeContractBase(info.baseAsset);
  const multiplier = contract.multiplier;
  const lastPrice = Number(ticker?.lastPrice) / multiplier;
  const bid = Number(book?.bidPrice || ticker?.bidPrice) / multiplier;
  const ask = Number(book?.askPrice || ticker?.askPrice) / multiplier;
  const midpoint = bid > 0 && ask > 0 ? (bid + ask) / 2 : lastPrice;
  const spreadPercent = midpoint > 0 && ask >= bid ? (ask - bid) / midpoint : 0.001;
  return {
    symbol: contract.symbol,
    pair: info.symbol,
    binancePair: info.symbol,
    venue: "binance",
    venues: ["binance"],
    exchangeBase: info.baseAsset,
    category: categoryForSymbol(contract.symbol),
    contractMultiplier: multiplier,
    quoteVolume: Number(ticker?.quoteVolume),
    trades24h: Number(ticker?.count),
    change24hSnapshot: Number(ticker?.priceChangePercent),
    lastPrice,
    markPrice: Number(premium?.markPrice) / multiplier,
    fundingRate: Number(premium?.lastFundingRate),
    spreadPercent
  };
}

async function loadBitgetUniverse() {
  const [contractsResponse, tickersResponse] = await Promise.all([
    fetchJson("https://api.bitget.com/api/v2/mix/market/contracts?productType=USDT-FUTURES"),
    fetchJson("https://api.bitget.com/api/v2/mix/market/tickers?productType=USDT-FUTURES")
  ]);
  const contracts = Array.isArray(contractsResponse?.data) ? contractsResponse.data : [];
  const tickers = Array.isArray(tickersResponse?.data) ? tickersResponse.data : [];
  if (!contracts.length || !tickers.length) throw new Error("Bitget futures catalog unavailable");
  const tickerMap = new Map(tickers.map((item) => [String(item.symbol), item]));
  return contracts
    .filter((item) => {
      const base = String(item.baseCoin || "").toUpperCase();
      const quote = String(item.quoteCoin || "").toUpperCase();
      const status = String(item.symbolStatus || item.status || "normal").toLowerCase();
      return quote === "USDT" && !EXCLUDED_BASE_ASSETS.has(base) && !/(UP|DOWN|BULL|BEAR)$/.test(base)
        && !["offline", "delisted", "suspend"].some((word) => status.includes(word));
    })
    .map((item) => buildBitgetAsset(item, tickerMap.get(String(item.symbol))))
    .filter((asset) => asset && asset.quoteVolume >= MIN_QUOTE_VOLUME && asset.spreadPercent <= 0.0035)
    .sort((a, b) => b.quoteVolume - a.quoteVolume);
}

function buildBitgetAsset(info, ticker) {
  const contract = normalizeContractBase(String(info.baseCoin || "").toUpperCase());
  const multiplier = contract.multiplier;
  const lastPrice = Number(ticker?.lastPr || ticker?.lastPrice) / multiplier;
  const bid = Number(ticker?.bidPr || ticker?.bidPrice) / multiplier;
  const ask = Number(ticker?.askPr || ticker?.askPrice) / multiplier;
  const midpoint = bid > 0 && ask > 0 ? (bid + ask) / 2 : lastPrice;
  const spreadPercent = midpoint > 0 && ask >= bid ? (ask - bid) / midpoint : 0.001;
  if (!Number.isFinite(lastPrice) || lastPrice <= 0) return null;
  const pair = String(info.symbol || ticker?.symbol || "");
  return {
    symbol: contract.symbol,
    pair,
    bitgetPair: pair,
    venue: "bitget",
    venues: ["bitget"],
    exchangeBase: info.baseCoin,
    category: categoryForSymbol(contract.symbol),
    contractMultiplier: multiplier,
    quoteVolume: Number(ticker?.usdtVolume || ticker?.quoteVolume || ticker?.turnover24h),
    change24hSnapshot: normalizePercent(ticker?.change24h),
    lastPrice,
    markPrice: lastPrice,
    fundingRate: Number(ticker?.fundingRate || 0),
    spreadPercent
  };
}

async function loadMarketCaps() {
  try {
    const cached = await redisRequest("pipeline", [["GET", MARKET_CAP_KEY]]);
    const parsed = parseJson(cached?.[0]?.result, null);
    if (parsed?.updatedAt && Date.now() - Date.parse(parsed.updatedAt) < 6 * 3600000 && Array.isArray(parsed.items)) {
      return new Map(parsed.items.map((item) => [item.symbol, item]));
    }
  } catch {}
  const pages = await Promise.allSettled([1, 2].map((page) => fetchJson(
    `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=${page}&sparkline=false`
  )));
  const rows = pages.flatMap((result) => result.status === "fulfilled" && Array.isArray(result.value) ? result.value : []);
  const map = new Map();
  for (const row of rows) {
    const symbol = String(row.symbol || "").toUpperCase();
    if (!symbol || map.has(symbol)) continue;
    map.set(symbol, {
      symbol,
      name: row.name,
      marketCap: Number(row.market_cap) || 0,
      marketCapRank: Number(row.market_cap_rank) || null
    });
  }
  if (map.size) {
    const payload = { updatedAt: new Date().toISOString(), items: [...map.values()] };
    await redisRequest("pipeline", [["SET", MARKET_CAP_KEY, JSON.stringify(payload)], ["EXPIRE", MARKET_CAP_KEY, 21600]]).catch(() => {});
  }
  return map;
}

function enrichMarketCap(asset, cap) {
  const marketCap = Number(cap?.marketCap) || 0;
  const marketCapTier = !marketCap ? "Unknown cap"
    : marketCap < 50_000_000 ? "Micro cap"
      : marketCap < 250_000_000 ? "Small cap"
        : marketCap < 1_000_000_000 ? "Mid cap" : "Large cap";
  return { ...asset, marketCap, marketCapRank: cap?.marketCapRank || null, marketCapName: cap?.name || "", marketCapTier };
}

function normalizeContractBase(baseAsset) {
  const match = String(baseAsset || "").match(/^(\d{2,})([A-Z][A-Z0-9]*)$/);
  if (!match) return { symbol: String(baseAsset || ""), multiplier: 1 };
  const multiplier = Number(match[1]);
  return {
    symbol: match[2],
    multiplier: Number.isFinite(multiplier) && multiplier > 1 ? multiplier : 1
  };
}

function categoryForSymbol(symbol) {
  if (TOKENIZED_COMMODITIES.has(symbol)) return "Tokenized commodity";
  if (TOKENIZED_EQUITIES.has(symbol)) return "Tokenized equity";
  for (const [category, symbols] of CATEGORY_GROUPS) {
    if (symbols.has(symbol)) return category;
  }
  return "Other liquid crypto";
}

function chooseScanAssets(universe, status, force, open = [], prioritySymbols = []) {
  if (!universe.length) return { assets: [], nextCursor: 0 };
  const requested = force ? Math.min(SCAN_BATCH_SIZE + 12, universe.length) : Math.min(SCAN_BATCH_SIZE, universe.length);
  const storedCursor = Number(status?.rotationCursor);
  const start = Number.isInteger(storedCursor) && storedCursor >= 0
    ? storedCursor % universe.length
    : Math.floor(Date.now() / 300000) * SCAN_BATCH_SIZE % universe.length;
  const assets = [];
  for (let offset = 0; offset < requested; offset += 1) {
    assets.push(universe[(start + offset) % universe.length]);
  }
  const activeAssets = open
    .filter((signal) => signal.status === "OPEN")
    .map((signal) => universe.find((asset) => asset.symbol === signal.baseSymbol))
    .filter(Boolean);
  const priority = (Array.isArray(prioritySymbols) ? prioritySymbols : [])
    .map((symbol) => universe.find((asset) => asset.symbol === String(symbol).toUpperCase()))
    .filter(Boolean);
  return {
    assets: uniqueAssets([...activeAssets, ...priority, ...assets]),
    nextCursor: (start + requested) % universe.length
  };
}

function uniqueAssets(assets) {
  const seen = new Set();
  return assets.filter((asset) => {
    if (seen.has(asset.symbol)) return false;
    seen.add(asset.symbol);
    return true;
  });
}

export function calculateMarketDirection(markets, previous = null, now = Date.now()) {
  const rows = (Array.isArray(markets) ? markets : []).filter((market) => (
    Number.isFinite(Number(market?.price)) && Number(market.price) > 0
  ));
  if (!rows.length) {
    return {
      bias: "mixed",
      strength: "mixed",
      label: "MIXTA / SIN DIRECCION CLARA",
      score: 0,
      currentScore: 0,
      bullishPercent: 0,
      bearishPercent: 0,
      mixedPercent: 100,
      samples: 0,
      updatedAt: new Date(now).toISOString()
    };
  }

  let weightedScore = 0;
  let totalWeight = 0;
  let bullish = 0;
  let bearish = 0;
  let mixed = 0;
  for (const market of rows) {
    let vote = 0;
    const trend = String(market.trend || "").toLowerCase();
    const higherTrend = String(market.higherTrend || "").toLowerCase();
    if (trend.includes("bullish")) vote += 1;
    if (trend.includes("bearish")) vote -= 1;
    if (higherTrend.includes("bullish")) vote += 1.5;
    if (higherTrend.includes("bearish")) vote -= 1.5;
    const momentum = Number(market.momentum6h);
    if (Number.isFinite(momentum) && Math.abs(momentum) >= 0.2) vote += momentum > 0 ? 0.5 : -0.5;
    const daily = Number(market.change24h);
    if (Number.isFinite(daily) && Math.abs(daily) >= 0.5) vote += daily > 0 ? 0.5 : -0.5;
    const liquidity = Math.max(1, Number(market.quoteVolume) || 1);
    const weight = clamp(Math.log10(liquidity) - 5, 1, 3);
    weightedScore += vote * weight;
    totalWeight += 3.5 * weight;
    if (vote >= 0.75) bullish += 1;
    else if (vote <= -0.75) bearish += 1;
    else mixed += 1;
  }

  const currentScore = totalWeight ? clamp((weightedScore / totalWeight) * 100, -100, 100) : 0;
  const previousScore = Number(previous?.score);
  const previousAt = Date.parse(previous?.updatedAt || "");
  const recentPrevious = Number.isFinite(previousScore)
    && Number.isFinite(previousAt)
    && now >= previousAt
    && now - previousAt <= 45 * 60000;
  const score = recentPrevious ? previousScore * 0.55 + currentScore * 0.45 : currentScore;
  const bias = score >= 15 ? "bullish" : score <= -15 ? "bearish" : "mixed";
  const magnitude = Math.abs(score);
  const strength = magnitude >= 45 ? "strong" : magnitude >= 28 ? "clear" : magnitude >= 15 ? "leaning" : "mixed";
  const total = rows.length;
  return {
    bias,
    strength,
    label: bias === "bullish"
      ? `${strength === "strong" ? "FUERTEMENTE " : ""}ALCISTA`
      : bias === "bearish"
        ? `${strength === "strong" ? "FUERTEMENTE " : ""}BAJISTA`
        : "MIXTA / SIN DIRECCION CLARA",
    score: Number(score.toFixed(1)),
    currentScore: Number(currentScore.toFixed(1)),
    bullishPercent: Number(((bullish / total) * 100).toFixed(1)),
    bearishPercent: Number(((bearish / total) * 100).toFixed(1)),
    mixedPercent: Number(((mixed / total) * 100).toFixed(1)),
    samples: total,
    updatedAt: new Date(now).toISOString()
  };
}

export function applyMarketDirection(signal, marketDirection) {
  const direction = signal.side === "LONG" ? "bullish" : "bearish";
  const alignment = marketDirection.bias === "mixed"
    ? "neutral-market"
    : marketDirection.bias === direction ? "with-market" : "counter-market";
  const expectedTrend = signal.side === "LONG" ? "bullish" : "bearish";
  const telegramEligible = signal.telegramEligible === true && alignment === "with-market";
  const conservativeBitgetReady = signal.bitgetEligible === true
    && alignment === "with-market"
    && Number(signal.score || 0) >= BITGET_EXECUTION_MIN_SCORE
    && Number(signal.volumeRatio || 0) >= 1.2
    && Number(signal.adx || 0) >= BITGET_EXECUTION_MIN_ADX
    && Number(signal.spreadPercent || 0) > 0
    && Number(signal.spreadPercent || 0) <= 0.0025
    && String(signal.higherTrend || "").toLowerCase().includes(expectedTrend)
    && String(signal.microTrend || "").toLowerCase().includes(expectedTrend);
  return {
    ...signal,
    marketDirection,
    marketAlignment: alignment,
    telegramEligible,
    bitgetEligible: conservativeBitgetReady,
    executionTier: conservativeBitgetReady
      ? "bitget-ready"
      : telegramEligible ? "telegram-watch" : "study-only",
    paperShadow: signal.paperShadow && typeof signal.paperShadow === "object"
      ? { ...signal.paperShadow, bitgetEligible: conservativeBitgetReady }
      : signal.paperShadow,
    reasons: [
      ...(signal.reasons || []),
      `Market direction ${marketDirection.label} (${marketDirection.score > 0 ? "+" : ""}${marketDirection.score}) - ${alignment}`
    ]
  };
}

async function fetchMarketIndicators(asset) {
  const paths = candlePaths(asset, "1h", 240);
  const rows = await fetchFirstCandleSet(paths, 120);
  const microRows = await fetchFirstCandleSet(candlePaths(asset, "15m", 120), 60).catch(() => []);
  const multiplier = Number(asset.contractMultiplier) || 1;
  const closes = rows.map((row) => Number(row[4]) / multiplier);
  const highs = rows.map((row) => Number(row[2]) / multiplier);
  const lows = rows.map((row) => Number(row[3]) / multiplier);
  const volumes = rows.map((row) => Number(row[5]));
  if (![...closes, ...highs, ...lows, ...volumes].every(Number.isFinite)) throw new Error("Invalid candles");
  const ema12Series = emaSeries(closes, 12);
  const ema26Series = emaSeries(closes, 26);
  const macdSeries = closes.map((_, index) => (
    Number.isFinite(ema12Series[index]) && Number.isFinite(ema26Series[index])
      ? ema12Series[index] - ema26Series[index]
      : NaN
  )).filter(Number.isFinite);
  const macdSignalSeries = emaSeries(macdSeries, 9).filter(Number.isFinite);
  const candlePrice = closes.at(-1);
  const markPrice = Number(asset.markPrice);
  const price = Number.isFinite(markPrice) && markPrice > 0 && Math.abs(markPrice - candlePrice) / candlePrice < 0.02
    ? markPrice
    : candlePrice;
  const sma20 = sma(closes, 20);
  const sma50 = sma(closes, 50);
  const ema12 = ema12Series.at(-1);
  const ema26 = ema26Series.at(-1);
  const macd = macdSeries.at(-1);
  const macdSignal = macdSignalSeries.at(-1);
  const recentVolume = sma(volumes, 3);
  const averageVolume = sma(volumes.slice(0, -3), 20);
  const volumeRatio = averageVolume ? recentVolume / averageVolume : NaN;
  const last1hMovePercent = closes.length >= 2 ? ((price - closes.at(-2)) / closes.at(-2)) * 100 : 0;
  const calculatedChange24h = ((price - closes.at(-25)) / closes.at(-25)) * 100;
  const change24h = Number.isFinite(asset.change24hSnapshot) ? asset.change24hSnapshot : calculatedChange24h;
  const recentHigh = Math.max(...highs.slice(-20));
  const recentLow = Math.min(...lows.slice(-20));
  const priorHigh = Math.max(...highs.slice(-21, -1));
  const priorLow = Math.min(...lows.slice(-21, -1));
  const atrValue = atr(highs, lows, closes, 14);
  const atrPercent = atrValue / price;
  const breakoutBuffer = clamp(atrPercent * 0.12, 0.001, 0.004);
  const breakoutLong = (
    price >= priorHigh * (1 + breakoutBuffer)
    && volumeRatio >= 1.15
    && last1hMovePercent > 0
    && macd - macdSignal > 0
  );
  const breakoutShort = (
    price <= priorLow * (1 - breakoutBuffer)
    && volumeRatio >= 1.15
    && last1hMovePercent < 0
    && macd - macdSignal < 0
  );
  const standardDeviation = stdDev(closes.slice(-20));
  const trend = price > sma20 && sma20 > sma50
    ? "bullish alignment"
    : price < sma20 && sma20 < sma50
      ? "bearish alignment"
      : "mixed alignment";
  const higherCandles = aggregateCandles(rows, 4 * 3600000, multiplier);
  const higherCloses = higherCandles.map((item) => item.close);
  const higherSma20 = sma(higherCloses, 20);
  const higherSma50 = sma(higherCloses, 50);
  const higherPrice = higherCloses.at(-1);
  const higherTrend = higherPrice > higherSma20 && higherSma20 > higherSma50
    ? "bullish 4h alignment"
    : higherPrice < higherSma20 && higherSma20 < higherSma50
      ? "bearish 4h alignment"
      : "mixed 4h alignment";
  const microCloses = microRows.slice(0, -1).map((row) => Number(row[4]) / multiplier).filter(Number.isFinite);
  const microEma9 = emaSeries(microCloses, 9).at(-1);
  const microEma21 = emaSeries(microCloses, 21).at(-1);
  const microPrice = microCloses.at(-1);
  const microRsi = rsi(microCloses, 14);
  const microTrend = Number.isFinite(microPrice) && Number.isFinite(microEma9) && Number.isFinite(microEma21)
    ? microPrice > microEma9 && microEma9 > microEma21
      ? "bullish 15m confirmation"
      : microPrice < microEma9 && microEma9 < microEma21
        ? "bearish 15m confirmation"
        : "mixed 15m confirmation"
    : "15m unavailable";
  const candlestick = analyzeCandlesticks(rows.map((row) => ({
    time: Number(row[0]),
    open: Number(row[1]) / multiplier,
    high: Number(row[2]) / multiplier,
    low: Number(row[3]) / multiplier,
    close: Number(row[4]) / multiplier,
    volume: Number(row[5])
  })), { excludeLast: true });
  return {
    ...asset,
    price,
    closes,
    last1hMovePercent,
    high: highs.at(-1),
    low: lows.at(-1),
    change24h,
    rsi: rsi(closes, 14),
    ema12,
    ema26,
    sma20,
    sma50,
    macdHistogram: macd - macdSignal,
    volumeRatio,
    atr: atrValue,
    atrPercent,
    bollingerPosition: standardDeviation
      ? (price - sma20) / (standardDeviation * 2)
      : 0,
    momentum6h: ((price - closes.at(-7)) / closes.at(-7)) * 100,
    higherTrend,
    microTrend,
    microRsi,
    higherRsi: rsi(higherCloses, 14),
    adx: adx(highs, lows, closes, 14),
    quoteVolume: Number(asset.quoteVolume),
    fundingRate: Number(asset.fundingRate),
    spreadPercent: Number(asset.spreadPercent),
    recentHigh,
    recentLow,
    priorHigh,
    priorLow,
    breakoutLong,
    breakoutShort,
    candlestick,
    trend
  };
}

function candlePaths(asset, interval, limit, startTime = 0) {
  const paths = [];
  const binancePair = asset.binancePair || (asset.venue !== "bitget" ? asset.pair : "");
  const bitgetPair = asset.bitgetPair || (asset.venue === "bitget" ? asset.pair : "");
  if (binancePair) {
    const start = startTime ? `&startTime=${startTime}` : "";
    paths.push(`https://fapi.binance.com/fapi/v1/klines?symbol=${encodeURIComponent(binancePair)}&interval=${interval}&limit=${limit}${start}`);
  }
  if (bitgetPair) {
    const granularity = interval === "1m" ? "1m" : interval === "5m" ? "5m" : interval === "15m" ? "15m" : "1H";
    const start = startTime ? `&startTime=${startTime}` : "";
    paths.push(`bitget:https://api.bitget.com/api/v2/mix/market/candles?symbol=${encodeURIComponent(bitgetPair)}&productType=USDT-FUTURES&granularity=${granularity}&limit=${limit}${start}`);
  }
  if (binancePair) {
    const start = startTime ? `&startTime=${startTime}` : "";
    paths.push(`https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(binancePair)}&interval=${interval}&limit=${limit}${start}`);
    paths.push(`https://api.binance.us/api/v3/klines?symbol=${encodeURIComponent(binancePair)}&interval=${interval}&limit=${limit}${start}`);
  }
  return paths;
}

async function fetchFirstCandleSet(paths, minimumRows) {
  let lastError;
  for (const url of paths) {
    try {
      const isBitget = url.startsWith("bitget:");
      const value = await fetchJson(isBitget ? url.slice(7) : url);
      const rows = isBitget ? value?.data : value;
      if (!Array.isArray(rows) || rows.length < minimumRows) throw new Error("Market unavailable");
      return rows.sort((a, b) => Number(a[0]) - Number(b[0]));
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("Market unavailable");
}

function aggregateCandles(rows, intervalMs, multiplier = 1) {
  const buckets = new Map();
  for (const row of rows) {
    const openTime = Number(row[0]);
    const close = Number(row[4]) / multiplier;
    if (!Number.isFinite(openTime) || !Number.isFinite(close)) continue;
    const bucket = Math.floor(openTime / intervalMs);
    const existing = buckets.get(bucket);
    if (existing) {
      existing.close = close;
    } else {
      buckets.set(bucket, { close });
    }
  }
  return [...buckets.values()];
}

function buildServerSignal(data, config = {}, learningProfile = null) {
 const reject = (key) => { buildRejections[key] = (buildRejections[key] || 0) + 1; return null; };
  if (!Number.isFinite(data.price) || data.price <= 0 || !Number.isFinite(data.atrPercent)) return reject("data");
  const fundingRate = Number.isFinite(data.fundingRate) ? data.fundingRate : 0;
  const executionQuality = data.quoteVolume >= MIN_QUOTE_VOLUME && data.spreadPercent <= 0.0035;
  const volumeConfirmed = Number.isFinite(data.volumeRatio) && data.volumeRatio >= MIN_VOLUME_RATIO;
  const microCap = data.marketCap > 0 && data.marketCap < 50_000_000;
  const unknownCap = !data.marketCap && !TOKENIZED_COMMODITIES.has(data.symbol) && !TOKENIZED_EQUITIES.has(data.symbol);
  const capExecutionQuality = !microCap || data.quoteVolume >= 10_000_000;
  const bullish = {
    trend: data.trend.includes("bullish"),
    higherTrend: data.higherTrend.includes("bullish"),
    ema: data.ema12 > data.ema26,
    price: data.price > data.ema12 && data.price > data.sma20,
    macd: data.macdHistogram > 0,
    rsi: data.rsi >= 45 && data.rsi <= 65 && data.higherRsi < 70,
    volume: volumeConfirmed,
    momentum: data.momentum6h > 0,
    structure: data.price >= data.recentHigh * 0.985,
    breakout: data.breakoutLong === true,
    daily: data.change24h > 0,
    funding: fundingRate <= 0.0015,
    execution: executionQuality,
    strength: data.adx >= 18
  };
  const bearish = {
    trend: data.trend.includes("bearish"),
    higherTrend: data.higherTrend.includes("bearish"),
    ema: data.ema12 < data.ema26,
    price: data.price < data.ema12 && data.price < data.sma20,
    macd: data.macdHistogram < 0,
    rsi: data.rsi <= 55 && data.rsi >= 35 && data.higherRsi > 30,
    volume: volumeConfirmed,
    momentum: data.momentum6h < 0,
    structure: data.price <= data.recentLow * 1.015,
    breakout: data.breakoutShort === true,
    daily: data.change24h < 0,
    funding: fundingRate >= -0.0015,
    execution: executionQuality,
    strength: data.adx >= 18
  };
  const scoreSide = (checks) => Object.values(checks).filter(Boolean).length;
  const longScore = scoreSide(bullish);
  const shortScore = scoreSide(bearish);
  const side = longScore >= shortScore ? "LONG" : "SHORT";
  const score = Math.max(longScore, shortScore);
  const checks = side === "LONG" ? bullish : bearish;
  const candleDecision = candlestickDecision(data.candlestick, side);
  const notOverextended = side === "LONG"
    ? data.bollingerPosition <= 1.05
    : data.bollingerPosition >= -1.05;
  const chaseLimit = Math.max(2.0, data.atrPercent * 100 * 2.0);
  const oneHourMove = Number(data.last1hMovePercent) || 0;
  const moveAgainstEntry = side === "LONG" ? oneHourMove : -oneHourMove;
  const freshEntry = moveAgainstEntry <= chaseLimit;
  const momentumStretch = Math.abs(oneHourMove) / Math.max(0.45, data.atrPercent * 100);
  const momentumBreakout = side === "LONG" ? data.breakoutLong === true : data.breakoutShort === true;
  const setupType = momentumBreakout ? "momentum-breakout" : "trend-continuation";
  const freshness = {
    oneHourMovePercent: Number(oneHourMove.toFixed(2)),
    chaseLimitPercent: Number(chaseLimit.toFixed(2)),
    momentumStretch: Number(momentumStretch.toFixed(2)),
    status: freshEntry ? "fresh" : "late"
  };
 const pullbackOnly = Number(data.adx) >= 45;
 if ([["trend",checks.trend],["higherTrend",checks.higherTrend],["execution",checks.execution],["volume",checks.volume],["strength",checks.strength],["notOverextended",notOverextended||pullbackOnly],["capExecutionQuality",capExecutionQuality],["freshEntry",freshEntry||pullbackOnly]].filter(([,ok])=>!ok).map(([name])=>name).length) return reject("gate:" + [["trend",checks.trend],["higherTrend",checks.higherTrend],["execution",checks.execution],["volume",checks.volume],["strength",checks.strength],["notOverextended",notOverextended||pullbackOnly],["capExecutionQuality",capExecutionQuality],["freshEntry",freshEntry||pullbackOnly]].filter(([,ok])=>!ok).map(([name])=>name).join("+"));
  if (microCap && score < 11) return reject("microCap");
  if (unknownCap && (score < 12 || data.quoteVolume < 20_000_000)) return reject("unknownCap");
  const learning = evaluateLearningForSetup(learningProfile, data, side, score);
  if (learning.blocked) return reject("learning");
  const adjustedScore = clamp(Number((score + learning.adjustment).toFixed(1)), 0, 14);
  if (adjustedScore < MIN_FRESH_ENTRY_SCORE) return reject("score");

  const tokenized = ['Tokenized equity', 'Tokenized commodity'].includes(String(data.category || ''));
  const publicationQuality = tokenized
    ? (adjustedScore >= 12 && (pullbackOnly || Number(data.volumeRatio) >= 1.5))
    : (Number(data.marketCap) >= 100_000_000 && (pullbackOnly || (Number(data.volumeRatio) >= 2 && Number(data.adx) >= 20)));
 const telegramEligible = adjustedScore >= TELEGRAM_SIGNAL_MIN_SCORE && publicationQuality;
  const bitgetEligible = adjustedScore >= BITGET_EXECUTION_MIN_SCORE
    && learning.executionAllowed !== false
    && freshness.status === "fresh"
    && executionQuality
    && candleDecision !== "strong-opposition"
    && (!microCap || adjustedScore >= 12.5);
  const executionTier = bitgetEligible ? "bitget-ready" : telegramEligible ? "telegram-watch" : "study-only";
  const paperShadow = {
    telegramEligible,
    bitgetEligible,
    executionTier,
    rawScore: score,
    finalScore: adjustedScore,
    scoreDelta: Number((adjustedScore - score).toFixed(1)),
    freshness,
    candlestick: {
      decision: candleDecision,
      bias: data.candlestick?.bias || "neutral",
      strength: Number(data.candlestick?.strength || 0),
      patterns: data.candlestick?.patterns || []
    },
    learningSamples: Number(learning.samples || 0)
  };
  const direction = side === "LONG" ? 1 : -1;
  const structureDistance = side === "LONG"
    ? Math.max(0, (data.price - data.recentLow) / data.price)
    : Math.max(0, (data.recentHigh - data.price) / data.price);
  const atrDistance = clamp(Math.max(data.atrPercent * (data.adx >= 25 ? 1.18 : 1.42), structureDistance * 0.72), 0.007, 0.045);
 const { entry, entryType } = buildSignalEntry({ price: data.price, adx: data.adx, atrDistance, direction });
  const leverage = Number(config.leverage) || 10;
  const { tpDistance, slDistance, protectionTriggerRoe, protectionLockRoe } = buildSignalLevels({ entry, atrDistance, leverage });
  if (![entry, entry * (1 - direction * slDistance), entry * (1 + direction * tpDistance)].every(value => Number.isFinite(value) && value > 0)) return reject('levels');
  const createdAt = new Date();
  const id = `${data.symbol}-${side}-${createdAt.getTime()}`;
  const passed = Object.entries(checks).filter(([, pass]) => pass).map(([name]) => name);
  return {
    id,
    pair: data.pair,
    baseSymbol: data.symbol,
    symbol: `${data.symbol}/USDT PERP`,
    category: data.category,
    venue: data.venue,
    venues: data.venues || [data.venue].filter(Boolean),
    bitgetPair: data.bitgetPair || "",
    binancePair: data.binancePair || "",
    contractMultiplier: Number(data.contractMultiplier) || 1,
    liquidity24h: Number(data.quoteVolume) || 0,
    fundingRate: Number(data.fundingRate) || 0,
    spreadPercent: Number(data.spreadPercent) || 0,
    marketCap: Number(data.marketCap) || 0,
    marketCapRank: data.marketCapRank || null,
    marketCapTier: data.marketCapTier || "Unknown cap",
    trend: data.trend,
    higherTrend: data.higherTrend,
    microTrend: data.microTrend,
    microRsi: Number(data.microRsi) || 0,
    setupType,
    momentumBreakout,
    volumeRatio: Number(data.volumeRatio) || 0,
    adx: Number(data.adx) || 0,
    momentum6h: Number(data.momentum6h) || 0,
    riskFlags: [
      microCap ? "MICRO_CAP" : "",
      unknownCap ? "MARKET_CAP_UNAVAILABLE" : "",
      TOKENIZED_COMMODITIES.has(data.symbol) ? "TOKENIZED_COMMODITY" : "",
      TOKENIZED_EQUITIES.has(data.symbol) ? "TOKENIZED_EQUITY" : ""
    ].filter(Boolean),
    plannedUsd: Number(config.plannedUsd) || 25,
    leverage,
    protectionTriggerRoe,
    protectionLockRoe,
    side,
    score: adjustedScore,
    rawScore: score,
    maxScore: 14,
    confidence: adjustedScore >= 12 ? "A" : adjustedScore >= 11 ? "B" : "C",
    telegramEligible,
    bitgetEligible,
    executionTier,
    paperShadow,
    freshness,
    learning,
    candlestick: paperShadow.candlestick,
    entry,
  entryType,
    sl: entry * (1 - direction * slDistance),
    tp1: entry * (1 + direction * tpDistance),
    tp2: entry * (1 + direction * tpDistance * 1.8),
    tp3: entry * (1 + direction * tpDistance * 2.7),
    createdAt: createdAt.toISOString(),
    validUntil: new Date(createdAt.getTime() + 12 * 3600000).toISOString(),
    status: "OPEN",
    reached: [],
    reasons: [
      data.trend,
      data.higherTrend,
      data.microTrend,
      `RSI ${formatNumber(data.rsi, 2)}`,
      `4h RSI ${formatNumber(data.higherRsi, 2)}`,
      `15m RSI ${formatNumber(data.microRsi, 2)}`,
      `ADX ${formatNumber(data.adx, 2)}`,
      `MACD ${formatNumber(data.macdHistogram, 6)}`,
      `Volume ${formatNumber(data.volumeRatio, 2)}x`,
      `Liquidity $${formatCompact(data.quoteVolume)}`,
      `Market cap ${data.marketCap ? `$${formatCompact(data.marketCap)}` : "unavailable"}`,
      `Spread ${formatNumber(data.spreadPercent * 100, 3)}%`,
      `Funding ${formatSigned(data.fundingRate * 100)}%`,
      `ATR ${formatNumber(data.atrPercent * 100, 2)}%`,
      `6h ${formatSigned(data.momentum6h)}%`,
      `Setup ${setupType}`,
      `Candles ${candleDecision}: ${(data.candlestick?.patterns || []).join(", ") || "none"}`,
      `1h freshness ${formatSigned(data.last1hMovePercent)}% / limit ${formatNumber(chaseLimit, 2)}%`,
      `tier ${executionTier}`,
      learning.label
    ].filter(Boolean),
    summary: `${side} ${setupType} ${entryType === "market" ? "market entry" : "limit entry on a 0.2 ATR pullback"}; setup confirmed on 1h and 4h; 15m timing is recorded for the stricter simulation variant. Passed: ${passed.join(", ")}. Learning filter: ${learning.label}. Candlestick context: ${candleDecision}${data.candlestick?.patterns?.length ? ` (${data.candlestick.patterns.join(", ")})` : ""}. Volume, liquidity, spread, funding, momentum and volatility were checked; invalidation uses ATR plus recent structure.${unknownCap ? " Market-cap data is unavailable, so this setup passed stricter liquidity and score filters." : ""}`
  };
}

function publicationEligible(signal) {
  const score = Number(signal?.score);
  if (!Number.isFinite(score) || score < TELEGRAM_SIGNAL_MIN_SCORE) return false;
  const tokenized = ['Tokenized equity', 'Tokenized commodity'].includes(String(signal?.category || ''));
  const pullbackOnly = Number(signal?.adx) >= 45;
  if (tokenized) return score >= 12 && (pullbackOnly || Number(signal?.volumeRatio) >= 1.5);
  return Number(signal?.marketCap) >= 100_000_000 && (pullbackOnly || (Number(signal?.volumeRatio) >= 2 && Number(signal?.adx) >= 20));
}

function signalPriority(signal, history) {
  const lastSamePair = history.find((item) => item.pair === signal.pair);
  const ageHours = lastSamePair
    ? Math.max(0, (Date.now() - Date.parse(lastSamePair.createdAt)) / 3600000)
    : 48;
  const freshness = Math.min(2.5, ageHours / 12);
  const liquidity = Math.min(1.5, Math.max(0, Math.log10(Math.max(signal.liquidity24h || 1, 1)) - 6));
  const learningBoost = clamp(Number(signal.learning?.priorityBoost || 0), -2, 2);
  const stalePenalty = Date.now() - Date.parse(signal.createdAt || Date.now()) > 15 * 60000 ? -0.8 : 0;
  return signal.score + freshness + liquidity + learningBoost + stalePenalty;
}

export function selectDiverseSignals(candidates, open, history, config, reversalPairs = new Set()) {
 const rejectSelection = (key) => { selectionRejections[key] = (selectionRejections[key] || 0) + 1; };
 const actionableOpen = open.filter((item) => item.status === 'OPEN' && item.telegramEligible === true);
 if (actionableOpen.length >= 12) { rejectSelection('open-capacity'); return []; }
 const eligible = candidates.filter((signal) => {
  const blocksPair = signal.telegramEligible === true
  ? open.some((item) => canonicalSignalAsset(item.pair) === canonicalSignalAsset(signal.pair) && item.status === 'OPEN' && item.telegramEligible === true)
  : open.some((item) => canonicalSignalAsset(item.pair) === canonicalSignalAsset(signal.pair) && item.status === 'OPEN');
 if (blocksPair) { rejectSelection('open-pair'); return false; }
  if (!reversalPairs.has(signal.baseSymbol) && recentDuplicate(history, signal, Math.max(config.cooldownMinutes, 15))) { rejectSelection('recent-duplicate'); return false; }
  const lossCooldownHours = Math.max(1, Number(config.lossCooldownHours) || 6);
  const recentLoss = history.find((entry) => canonicalSignalAsset(entry.pair) === canonicalSignalAsset(signal.pair)
    && entry.status === 'INVALIDATED'
    && Date.now() - Date.parse(entry.closedAt || entry.createdAt) < lossCooldownHours * 3600000);
  if (!reversalPairs.has(signal.baseSymbol) && recentLoss) { rejectSelection('loss-cooldown'); return false; }
  return true;
 });
  const selected = [];
  const categories = new Set();
  for (const signal of eligible) {
    if (selected.length >= config.maxSignalsPerRun) break;
    if (categories.has(signal.category)) continue;
    if (selected.some((item) => Math.abs(Date.parse(item.createdAt) - Date.parse(signal.createdAt)) < 60000 && item.side === signal.side && item.category === signal.category)) continue;
    selected.push(signal);
    categories.add(signal.category);
  }
  for (const signal of eligible) {
    if (selected.length >= config.maxSignalsPerRun) break;
    if (selected.some((item) => item.pair === signal.pair)) continue;
    selected.push(signal);
  }
  return selected;
}

async function monitorOpenSignals(open, marketMap, universeMap, options = {}) {
  const updated = [];
  const events = [];
  const reversalPairs = new Set();
  const reversalSignals = [];
  for (const original of open) {
    const signal = { ...original, reached: [...(original.reached || [])] };
    if (signal.status !== "OPEN") continue;
    const asset = universeMap.get(signal.baseSymbol) || {
      symbol: signal.baseSymbol,
      pair: signal.pair,
      category: signal.category,
      contractMultiplier: Number(signal.contractMultiplier) || 1
    };
    let market = marketMap.get(signal.baseSymbol) || null;
    if (!market && options.exitFastReversal !== false) {
      try {
        market = await fetchMarketIndicators(asset);
      } catch {
        market = null;
      }
    }
    let touch;
    try {
      touch = await fetchTouchRange(asset, signal.checkedAt || signal.createdAt);
    } catch {
      const fallbackMarket = marketMap.get(signal.baseSymbol);
      if (market) touch = { candles: [{ high: market.price, low: market.price, close: market.price }] };
    }
    if (!touch) continue;
    const long = signal.side === "LONG";
    const direction = long ? 1 : -1;
    const leverage = clamp(Number(signal.leverage) || 10, 1, 50);
    const triggerMove = clamp(Number(signal.protectionTriggerRoe) || DEFAULT_PROTECTION_TRIGGER_ROE, 0.5, 50) / 100 / leverage;
    const lockMove = clamp(Number(signal.protectionLockRoe) || DEFAULT_PROTECTION_LOCK_ROE, 0.1, 40) / 100 / leverage;
    for (const candle of touch.candles) {
      const targetTouches = [
        ["TP1", long ? candle.high >= signal.tp1 : candle.low <= signal.tp1],
        ["TP2", long ? candle.high >= signal.tp2 : candle.low <= signal.tp2],
        ["TP3", long ? candle.high >= signal.tp3 : candle.low <= signal.tp3]
      ];
      const invalidationTouched = long ? candle.low <= signal.sl : candle.high >= signal.sl;
      const newTargetTouched = targetTouches.some(([name, touched]) => touched && !signal.reached.includes(name));
      const protectionTouched = signal.protectionActive && signal.protectedPrice
        ? (long ? candle.low <= signal.protectedPrice : candle.high >= signal.protectedPrice)
        : false;

      if (protectionTouched) {
        signal.status = "PROTECTED_WIN";
        signal.closedAt = new Date().toISOString();
        signal.closePrice = signal.protectedPrice;
        events.push({ type: "PROFIT_LOCKED", signal: { ...signal } });
        break;
      }

      if (invalidationTouched && newTargetTouched && !signal.reached.length) {
        signal.status = "AMBIGUOUS";
        signal.closedAt = new Date().toISOString();
        signal.closePrice = candle.close;
        events.push({ type: "AMBIGUOUS", signal: { ...signal } });
        break;
      }

      if (invalidationTouched) {
        signal.status = signal.reached.includes("TP1") ? "PARTIAL_WIN" : "INVALIDATED";
        signal.closedAt = new Date().toISOString();
        signal.closePrice = signal.sl;
        events.push({ type: signal.status === "PARTIAL_WIN" ? "PARTIAL_WIN" : "INVALIDATED", signal: { ...signal } });
        break;
      }

      for (const [name, touched] of targetTouches) {
        if (touched && !signal.reached.includes(name)) {
          signal.reached.push(name);
          events.push({ type: name, signal: { ...signal } });
        }
      }
      if (signal.reached.includes("TP3")) {
        signal.status = "WIN";
        signal.closedAt = new Date().toISOString();
        signal.closePrice = signal.tp3;
        break;
      }
      const favorableExtreme = long ? candle.high : candle.low;
      const favorableMove = ((favorableExtreme - signal.entry) / signal.entry) * direction;
      if (!signal.protectionActive && (favorableMove >= triggerMove || signal.reached.includes("TP1"))) {
        signal.protectionActive = true;
        signal.protectedPrice = signal.entry * (1 + direction * lockMove);
        signal.protectionActivatedAt = new Date().toISOString();
        events.push({ type: "SECURE", signal: { ...signal } });
      }
      signal.lastPrice = candle.close;
    }
    if (signal.status === "OPEN" && market && options.exitFastReversal !== false && isFastReversal(signal.side, market)) {
      const directionalMove = ((market.price - signal.entry) / signal.entry) * direction;
      signal.status = directionalMove > 0 || signal.reached.includes("TP1") ? "PROTECTED_WIN" : "REVERSAL";
      signal.closedAt = new Date().toISOString();
      signal.closePrice = market.price;
      signal.reversalSide = signal.side === "LONG" ? "SHORT" : "LONG";
      signal.exitReason = "FAST_REVERSAL";
      signal.reversalDetail = "15m/1h trend flip before TP/SL";
      events.push({ type: directionalMove > 0 ? "REVERSAL_PROFIT" : "REVERSAL", signal: { ...signal } });
      reversalPairs.add(signal.baseSymbol);
      if (String(signal.setupType || "") !== "fast-reversal") {
        const reversalSignal = buildFastReversalSignal(signal, market);
        if (reversalSignal) reversalSignals.push(reversalSignal);
      }
    }
    if (signal.status === "OPEN" && market && isConfirmedReversal(signal.side, market) && options.exitCloseOnReversal !== false) {
      const directionalMove = ((market.price - signal.entry) / signal.entry) * direction;
      signal.status = directionalMove > 0 || signal.reached.includes("TP1") ? "PROTECTED_WIN" : "REVERSAL";
      signal.closedAt = new Date().toISOString();
      signal.closePrice = market.price;
      signal.reversalSide = signal.side === "LONG" ? "SHORT" : "LONG";
      events.push({ type: directionalMove > 0 ? "REVERSAL_PROFIT" : "REVERSAL", signal: { ...signal } });
      reversalPairs.add(signal.baseSymbol);
    }
    if (signal.status === "OPEN" && Date.now() - Date.parse(signal.createdAt) > MAX_SIGNAL_AGE_MS) {
      signal.status = signal.reached.includes("TP1") ? "PARTIAL_WIN" : "STALE";
      signal.closedAt = new Date().toISOString();
      signal.closePrice = Number(signal.lastPrice) || Number(market?.price) || signal.entry;
    }
    signal.checkedAt = new Date().toISOString();
    updated.push(signal);
  }
  const updatedMap = new Map(updated.map((signal) => [signal.id, signal]));
  return {
    open: open.map((signal) => updatedMap.get(signal.id) || signal).filter((signal) => signal.status === "OPEN"),
    updated,
    events,
    reversalPairs,
    reversalSignals
  };
}

function isConfirmedReversal(side, market) {
  const opposite = side === "LONG" ? "bearish" : "bullish";
  const emaOpposite = side === "LONG" ? market.ema12 < market.ema26 : market.ema12 > market.ema26;
  const macdOpposite = side === "LONG" ? market.macdHistogram < 0 : market.macdHistogram > 0;
  return market.trend.includes(opposite) && market.higherTrend.includes(opposite) && emaOpposite && macdOpposite;
}

// Fast reversal: 15m structure + 1h EMA/price. Does not wait for the 4h trend,
// so it can cut a losing call before the hard invalidation.
export function buildFastReversalSignal(parent, market) {
  if (!parent || !market || !Number.isFinite(Number(market.price)) || Number(market.price) <= 0) return null;
  const side = parent.side === "LONG" ? "SHORT" : "LONG";
  const direction = side === "LONG" ? 1 : -1;
  const leverage = clamp(Number(parent.leverage) || 10, 1, 50);
  const atrDistance = clamp(Number(market.atrPercent) * 1.2, 0.007, 0.045);
  const { entry, entryType } = buildSignalEntry({ price: Number(market.price), adx: Number(market.adx) || 0, atrDistance, direction });
  const { tpDistance, slDistance, protectionTriggerRoe, protectionLockRoe } = buildSignalLevels({ entry, atrDistance, leverage });
  const createdAt = new Date();
  const tokenizedAny = /Tokenized/i.test(String(parent.category || ""))
    || (parent.riskFlags || []).some((flag) => flag === "TOKENIZED_EQUITY" || flag === "TOKENIZED_COMMODITY");
  const tokenizedEquity = /Tokenized\s+equity/i.test(String(parent.category || ""))
    || (parent.riskFlags || []).some((flag) => flag === "TOKENIZED_EQUITY");
  const reversalTelegramEligible = parent.telegramEligible === true
    || (!tokenizedAny && Number(parent.score) >= 11);
  return {
    ...parent,
    id: `${parent.baseSymbol}-${side}-${createdAt.getTime()}-REV`,
    side,
    setupType: "fast-reversal",
    reversalOf: parent.id,
    entry,
    entryType,
    sl: entry * (1 - direction * slDistance),
    tp1: entry * (1 + direction * tpDistance),
    tp2: entry * (1 + direction * tpDistance * 1.8),
    tp3: entry * (1 + direction * tpDistance * 2.7),
    protectionTriggerRoe,
    protectionLockRoe,
    trend: market.trend,
    higherTrend: market.higherTrend,
    microTrend: market.microTrend,
    score: Math.max(12, Number(parent.score) || 12),
    confidence: "B",
    telegramEligible: reversalTelegramEligible,
    bitgetEligible: !tokenizedEquity && Number(parent.score) >= 12,
    executionTier: tokenizedEquity ? "telegram-watch" : "auto",
    createdAt: createdAt.toISOString(),
    validUntil: new Date(createdAt.getTime() + 12 * 3600000).toISOString(),
    status: "OPEN",
    reached: [],
    lastPrice: Number(market.price),
    telegramSentAt: null,
    telegramMessageId: null,
    reversalReason: "15m/1h trend flip"
  };
}

export function isFastReversal(side, market) {
  if (!market) return false;
  const opposite = side === "LONG" ? "bearish" : "bullish";
  const microText = String(market.microTrend || "").toLowerCase();
  const microAvailable = microText !== "" && !microText.includes("unavailable");
  const microOpposite = microText.includes(opposite);
  const emaOpposite = side === "LONG" ? market.ema12 < market.ema26 : market.ema12 > market.ema26;
  const priceOpposite = side === "LONG" ? market.price < market.ema12 : market.price > market.ema12;
  // If the exchange has no 15m series (e.g. tokenized equities outside market hours),
  // the 1h EMA/price flip is enough to cut before the hard stop.
  return (microAvailable ? microOpposite : true) && emaOpposite && priceOpposite;
}

export function touchCandlesFromRows(rows, sinceMs, intervalMs = 60000, multiplier = 1) {
 const scale = Number(multiplier) || 1;
 const since = Number.isFinite(Number(sinceMs)) ? Number(sinceMs) : 0;
 return (Array.isArray(rows) ? rows : [])
  .filter((row) => Number.isFinite(Number(row?.[0])) && Number(row[0]) + intervalMs >= since)
  .map((row) => ({
   high: Number(row[2]) / scale,
   low: Number(row[3]) / scale,
   close: Number(row[4]) / scale,
   closeTime: Number(row[0]) + intervalMs
  }));
}

async function fetchTouchRange(asset, sinceIso) {
 const since = Date.parse(sinceIso);
 const start = Math.max(Date.now() - 2 * 3600000, (Number.isFinite(since) ? since : Date.now()) - 60000);
 const rows = await fetchFirstCandleSet(candlePaths(asset, "1m", 120, start), 1).catch(() => []);
 const multiplier = Number(asset.contractMultiplier) || 1;
 return { candles: touchCandlesFromRows(rows, since, 60000, multiplier) };
}

function pickExecutorTestSource(state, value = {}) {
  const wanted = String(value.signalId || "").trim();
  const open = Array.isArray(state?.open) ? state.open : [];
  const candidates = open
    .filter((signal) => signal && signal.status === "OPEN" && signal.pair && signal.side)
    .sort((a, b) => {
      const aReady = a.bitgetEligible ? 1 : 0;
      const bReady = b.bitgetEligible ? 1 : 0;
      if (aReady !== bReady) return bReady - aReady;
      return Number(b.score || 0) - Number(a.score || 0);
    });
  if (wanted) return candidates.find((signal) => signal.id === wanted || signal.pair === wanted || signal.symbol === wanted) || null;
  return candidates[0] || null;
}

function normalizeExecutorTest(value) {
  if (!value || typeof value !== "object" || !value.signal) return null;
  return {
    id: String(value.id || value.signal.id || "").slice(0, 180),
    requestedAt: value.requestedAt || null,
    expiresAt: value.expiresAt || value.signal.validUntil || null,
    mode: String(value.mode || "next-vps-cycle").slice(0, 80),
    note: String(value.note || "").slice(0, 240),
    signal: value.signal
  };
}

function buildLearningProfile(history = []) {
  const buckets = new Map();
  const recent = history
    .filter((signal) => signal && signal.side && signal.createdAt)
    .slice(0, MAX_HISTORY);
  for (const signal of recent) {
    const outcome = learningOutcome(signal);
    if (!outcome) continue;
    const keys = learningKeys(signal);
    for (const key of keys) {
      const bucket = buckets.get(key) || { key, samples: 0, wins: 0, losses: 0, tp1: 0, protectedWins: 0, recentLosses: 0, lastLossAt: null, lastWinAt: null };
      bucket.samples += 1;
      if (outcome.win) {
        bucket.wins += 1;
        bucket.lastWinAt = signal.closedAt || signal.checkedAt || signal.createdAt;
      }
      if (outcome.loss) {
        bucket.losses += 1;
        bucket.lastLossAt = signal.closedAt || signal.checkedAt || signal.createdAt;
        if (Date.now() - Date.parse(bucket.lastLossAt) <= LEARNING_COOLDOWN_HOURS * 3600000) {
          bucket.recentLosses += 1;
        }
      }
      if ((signal.reached || []).includes("TP1")) bucket.tp1 += 1;
      if (signal.status === "PROTECTED_WIN") bucket.protectedWins += 1;
      buckets.set(key, bucket);
    }
  }
  const finalized = new Map([...buckets.entries()].map(([key, bucket]) => [key, finalizeLearningBucket(bucket)]));
  const weak = [...finalized.values()]
    .filter((bucket) => bucket.samples >= 4 && bucket.edge < -0.15)
    .sort((a, b) => a.edge - b.edge)
    .slice(0, 6);
  const strong = [...finalized.values()]
    .filter((bucket) => bucket.samples >= 4 && bucket.edge > 0.12)
    .sort((a, b) => b.edge - a.edge)
    .slice(0, 6);
  const cooldown = [...finalized.values()]
    .filter((bucket) => bucket.cooldownActive)
    .sort((a, b) => b.recentLosses - a.recentLosses)
    .slice(0, 6);
  const all = finalized.get("all");
  return {
    buckets: finalized,
    summary: {
      samples: recent.length,
      decided: all?.samples || 0,
      winRate: all ? Number((all.winRate * 100).toFixed(1)) : 0,
      ready: (all?.samples || 0) >= 12,
      cooldown: cooldown.map(compactLearningBucket),
      weak: weak.map(compactLearningBucket),
      strong: strong.map(compactLearningBucket),
      telegramMinScore: TELEGRAM_SIGNAL_MIN_SCORE,
      bitgetMinScore: BITGET_EXECUTION_MIN_SCORE,
      updatedAt: new Date().toISOString()
    }
  };
}

function learningOutcome(signal) {
  const status = String(signal.status || "").toUpperCase();
  const reachedTp1 = (signal.reached || []).includes("TP1");
  if (["WIN", "PROTECTED_WIN", "PARTIAL_WIN"].includes(status) || reachedTp1) return { win: true, loss: false };
  if (["INVALIDATED", "REVERSAL", "SL"].includes(status) && !reachedTp1) return { win: false, loss: true };
  return null;
}

function learningKeys(signal) {
  const symbol = String(signal.baseSymbol || signal.pair || "UNKNOWN").toUpperCase();
  const side = String(signal.side || "").toUpperCase();
  const category = String(signal.category || "Other");
  const setupType = String(signal.setupType || "").trim().toLowerCase();
  const rawScore = Number(signal.rawScore || signal.score || 0);
  const scoreBand = rawScore >= 13 ? "elite" : rawScore >= 12 ? "strong" : rawScore >= 11 ? "qualified" : "";
  const volumeRatio = Number(signal.volumeRatio || 0);
  const volumeBand = volumeRatio >= 1.5 ? "expanding" : volumeRatio >= 1.15 ? "confirmed" : volumeRatio > 0 ? "ordinary" : "";
  const hour = Number.isFinite(Date.parse(signal.createdAt)) ? new Date(signal.createdAt).getUTCHours() : -1;
  return [
    "all",
    "symbol:" + symbol,
    "symbolSide:" + symbol + ":" + side,
    "category:" + category,
    "categorySide:" + category + ":" + side,
    setupType ? "setup:" + setupType : "",
    setupType ? "setupSide:" + setupType + ":" + side : "",
    scoreBand ? "scoreBand:" + scoreBand : "",
    volumeBand ? "volumeBand:" + volumeBand + ":" + side : "",
    hour >= 0 ? "hour:" + hour : ""
  ].filter(Boolean);
}

function finalizeLearningBucket(bucket) {
  const decided = bucket.wins + bucket.losses;
  const winRate = decided ? bucket.wins / decided : 0;
  const tp1Rate = bucket.samples ? bucket.tp1 / bucket.samples : 0;
  const edge = decided ? (winRate - 0.55) : 0;
  return {
    ...bucket,
    decided,
    winRate,
    tp1Rate,
    edge,
    adjustment: decided >= 4 ? clamp(edge * 3, -1.4, 1.2) : 0,
    cooldownActive: bucket.recentLosses >= LEARNING_RECENT_LOSS_LIMIT && winRate < 0.45
  };
}

function compactLearningBucket(bucket) {
  return {
    key: bucket.key,
    samples: bucket.samples,
    winRate: Number((bucket.winRate * 100).toFixed(1)),
    adjustment: Number(bucket.adjustment.toFixed(2)),
    recentLosses: Number(bucket.recentLosses || 0),
    cooldownActive: bucket.cooldownActive === true
  };
}

function evaluateLearningForSetup(profile, data, side, rawScore) {
  if (!profile?.buckets) return { adjustment: 0, priorityBoost: 0, label: "learning neutral", blocked: false };
  const setupType = (side === "LONG" ? data.breakoutLong : data.breakoutShort) ? "momentum-breakout" : "trend-continuation";
  const pseudoSignal = {
    baseSymbol: data.symbol,
    pair: data.pair,
    category: data.category,
    side,
    setupType,
    rawScore,
    volumeRatio: data.volumeRatio,
    createdAt: new Date().toISOString()
  };
  const buckets = learningKeys(pseudoSignal).map((key) => profile.buckets.get(key)).filter(Boolean);
  const symbol = profile.buckets.get("symbol:" + data.symbol);
  const symbolSide = profile.buckets.get("symbolSide:" + data.symbol + ":" + side);
  const category = profile.buckets.get("category:" + data.category);
  const sideCategory = profile.buckets.get("categorySide:" + data.category + ":" + side);
  const setupSide = profile.buckets.get("setupSide:" + setupType + ":" + side);
  const hour = buckets.find((bucket) => bucket.key.startsWith("hour:"));
  const adjustment = buckets.reduce((sum, bucket) => sum + (Number(bucket.adjustment) || 0), 0) / Math.max(1, Math.sqrt(buckets.length));
  const blockReasons = [];
  if (data.manualTest) return { adjustment: 0, priorityBoost: 0, label: "owner manual Bitget test", blocked: false, executionAllowed: true, blockReasons: [], samples: 0 };
  if (symbolSide?.cooldownActive && rawScore < 13) blockReasons.push("symbol-side cooldown");
  if (symbol?.cooldownActive && rawScore < 12.5) blockReasons.push("symbol cooldown");
  if (sideCategory?.cooldownActive && rawScore < 12.5) blockReasons.push("category-side cooldown");
  if (symbolSide?.samples >= LEARNING_MIN_SYMBOL_SAMPLES && symbolSide.winRate < 0.34 && rawScore < 12) blockReasons.push("symbol-side cold");
  if (symbol?.samples >= LEARNING_MIN_SYMBOL_SAMPLES + 2 && symbol.winRate < 0.32 && rawScore < 12) blockReasons.push("symbol cold");
  if (sideCategory?.samples >= LEARNING_MIN_SIDE_SAMPLES && sideCategory.winRate < 0.36 && rawScore < 12) blockReasons.push("category-side weak");
  if (category?.samples >= LEARNING_MIN_CATEGORY_SAMPLES && category.winRate < 0.34 && rawScore < 12) blockReasons.push("category weak");
  if (setupSide?.samples >= LEARNING_MIN_SIDE_SAMPLES && setupSide.winRate < 0.34 && rawScore < 12.5) blockReasons.push("setup-side weak");
  if (hour?.samples >= LEARNING_MIN_HOUR_SAMPLES && hour.winRate < 0.30 && rawScore < 12) blockReasons.push("bad hour");
  const best = buckets
    .filter((bucket) => bucket.samples >= 4)
    .sort((a, b) => Math.abs(b.adjustment) - Math.abs(a.adjustment))[0];
  const label = blockReasons.length
    ? "learning blocked: " + blockReasons.join(", ")
    : best
      ? "learning " + (best.adjustment >= 0 ? "+" : "") + best.adjustment.toFixed(2) + " from " + best.key + " (" + (best.winRate * 100).toFixed(0) + "% win)"
      : "learning neutral";
  return {
    adjustment: clamp(adjustment, -1.6, 1.4),
    priorityBoost: clamp(adjustment, -1.2, 1.2),
    label,
    blocked: blockReasons.length > 0,
    executionAllowed: !blockReasons.some((reason) => reason.includes("cooldown") || reason.includes("cold")),
    blockReasons,
    samples: buckets.reduce((sum, bucket) => sum + bucket.samples, 0)
  };
}

function mergeHistory(history, updated) {
  const map = new Map(updated.map((signal) => [signal.id, signal]));
  const merged = history.map((signal) => map.get(signal.id) || signal);
  for (const signal of updated) {
    if (!merged.some((item) => item.id === signal.id)) merged.unshift(signal);
  }
  return merged.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

function recentDuplicate(history, signal, cooldownMinutes) {
  const cutoff = Date.now() - cooldownMinutes * 60000;
  return history.some((item) => (
    item.pair === signal.pair
    && Date.parse(item.createdAt) >= cutoff
  ));
}

function createPaperPortfolio(config) {
  const startingBalance = clamp(Number(config?.paperStartingBalance) || 1000, 100, 1_000_000);
  return {
    enabled: config?.paperEnabled !== false,
    startingBalance,
    balance: startingBalance,
    equity: startingBalance,
    realizedPnl: 0,
    unrealizedPnl: 0,
    maxDrawdownPercent: 0,
    open: [],
    closed: [],
    updatedAt: new Date().toISOString()
  };
}

function normalizePaperPortfolio(value, config) {
  const fallback = createPaperPortfolio(config);
  if (!value || !Array.isArray(value.open) || !Array.isArray(value.closed)) return fallback;
  return {
    ...fallback,
    ...value,
    enabled: config?.paperEnabled !== false,
    startingBalance: clamp(Number(value.startingBalance) || fallback.startingBalance, 100, 1_000_000),
    open: value.open.filter((item) => item?.signalId && item?.symbol).slice(0, 50),
    closed: value.closed.filter((item) => item?.signalId && item?.symbol).slice(0, 250)
  };
}

function paperProtectedPrice(position, roe = paperBreakEvenRoe(position)) {
  const entry = Number(position.entry);
  const leverage = clamp(Number(position.leverage) || 1, 1, 50);
  const requested = Number(roe);
  const move = clamp(Number.isFinite(requested) ? requested : paperBreakEvenRoe(position), 0, 200) / 100 / leverage;
  if (!Number.isFinite(entry) || entry <= 0) return entry || 0;
  return position.side === "LONG" ? entry * (1 + move) : entry * (1 - move);
}

function normalizePaperPosition(position) {
  const leverage = clamp(Number(position.leverage) || 1, 1, 50);
  const originalMarginUsd = Number(position.originalMarginUsd || position.marginUsd) || 0;
  const originalNotionalUsd = Number(position.originalNotionalUsd || position.notionalUsd || originalMarginUsd * leverage) || 0;
  const remainingFraction = clamp(Number(position.remainingFraction ?? 1), 0, 1);
  const tp1Closed = Array.isArray(position.closedTargets) && position.closedTargets.includes("TP1");
  const protectionRoe = tp1Closed ? paperBreakEvenRoe({...position, leverage}) : (Number(position.protectionRoe) || paperBreakEvenRoe({...position, leverage}));
  return {
    ...position,
    leverage,
    originalMarginUsd,
    originalNotionalUsd,
    remainingFraction,
    closedTargets: Array.isArray(position.closedTargets) ? position.closedTargets : [],
    protectionActive: position.protectionActive === true,
    protectionRoe,
    protectedPrice: tp1Closed ? paperProtectedPrice({ ...position, leverage }, protectionRoe) : (Number(position.protectedPrice) || paperProtectedPrice({ ...position, leverage }, protectionRoe))
  };
}

function paperTargetPrice(signal, target, fallback) {
  const key = String(target || "").toLowerCase();
  const value = Number(signal?.[key]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function paperCloseFractionForTarget(target, remainingFraction) {
  const remaining = clamp(Number(remainingFraction) || 0, 0, 1);
  if (target === "TP1") return Math.min(remaining, PAPER_TP1_CLOSE_FRACTION);
  if (target === "TP2") return Math.min(remaining, remaining * PAPER_TP2_REMAINING_CLOSE_FRACTION);
  if (target === "TP3") return remaining;
  return remaining;
}

function applyPaperTargetClosure(paper, position, signal, target, price) {
  const base = normalizePaperPosition(position);
  const closeFraction = paperCloseFractionForTarget(target, base.remainingFraction);
  if (closeFraction <= PAPER_MIN_REMAINING_FRACTION) return base;

  const nextRemaining = Math.max(0, base.remainingFraction - closeFraction);
  const status = nextRemaining <= PAPER_MIN_REMAINING_FRACTION ? "WIN" : "PARTIAL_WIN";
  const closed = closePaperPosition(
    base,
    { ...(signal || {}), status, closePrice: price, closedAt: signal?.closedAt || new Date().toISOString() },
    closeFraction,
    target
  );
  paper.closed.unshift(closed);

  const closedTargets = [...new Set([...(base.closedTargets || []), target])];
  const protectionActive = target === "TP1" ? true : base.protectionActive;
  const protectedPrice = target === "TP1" ? paperProtectedPrice(base, paperBreakEvenRoe(base)) : base.protectedPrice;

  return {
    ...base,
    currentPrice: price,
    remainingFraction: nextRemaining,
    marginUsd: roundMoney(base.originalMarginUsd * nextRemaining),
    notionalUsd: roundMoney(base.originalNotionalUsd * nextRemaining),
    closedTargets,
    protectionActive,
    protectionRoe: protectionActive ? paperBreakEvenRoe(base) : base.protectionRoe,
    protectedPrice,
    reached: [...new Set([...(base.reached || []), target])],
    signalStatus: status,
    status
  };
}

function paperPositionRoe(position, currentPrice = position.currentPrice) {
  const entry = Number(position.entry);
  const price = Number(currentPrice);
  const notional = Number(position.notionalUsd);
  const margin = Number(position.marginUsd);
  if (!(entry > 0) || !(price > 0) || !(notional > 0) || !(margin > 0)) return 0;
  const direction = position.side === "LONG" ? 1 : -1;
  const fees = notional * 0.0012;
  return (((price - entry) / entry) * direction * notional - fees) / margin * 100;
}

function paperLiquidationPrice(position) {
  const entry = Number(position.entry);
  const leverage = clamp(Number(position.leverage) || 1, 1, 50);
  if (!(entry > 0)) return 0;
  return position.side === "LONG" ? entry * Math.max(0.01, 1 - 1 / leverage) : entry * (1 + 1 / leverage);
}

function paperProtectionWasHit(position) {
  if (!position.protectionActive || !(position.closedTargets || []).includes("TP1")) return false;
  const currentPrice = Number(position.currentPrice);
  const protectedPrice = Number(position.protectedPrice);
  if (!Number.isFinite(currentPrice) || !Number.isFinite(protectedPrice) || protectedPrice <= 0) return false;
  return position.side === "LONG" ? currentPrice <= protectedPrice : currentPrice >= protectedPrice;
}

export function updatePaperPortfolio(current, config, created, updatedSignals, marketMap) {
  const paper = normalizePaperPortfolio(current, config);
  paper.enabled = config.paperEnabled !== false;
  if (!paper.enabled) {
    paper.updatedAt = new Date().toISOString();
    return recalculatePaperPortfolio(paper, marketMap);
  }

  const activeMargin = paper.open.reduce((sum, item) => sum + (Number(item.marginUsd) || 0), 0);
  let availableMargin = Math.max(0, paper.balance - activeMargin);
  const maxOpen = clamp(Number(config.paperMaxOpen) || 2, 1, 10);
  for (const signal of created) {
    if (paper.open.length >= maxOpen) break;
    if (paper.open.some((item) => item.signalId === signal.id || item.symbol === signal.symbol)) continue;
    const leverage = clamp(Number(signal.leverage) || Number(config.paperLeverage) || config.leverage, 1, 50);
    const stopDistance = Math.abs((Number(signal.sl) - Number(signal.entry)) / Number(signal.entry));
    if (!Number.isFinite(stopDistance) || stopDistance <= 0) continue;
    const riskPercent = clamp(Number(config.paperRiskPercent) || 0.5, 0.1, 5);
    const riskBudgetUsd = Math.max(0, Number(paper.equity || paper.balance) * riskPercent / 100);
    const maxNotionalByRisk = riskBudgetUsd / stopDistance;
    const requestedMargin = Number(signal.plannedUsd) || config.plannedUsd;
    const marginUsd = Math.min(requestedMargin, maxNotionalByRisk / leverage, availableMargin);
    if (marginUsd < 5) continue;
    const notionalUsd = marginUsd * leverage;
    const market = marketMap?.get(String(signal.symbol).split("/")[0]);
    const referencePrice = Number(market?.price) || Number(signal.entry);
    const direction = signal.side === "LONG" ? 1 : -1;
    const fillPrice = referencePrice * (1 + direction * 0.0005);
    const fillStopDistance = Math.abs((Number(signal.sl) - fillPrice) / fillPrice);
    if (!Number.isFinite(fillStopDistance) || fillStopDistance <= 0) continue;
    paper.open.push({
      signalId: signal.id,
      symbol: signal.symbol,
      pair: signal.pair,
      side: signal.side,
      entry: fillPrice,
      currentPrice: fillPrice,
      sl: Number(signal.sl) || null,
      tp1: Number(signal.tp1) || null,
      tp2: Number(signal.tp2) || null,
      tp3: Number(signal.tp3) || null,
      validUntil: signal.validUntil || null,
      marginUsd: roundMoney(marginUsd),
      originalMarginUsd: roundMoney(marginUsd),
      leverage,
      notionalUsd: roundMoney(notionalUsd),
      originalNotionalUsd: roundMoney(notionalUsd),
      remainingFraction: 1,
      closedTargets: [],
      protectionActive: false,
      protectionRoe: paperBreakEvenRoe({leverage}),
      protectedPrice: paperProtectedPrice({ side: signal.side, entry: fillPrice, leverage }, paperBreakEvenRoe({leverage})),
      riskPercent,
      estimatedRiskUsd: roundMoney(notionalUsd * fillStopDistance),
      openedAt: signal.createdAt,
      status: "OPEN",
      reached: []
    });
    availableMargin -= marginUsd;
  }

  const signalMap = new Map(updatedSignals.map((signal) => [signal.id, signal]));
  const stillOpen = [];
  for (const position of paper.open) {
    const signal = signalMap.get(position.signalId);
    const market = marketMap.get(String(position.symbol).split("/")[0]);
    const currentPrice = Number(signal?.closePrice || signal?.lastPrice || market?.price || position.currentPrice || position.entry);
    let next = normalizePaperPosition({
      ...position,
      currentPrice: Number.isFinite(currentPrice) && currentPrice > 0 ? currentPrice : position.entry,
      reached: [...new Set([...(position.reached || []), ...(signal?.reached || [])])],
      signalStatus: signal?.status || position.signalStatus || "OPEN"
    });

    if (signal) {
      for (const key of ["sl", "tp1", "tp2", "tp3"]) {
        if (!(Number(next[key]) > 0) && Number(signal[key]) > 0) next[key] = Number(signal[key]);
      }
      if (!next.validUntil && signal.validUntil) next.validUntil = signal.validUntil;
    }
    const levelSignal = signal || {};
    const current = next.currentPrice;
    const crosses = (level) => Number.isFinite(level) && level > 0 && (next.side === "LONG" ? current <= level : current >= level);
    const reaches = (level) => Number.isFinite(level) && level > 0 && (next.side === "LONG" ? current >= level : current <= level);
    const stopPrice = Number(next.sl ?? levelSignal.sl);
    if (crosses(stopPrice)) {
      paper.closed.unshift(closePaperPosition(next, {...levelSignal, ...next, status: "SL", closePrice: stopPrice, closedAt: new Date().toISOString()}, next.remainingFraction, "STOP"));
      continue;
    }
    const openRoe = paperPositionRoe(next, current);
    if (openRoe <= -100) {
      const liquidationPrice = paperLiquidationPrice(next);
      paper.closed.unshift(closePaperPosition(next, {...levelSignal, ...next, status: "LIQUIDATED", closePrice: liquidationPrice, closedAt: new Date().toISOString()}, next.remainingFraction, "LIQUIDATION"));
      continue;
    }
    const expiry = [next.validUntil, levelSignal.validUntil].map((value) => Date.parse(value || "")).filter(Number.isFinite).sort((a, b) => b - a)[0] || (Date.parse(next.openedAt || "") + 12 * 3600000);
    if (Number.isFinite(expiry) && expiry < Date.now()) {
      paper.closed.unshift(closePaperPosition(next, {...levelSignal, ...next, status: "EXPIRED", closePrice: current, closedAt: new Date().toISOString()}, next.remainingFraction, "EXPIRY"));
      continue;
    }
    for (const target of ["TP1", "TP2", "TP3"]) {
      const level = Number(next[target.toLowerCase()] ?? levelSignal[target.toLowerCase()]);
      if (!reaches(level) || (next.closedTargets || []).includes(target)) continue;
      next = applyPaperTargetClosure(paper, next, levelSignal, target, level);
      if (next.remainingFraction <= PAPER_MIN_REMAINING_FRACTION) break;
    }
    if (next.remainingFraction <= PAPER_MIN_REMAINING_FRACTION) continue;

    const reachedTargets = new Set((next.reached || []).map(String));
    for (const target of ["TP1", "TP2", "TP3"]) {
      if (reachedTargets.has(target) && !(next.closedTargets || []).includes(target)) {
        next = applyPaperTargetClosure(paper, next, signal, target, paperTargetPrice(signal, target, next.currentPrice));
      }
    }

    if (next.remainingFraction <= PAPER_MIN_REMAINING_FRACTION) continue;

    if (paperProtectionWasHit(next)) {
      const closed = closePaperPosition(
        next,
        { ...(signal || {}), status: "PROTECTED_WIN", closePrice: next.protectedPrice, closedAt: new Date().toISOString() },
        next.remainingFraction,
        "TP1_PROTECTION"
      );
      paper.closed.unshift(closed);
      continue;
    }

    if (signal && signal.status === "WIN" && !(next.closedTargets || []).includes("TP3")) {
      next = applyPaperTargetClosure(paper, next, signal, "TP3", paperTargetPrice(signal, "TP3", next.currentPrice));
    }

    if (next.remainingFraction <= PAPER_MIN_REMAINING_FRACTION) continue;

    if (signal && !["OPEN", "PARTIAL_WIN", "WIN"].includes(signal.status)) {
      const protectionExit = next.protectionActive && (next.closedTargets || []).includes("TP1");
      const closePrice = protectionExit ? next.protectedPrice : Number(signal.closePrice || next.currentPrice || next.entry);
      const closed = closePaperPosition(
        next,
        { ...signal, status: protectionExit ? "PROTECTED_WIN" : signal.status, closePrice, closedAt: signal.closedAt || new Date().toISOString() },
        next.remainingFraction,
        protectionExit ? "TP1_PROTECTION" : "FINAL"
      );
      paper.closed.unshift(closed);
    } else {
      stillOpen.push(next);
    }
  }
  paper.open = stillOpen.slice(0, 50);
  paper.closed = paper.closed.slice(0, 250);
  paper.updatedAt = new Date().toISOString();
  return recalculatePaperPortfolio(paper, marketMap);
}

function closePaperPosition(position, signal, closeFraction = 1, closeTarget = "FINAL") {
  const base = normalizePaperPosition(position);
  const fraction = clamp(Number(closeFraction) || base.remainingFraction || 1, 0, base.remainingFraction || 1);
  const exitPrice = Number(signal.closePrice || base.currentPrice || base.entry);
  const direction = base.side === "LONG" ? 1 : -1;
  const closedNotionalUsd = (base.originalNotionalUsd || base.notionalUsd) * fraction;
  const closedMarginUsd = (base.originalMarginUsd || base.marginUsd) * fraction;
  const grossPnl = closedNotionalUsd * ((exitPrice - base.entry) / base.entry) * direction;
  const estimatedFees = closedNotionalUsd * 0.0012;
  return {
    ...base,
    closeTarget,
    closedFraction: roundMoney(fraction * 100),
    marginUsd: roundMoney(closedMarginUsd),
    notionalUsd: roundMoney(closedNotionalUsd),
    exitPrice,
    closedAt: signal.closedAt || new Date().toISOString(),
    status: signal.status,
    grossPnl: roundMoney(grossPnl),
    estimatedFees: roundMoney(estimatedFees),
    netPnl: roundMoney(grossPnl - estimatedFees),
    roePercent: clampPaperRoe(closedMarginUsd ? ((grossPnl - estimatedFees) / closedMarginUsd) * 100 : 0)
  };
}

function recalculatePaperPortfolio(paper, marketMap) {
  const realizedPnl = paper.closed.reduce((sum, item) => sum + (Number(item.netPnl) || 0), 0);
  let unrealizedPnl = 0;
  paper.open = paper.open.map((rawPosition) => {
    const position = normalizePaperPosition(rawPosition);
    const market = marketMap?.get(String(position.symbol).split("/")[0]);
    const currentPrice = Number(market?.price || position.currentPrice || position.entry);
    const direction = position.side === "LONG" ? 1 : -1;
    const rawMove = ((currentPrice - position.entry) / position.entry) * direction;
    const rawRoe = position.marginUsd ? ((position.notionalUsd * rawMove - position.notionalUsd * 0.0012) / position.marginUsd) * 100 : 0;
    const priceLooksWrong = !Number.isFinite(rawRoe) || Math.abs(rawRoe) > PAPER_MAX_REASONABLE_ROE;
    const gross = priceLooksWrong ? 0 : position.notionalUsd * rawMove;
    const estimatedFees = priceLooksWrong ? 0 : position.notionalUsd * 0.0012;
    const net = gross - estimatedFees;
    unrealizedPnl += net;
    return {
      ...position,
      currentPrice,
      dataQuality: priceLooksWrong ? "price_check" : "ok",
      unrealizedPnl: roundMoney(net),
      roePercent: priceLooksWrong ? 0 : clampPaperRoe(rawRoe)
    };
  });
  paper.realizedPnl = roundMoney(realizedPnl);
  paper.unrealizedPnl = roundMoney(unrealizedPnl);
  paper.balance = roundMoney(paper.startingBalance + realizedPnl);
  paper.equity = roundMoney(paper.balance + unrealizedPnl);
  paper.maxDrawdownPercent = calculatePaperDrawdown(paper.startingBalance, [...paper.closed].reverse());
  const outcomes = summarizePaperPositionOutcomes(paper.closed, paper.open);
  paper.closedLegs = paper.closed.length;
  paper.trades = outcomes.trades;
  paper.wins = outcomes.wins;
  paper.losses = outcomes.losses;
  paper.flat = outcomes.flat;
  paper.winRate = outcomes.winRate;
  paper.performanceAudit = auditPaperPerformance(paper.closed, paper.open);
  return paper;
}

export function summarizePaperPositionOutcomes(closed = [], open = []) {
  const openSignalIds = new Set((Array.isArray(open) ? open : []).map((item) => String(item?.signalId || "")).filter(Boolean));
  const positions = new Map();
  for (const leg of Array.isArray(closed) ? closed : []) {
    const signalId = String(leg?.signalId || "");
    if (!signalId) continue;
    const current = positions.get(signalId) || { signalId, netPnl: 0, legs: 0 };
    current.netPnl += Number(leg?.netPnl) || 0;
    current.legs += 1;
    positions.set(signalId, current);
  }
  const completed = [...positions.values()].filter((position) => !openSignalIds.has(position.signalId));
  const wins = completed.filter((position) => position.netPnl > 0).length;
  const losses = completed.filter((position) => position.netPnl < 0).length;
  const flat = completed.length - wins - losses;
  return {
    trades: completed.length,
    wins,
    losses,
    flat,
    winRate: completed.length ? roundMoney((wins / completed.length) * 100) : 0
  };
}

function calculatePaperDrawdown(startingBalance, trades) {
  let equity = startingBalance;
  let peak = startingBalance;
  let maxDrawdown = 0;
  for (const trade of trades) {
    equity += Number(trade.netPnl) || 0;
    peak = Math.max(peak, equity);
    if (peak > 0) maxDrawdown = Math.max(maxDrawdown, ((peak - equity) / peak) * 100);
  }
  return roundMoney(maxDrawdown);
}

function clampPaperRoe(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return roundMoney(clamp(number, -100, PAPER_MAX_REASONABLE_ROE));
}

function roundMoney(value) {
  return Number.isFinite(value) ? Number(value.toFixed(2)) : 0;
}

function calculateStats(open, history) {
  const tpSuccesses = history.filter((signal) => signal.reached?.includes("TP1")).length;
  const closedWins = history.filter((signal) => ["WIN", "PROTECTED_WIN", "PARTIAL_WIN"].includes(signal.status)).length;
  const invalidated = history.filter((signal) => (
    ["INVALIDATED", "REVERSAL", "SL"].includes(signal.status)
    && !signal.reached?.includes("TP1")
  )).length;
  const ambiguous = history.filter((signal) => signal.status === "AMBIGUOUS").length;
  const protectedWins = history.filter((signal) => signal.status === "PROTECTED_WIN").length;
  const stale = history.filter((signal) => signal.status === "STALE").length;
  const decided = closedWins + invalidated;
  return {
    open: open.length,
    total: history.length,
    wins: tpSuccesses,
    closedWins,
    losses: invalidated,
    invalidated,
    ambiguous,
    protectedWins,
    stale,
    decided,
    tp1: tpSuccesses,
    winRate: decided ? Number(((closedWins / decided) * 100).toFixed(1)) : 0,
    learningReady: decided >= 12
  };
}

async function sendCycleNotifications(signals, events, context = {}) {
  if (!telegramSignalsEnabled()) {
    return { configured: false, disabled: true, attempted: 0, sent: 0, errors: 0, heartbeatSent: false, dailyReportSent: false };
  }
  const token = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const chatId = String(process.env.TELEGRAM_CHAT_ID || "").trim();
  let resultsChatId = "";
  let resultsThreadId = 0;
  try {
    const storedTarget = await redisRequest("pipeline", [["GET", "jamd:telegram:resultsChat"], ["GET", "jamd:telegram:resultsThread"]]);
    resultsChatId = String(storedTarget?.[0]?.result || "").trim();
    resultsThreadId = Number(storedTarget?.[1]?.result) || 0;
  } catch {}
  if (!token || !chatId) {
    return { configured: false, attempted: 0, sent: 0, errors: 0, heartbeatSent: false };
  }
  let attempted = 0;
  let sent = 0;
  let errors = 0;
  let heartbeatSent = false;
  let dailyReportSent = false;
  for (const signal of signals) {
 if (signal.telegramEligible !== true) continue;
    const dedupKey = notificationKey("signal", signal.id);
    if (!await claimNotification(dedupKey)) continue;
    attempted += 1;
    try {
      const telegramResult = await sendTelegram(token, chatId, formatSignalMessage(signal));
      const messageId = telegramMessageId(telegramResult);
      if (messageId) {
        signal.telegramMessageId = messageId;
        signal.telegramSentAt = new Date().toISOString();
      }
      sent += 1;
    } catch {
      await releaseNotification(dedupKey).catch(() => {});
      errors += 1;
    }
  }
  for (const event of events) {
    if (event.signal?.telegramEligible !== true) continue;
    if (["STALE", "EXPIRED", "SL"].includes(event.type)) continue;
    const dedupKind = ["SECURE", "PROFIT_LOCKED"].includes(event.type) ? "PROTECTION" : event.type;
    const dedupKey = notificationKey(dedupKind, event.signal?.id);
    if (!await claimNotification(dedupKey)) continue;
    attempted += 1;
    try {
      await sendTelegram(token, resultsChatId || chatId, formatEventMessage(event), {
        replyToMessageId: resultsThreadId ? 0 : event.signal?.telegramMessageId,
        threadId: resultsThreadId || 0
      });
      sent += 1;
    } catch {
      await releaseNotification(dedupKey).catch(() => {});
      errors += 1;
    }
  }
  if (context.dailyReportDue) {
    const dailyKey = notificationKey("daily-report", context.reportDate || dailyReportKey());
    if (await claimNotification(dailyKey)) {
      attempted += 1;
      try {
        await sendTelegram(token, chatId, formatDailyReportMessage(context));
        sent += 1;
        dailyReportSent = true;
      } catch {
        await releaseNotification(dailyKey).catch(() => {});
        errors += 1;
      }
    }
  }
  if (!attempted && context.heartbeatDue) {
    attempted += 1;
    try {
      await sendTelegram(token, chatId, formatHeartbeatMessage(context));
      sent += 1;
      heartbeatSent = true;
    } catch {
      errors += 1;
    }
  }
  return { configured: true, attempted, sent, errors, heartbeatSent, dailyReportSent };
}

function notificationKey(kind, id) {
  const safe = `${kind}:${id || "unknown"}`.replace(/[^a-zA-Z0-9:_-]/g, "_").slice(0, 180);
  return `${TELEGRAM_DEDUP_PREFIX}:${safe}`;
}

async function claimNotification(key) {
  const result = await redisRequest("pipeline", [["SET", key, "1", "NX", "EX", 2592000]]);
  return result?.[0]?.result === "OK";
}

async function releaseNotification(key) {
  await redisRequest("pipeline", [["DEL", key]]);
}

export async function sendTelegram(token, chatId, text, options = {}) {
  const body = {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true
  };
  const threadId = Number(options.threadId || 0);
  if (threadId > 0) body.message_thread_id = threadId;
  const replyToMessageId = Number(options.replyToMessageId || 0);
  if (replyToMessageId > 0) {
    body.reply_to_message_id = replyToMessageId;
    body.allow_sending_without_reply = true;
  }
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({}));
  if (response.ok && payload?.ok !== false && !options.replyToMessageId && !threadId) {
    const extras = String(process.env.TELEGRAM_SIGNAL_TARGETS || "").split(",").map(value => value.trim()).filter(Boolean).filter(entry => entry.split(":")[0] !== String(chatId));
    for (const entry of extras) {
      const [chat, thread] = entry.split(":");
      try {
        await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true, ...(thread ? { message_thread_id: Number(thread) } : {}) })
        });
      } catch {}
    }
  }
  if (!response.ok || payload?.ok === false) {
    throw new Error(payload?.description || `Telegram ${response.status}`);
  }
  return payload;
}

function telegramMessageId(payload) {
  return Number(payload?.result?.message_id || payload?.message_id || 0) || null;
}

function formatSignalMessage(signal) {
  const direction = signal.side === "LONG" ? "\u{1F7E2}" : "\u{1F534}";
  const lowCapWarning = signal.marketCap > 0 && signal.marketCap < 250_000_000
    ? `\u{26A0}\u{FE0F} <b>${signal.marketCap < 50_000_000 ? "MICRO CAP" : "SMALL CAP"}:</b> extra volatility and slippage risk.`
    : "";
  const unknownCapWarning = signal.riskFlags?.includes("MARKET_CAP_UNAVAILABLE")
    ? "\u{26A0}\u{FE0F} Market cap unavailable; stricter liquidity filters were required."
    : "";
  const technical = (signal.reasons || [])
    .filter((reason) => /^(RSI|4h RSI|ADX|Volume|Spread|Funding|ATR|6h)/.test(reason))
    .slice(0, 6)
    .join(" | ");
  return [
    `\u{1F680} <b>JamdDmaj Pro Signal</b>`,
    formatMarketDirectionMessage(signal.marketDirection, signal.marketAlignment),
    `${direction} <b>${escapeHtml(signal.symbol)} | ${signal.side}</b>`,
    signal.setupType === "fast-reversal"
      ? `\u{26A1} <b>Fast reversal:</b> the previous call flipped before TP/SL; this is a paper/watch signal, not a forced live order.`
      : "",
    `\u{1F3F7}\u{FE0F} ${escapeHtml(signal.category)} | ${signal.confidence} ${signal.score}/${signal.maxScore}`,
    `\u{1F9EE} Score: raw ${formatNumber(signal.rawScore || signal.score, 1)} -> final ${formatNumber(signal.score, 1)} | Telegram ${signal.telegramEligible === false ? "watch" : "yes"} | Bitget auto: ${signal.bitgetEligible ? "READY" : "NO (watch only)"}`,
    `\u{1F3DB}\u{FE0F} Venue: ${escapeHtml((signal.venues || [signal.venue]).filter(Boolean).join(" + ") || "available exchange")}`,
    `\u{1F4CA} Market cap: ${signal.marketCap ? `$${formatCompact(signal.marketCap)}${signal.marketCapRank ? ` (#${signal.marketCapRank})` : ""}` : "unavailable"}`,
    `\u{1F4B5} Plan: $${formatNumber(signal.plannedUsd, 2)} at ${formatNumber(signal.leverage, 0)}x leverage (signal plan; AUTO uses saved settings)`,
    `\u{1F3AF} <b>Entry:</b> <code>${formatPrice(signal.entry)}</code>${signal.entryType === "pullback-0.2atr" ? " (limit Â· 0.2 ATR pullback)" : " (market)"}`,
    `\u{2705} <b>TP:</b> <code>${formatPrice(signal.tp1)}</code> | <code>${formatPrice(signal.tp2)}</code> | <code>${formatPrice(signal.tp3)}</code>`,
    `\u{1F6A7} Suggested invalidation: <code>${formatPrice(signal.sl)}</code>`,
    `\u{1F50E} Monitoring window: ${formatDate(signal.validUntil)}`,
    lowCapWarning,
    unknownCapWarning,
    signal.learning?.label ? `\u{1F393} <b>Learning:</b> ${escapeHtml(signal.learning.label)}` : "",
    technical ? `\u{1F9E0} <b>Technical:</b> ${escapeHtml(technical)}` : "",
    signal.bitgetEligible
      ? "\u{26A0}\u{FE0F} Published signal. JamdDmaj AUTO may execute it under your saved settings."
      : "\u{26A0}\u{FE0F} Watch/study signal. JamdDmaj AUTO will NOT execute this one because it did not pass the Bitget execution filter."
  ].filter(Boolean).join("\n");
}

function formatEventMessage(event) {
  const labels = {
    TP1: "\u{2705} TP1 reached",
    TP2: "\u{2705}\u{2705} TP2 reached",
    TP3: "\u{1F3C6} TP3 reached - call completed",
    SECURE: "\u{1F512} Profit protection suggested",
    PROFIT_LOCKED: "\u{1F4B0} Protected level reached in profit",
    REVERSAL_PROFIT: "\u{1F504} Trend reversed while the call was profitable",
    REVERSAL: "\u{1F504} Trend flip detected - closed before TP/SL",
    INVALIDATED: "\u{1F6A7} Suggested invalidation reached",
    PARTIAL_WIN: "\u{1F4B5} Monitoring closed after partial targets",
    AMBIGUOUS: "\u{26AA} Ambiguous candle - excluded from statistics"
  };
  const signal = event.signal;
  const elapsed = Math.max(0, Date.now() - Date.parse(signal.createdAt));
  return [
    `<b>${labels[event.type] || escapeHtml(event.type)}</b>`,
    `${escapeHtml(signal.symbol)} | ${signal.side}`,
    `Created: ${formatDate(signal.createdAt)}`,
    `Elapsed: ${formatDuration(elapsed)}`,
    `Entry: <code>${formatPrice(signal.entry)}</code>`,
    event.type === "SECURE" || event.type === "PROFIT_LOCKED"
      ? `Suggested protected level: <code>${formatPrice(signal.protectedPrice)}</code> (about +${formatNumber(signal.protectionLockRoe || DEFAULT_PROTECTION_LOCK_ROE, 1)}% ROE at ${formatNumber(signal.leverage || 10, 0)}x before fees)`
      : "",
    event.type === "REVERSAL" || event.type === "REVERSAL_PROFIT"
      ? `New bias: <b>${escapeHtml(signal.reversalSide)}</b>. A fast-reversal signal is generated for paper/watch review; it is not forced into a live order.`
      : "",
    event.type === "REVERSAL" || event.type === "REVERSAL_PROFIT"
      ? `Exit: <code>${formatPrice(signal.closePrice)}</code> before TP/SL. Why: 15m/1h trend flipped; waiting for the old invalidation risked a stop.`
      : "",
  ].filter(Boolean).join("\n");
}

function formatHeartbeatMessage(context) {
  return [
    "\u{1F7E2} <b>JamdDmaj Pro 24/7 active</b>",
    formatMarketDirectionMessage(context.marketDirection),
    `\u{1F50E} Last cycle: ${Number(context.assetsRead) || 0}/${Number(context.universeSize) || 0} markets analyzed`,
    `\u{1F4C2} Open calls monitored: ${Number(context.openCalls) || 0}`,
    "No new setup passed every quality filter in this cycle. The server continues without the app open."
  ].join("\n");
}

export function formatDailyReportMessage(context = {}) {
  const stats = context.stats || {};
  const learning = context.learning || {};
  const executor = context.executor || {};
  const strong = (learning.strong || []).slice(0, 3).map(formatLearningBucketLine);
  const weak = (learning.weak || []).slice(0, 3).map(formatLearningBucketLine);
  const cooldown = (learning.cooldown || []).slice(0, 3).map(formatLearningBucketLine);
  return [
    "\u{1F4CA} <b>JamdDmaj Pro daily learning report</b>",
    `Date: ${escapeHtml(context.reportDate || dailyReportKey())}`,
    formatMarketDirectionMessage(context.marketDirection),
    `Open: ${Number(stats.open || context.openCalls || 0)} | decided: ${Number(stats.decided || 0)} | verified win rate: ${formatNumber(stats.winRate || learning.winRate || 0, 1)}%`,
    `Learning: ${learning.ready ? "active" : "warming up"} | samples: ${Number(learning.decided || learning.samples || 0)}`,
    `Score gates: Telegram ${Math.max(12, Number(learning.telegramMinScore || TELEGRAM_SIGNAL_MIN_SCORE))}+ | Bitget ${Math.max(BITGET_EXECUTION_MIN_SCORE, Number(executor.bitgetMinScore) || 0)}+ | AUTO ADX ${BITGET_EXECUTION_MIN_ADX}+`,
    formatExecutorExecutionLine(context.executorStatus),
    strong.length ? "\u{2705} What works: " + strong.join(" | ") : "\u{2705} What works: no pattern with enough samples yet",
    weak.length ? "\u{26A0}\u{FE0F} What to improve: " + weak.join(" | ") : "\u{26A0}\u{FE0F} What to improve: no statistically strong weakness detected yet",
    cooldown.length ? "\u{23F8}\u{FE0F} Auto-cooldown: " + cooldown.join(" | ") : "",
    "\u{1F52C} Next tests: collect 30+ A/B samples; test ADX 28+, volume floor and candle-close confirmation before changing live risk.",
    "Source: closed scanner signals measured against TP1/SL. Phoenix AUTO outcomes are tracked separately."
  ].filter(Boolean).join("\n");
}

function englishMarketDirectionLabel(value) {
  const label = String(value || "").trim().toUpperCase();
  if (label.includes("FUERTEMENTE") && label.includes("ALCISTA")) return "STRONGLY BULLISH";
  if (label.includes("FUERTEMENTE") && label.includes("BAJISTA")) return "STRONGLY BEARISH";
  if (label.includes("ALCISTA")) return "BULLISH";
  if (label.includes("BAJISTA")) return "BEARISH";
  if (label.includes("MIXTA") || label.includes("SIN DIRECCION")) return "MIXED / NO CLEAR DIRECTION";
  if (label === "NEUTRAL") return "NEUTRAL";
  return label || "MIXED / NO CLEAR DIRECTION";
}

function formatMarketDirectionMessage(direction = {}, alignment = "") {
  const bias = direction?.bias || "mixed";
  const icon = bias === "bullish" ? "\u{1F7E2}" : bias === "bearish" ? "\u{1F534}" : "\u{26AA}";
  const alignmentText = alignment === "with-market"
    ? " | setup WITH market"
    : alignment === "counter-market" ? " | setup AGAINST market" : "";
  return `${icon} <b>Market bias:</b> ${escapeHtml(englishMarketDirectionLabel(direction?.label))} | score ${formatSigned(direction?.score || 0)} | breadth ${formatNumber(direction?.bullishPercent || 0, 0)}% bullish / ${formatNumber(direction?.bearishPercent || 0, 0)}% bearish${alignmentText}`;
}


function formatLearningBucketLine(bucket = {}) {
  const raw = String(bucket.key || "pattern");
  const hour = raw.match(/^hour:(\d{1,2})$/);
  const label = hour ? `Hour ${hour[1]} UTC` : raw.replace(/^(symbolSide|categorySide|symbol|category):/, "");
  return `${escapeHtml(label)} ${formatNumber(bucket.winRate || 0, 1)}%/${Number(bucket.samples || 0)}`;
}

function formatExecutorExecutionLine(status = {}) {
  if (!status || typeof status !== "object") return "";
  const decisions = status.decisions || {};
  const mode = String(status.mode || "unknown").toUpperCase();
  const paused = status.livePaused === true ? "paused" : "running";
  const ready = Number(decisions.executableSignals || 0);
  const total = Number(decisions.totalSignals || 0);
  const open = Number(status.openCount || 0);
  return `AUTO: ${mode} | ${paused} | Bitget-ready ${ready}/${total} | open ${open} | no Bitget-ready signal means no live entry`;
}

export function dailyReportKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date(date));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "JamdDmaj-Pro-Scanner/1.33" }
    });
    if (!response.ok) throw new Error(`Market ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function mapWithConcurrency(values, limit, mapper) {
  const results = Array(values.length);
  let cursor = 0;
  async function worker() {
    while (cursor < values.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(values[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, worker));
  return results;
}

function normalizeConfig(value) {
  const protectionTriggerRoe = clamp(Number(value?.protectionTriggerRoe) || DEFAULT_PROTECTION_TRIGGER_ROE, 0.5, 50);
  const protectionLockRoe = clamp(
    Number(value?.protectionLockRoe) || DEFAULT_PROTECTION_LOCK_ROE,
    0.1,
    Math.max(0.1, protectionTriggerRoe - 0.1)
  );
  return {
    enabled: value?.enabled === true,
    livePaused: value?.livePaused === true,
    quality: value?.quality === "AB" ? "AB" : "A",
    cooldownMinutes: clamp(Number(value?.cooldownMinutes) || 90, 15, 360),
    lossCooldownHours: clamp(Number(value?.lossCooldownHours) || 6, 1, 72),
    maxSignalsPerRun: clamp(Math.round(Number(value?.maxSignalsPerRun) || 3), 1, 6),
    plannedUsd: clamp(Number(value?.plannedUsd) || 25, 5, 100000),
    leverage: clamp(Math.round(Number(value?.leverage) || 10), 1, 50),
    protectionTriggerRoe,
    protectionLockRoe,
    paperEnabled: value?.paperEnabled !== false,
    paperStartingBalance: clamp(Number(value?.paperStartingBalance) || 1000, 100, 1_000_000),
    paperRiskPercent: clamp(Number(value?.paperRiskPercent) || 0.5, 0.1, 5),
    paperMaxOpen: clamp(Number(value?.paperMaxOpen) || 2, 1, 10),
    paperLeverage: clamp(Number(value?.paperLeverage) || Number(value?.leverage) || 10, 1, 50),
    maxDailyLossUsd: clamp(Number(value?.maxDailyLossUsd) || 25, 1, 100000),
    maxDailyLossPercent: clamp(Number(value?.maxDailyLossPercent) || 3, 0.1, 100),
    maxConsecutiveLosses: clamp(Math.round(Number(value?.maxConsecutiveLosses) || 2), 1, 20),
    maxTradesPerDay: clamp(Math.round(Number(value?.maxTradesPerDay) || 3), 1, 100),
    maxLiveOpen: clamp(Math.round(Number(value?.maxLiveOpen) || 1), 1, 10),
    maxNewOrdersPerRun: clamp(Math.round(Number(value?.maxNewOrdersPerRun) || 1), 1, 10),
    maxLiveMarginUsd: clamp(Number(value?.maxLiveMarginUsd) || 35, 1, 1000),
    fixedMarginUsd: clamp(Number(value?.fixedMarginUsd) || 0, 0, 1000),
    minLiveScore: clamp(Math.round(Number(value?.minLiveScore) || 10), 8, 20),
    strictRegimeMinScore: clamp(Math.round(Number(value?.strictRegimeMinScore) || Number(value?.minLiveScore) || 10), 8, 20),
    minLiveLiquidityUsd: clamp(Number(value?.minLiveLiquidityUsd) || 0, 0, 1_000_000_000),
    traderProfile: normalizeTraderProfile(value?.traderProfile),
    maxEntryDriftPercent: clamp(Number(value?.maxEntryDriftPercent) || 1.2, 0.1, 50),
    weakPatternCooldownHours: clamp(Number(value?.weakPatternCooldownHours) || 12, 1, 168),
    learningMinSamples: clamp(Math.round(Number(value?.learningMinSamples) || 5), 3, 100),
    allowMemeLive: value?.allowMemeLive !== false,
    defensiveMaxLeverage: clamp(Math.round(Number(value?.defensiveMaxLeverage) || 10), 1, 20),
    defensiveMaxMarginUsd: clamp(Number(value?.defensiveMaxMarginUsd) || 10, 1, 1000),
    exitManager: value?.exitManager !== false,
    exitProtectionTriggerRoe: clamp(Number(value?.exitProtectionTriggerRoe) || 10, 1, 100),
    exitProtectionLockRoe: clamp(Number(value?.exitProtectionLockRoe) || 2, 0.1, 50),
    exitCloseOnReversal: value?.exitCloseOnReversal !== false,
    exitFastReversal: value?.exitFastReversal !== false
  };
}

function buildExecutorPolicy(config = {}) {
  return {
    livePaused: config.livePaused === true,
    maxOpen: Number(config.maxLiveOpen) || 1,
    maxNewOrdersPerRun: Number(config.maxNewOrdersPerRun) || 1,
    maxLiveMarginUsd: Number(config.maxLiveMarginUsd) || 35,
    fixedMarginUsd: Number(config.fixedMarginUsd) || 0,
    minScore: Number(config.minLiveScore) || TELEGRAM_SIGNAL_MIN_SCORE,
    strictRegimeMinScore: Number(config.strictRegimeMinScore) || Number(config.minLiveScore) || TELEGRAM_SIGNAL_MIN_SCORE,
    minLiquidityUsd: Number(config.minLiveLiquidityUsd) || 0,
    traderProfile: normalizeTraderProfile(config.traderProfile),
    maxEntryDriftPercent: Number(config.maxEntryDriftPercent) || 1.2,
    weakPatternCooldownHours: Number(config.weakPatternCooldownHours) || 12,
    learningMinSamples: Number(config.learningMinSamples) || 5,
    allowMemeLive: config.allowMemeLive !== false,
    defensiveMaxLeverage: Number(config.defensiveMaxLeverage) || 10,
    defensiveMaxMarginUsd: Number(config.defensiveMaxMarginUsd) || 10,
    exitManager: config.exitManager !== false,
    exitProtectionTriggerRoe: Number(config.exitProtectionTriggerRoe) || 10,
    exitProtectionLockRoe: Number(config.exitProtectionLockRoe) || 2,
    exitCloseOnReversal: config.exitCloseOnReversal !== false,
    maxDailyLossUsd: Number(config.maxDailyLossUsd) || 25,
    maxDailyLossPercent: Number(config.maxDailyLossPercent) || 3,
    maxConsecutiveLosses: Number(config.maxConsecutiveLosses) || 2,
    maxTradesPerDay: Number(config.maxTradesPerDay) || 3,
    telegramMinScore: TELEGRAM_SIGNAL_MIN_SCORE,
    bitgetMinScore: Math.max(BITGET_EXECUTION_MIN_SCORE, Number(config.minLiveScore) || 0),
    updatedAt: new Date().toISOString()
  };
}

function normalizeExecutorStatus(value) {
  const mode = String(value?.mode || "unknown").toLowerCase();
  return {
    mode: ["off", "dry-run", "live", "unknown"].includes(mode) ? mode : "unknown",
    clientConnector: value?.clientConnector === true,
    livePaused: value?.livePaused === true,
    ok: value?.ok === true,
    lastRunAt: value?.lastRunAt || value?.receivedAt || null,
    receivedAt: value?.receivedAt || null,
    openCount: Number(value?.openCount || 0),
    dailyRealizedPnl: Number(value?.dailyRealizedPnl || 0),
    liveUnrealizedPnl: Number(value?.liveUnrealizedPnl || 0),
    dailyTrades: Number(value?.dailyTrades || 0),
    consecutiveLosses: Number(value?.consecutiveLosses || 0),
    lastError: String(value?.lastError || "").slice(0, 300),
    lastAction: String(value?.lastAction || "").slice(0, 300),
    exitSafetyBlockReason: String(value?.exitSafetyBlockReason || "").slice(0, 300),
    bitgetSynced: value?.bitgetSynced === true,
    manualOrderVersion: Number(value?.manualOrderVersion || 0),
    terminalOrderVersion: Number(value?.terminalOrderVersion || 0),
    marginMode: value?.marginMode === "isolated" ? "isolated" : "unknown",
    productType: value?.productType === "USDT-FUTURES" ? "USDT-FUTURES" : "unknown",
    entrySource: ["all", "manual-only"].includes(value?.entrySource) ? value.entrySource : "unknown",
    effectivePolicy: value?.effectivePolicy && typeof value.effectivePolicy === "object" ? {
      maxOpen: Number(value.effectivePolicy.maxOpen || 0),
      maxNewOrdersPerRun: Number(value.effectivePolicy.maxNewOrdersPerRun || 0),
      maxLiveMarginUsd: Number(value.effectivePolicy.maxLiveMarginUsd || 0),
      fixedMarginUsd: Number(value.effectivePolicy.fixedMarginUsd || 0),
      minScore: Number(value.effectivePolicy.minScore || 0),
      strictRegimeMinScore: Number(value.effectivePolicy.strictRegimeMinScore || 0),
      traderProfile: normalizeTraderProfile(value.effectivePolicy.traderProfile),
      maxEntryDriftPercent: Number(value.effectivePolicy.maxEntryDriftPercent || 0)
    } : null,
    accountRisk: normalizeExecutorAccountRisk(value?.accountRisk),
    decisions: normalizeExecutorDecisions(value?.decisions),
    aiExperiment: normalizeAiExperiment(value?.aiExperiment),
    symbolLearning: Array.isArray(value?.symbolLearning) ? value.symbolLearning.slice(0, 8) : [],
    categoryLearning: Array.isArray(value?.categoryLearning) ? value.categoryLearning.slice(0, 8) : [],
    rejectedSymbols: Array.isArray(value?.rejectedSymbols) ? value.rejectedSymbols.slice(0, 8) : [],
    recentOrders: Array.isArray(value?.recentOrders) ? value.recentOrders.slice(0, 8).map(normalizeExecutorOrder) : [],
    recentOutcomeEvents: Array.isArray(value?.recentOutcomeEvents) ? value.recentOutcomeEvents.slice(0, 12) : [],
    remotePositions: Array.isArray(value?.remotePositions) ? value.remotePositions.slice(0, 8) : [],
    lastDryRunSignal: value?.lastDryRunSignal ? normalizeExecutorOrder(value.lastDryRunSignal) : null,
    lastLiveSignal: value?.lastLiveSignal ? normalizeExecutorOrder(value.lastLiveSignal) : null,
    executorLearning: normalizeExecutorLearning(value?.executorLearning),
    marketDirection: normalizeMarketDirection(value?.marketDirection),
    marketGate: value?.marketGate && typeof value.marketGate === "object" ? {
      regime: String(value.marketGate.regime || "").slice(0, 80),
      fearGreed: Number(value.marketGate.fearGreed || 0) || null,
      marketCapChange24h: Number(value.marketGate.marketCapChange24h || 0),
      bitcoinDominance: Number(value.marketGate.bitcoinDominance || 0),
      riskOff: value.marketGate.riskOff === true,
      extremeFear: value.marketGate.extremeFear === true,
      strictMinScore: Number(value.marketGate.strictMinScore || 0),
      defensiveMaxLeverage: Number(value.marketGate.defensiveMaxLeverage || 0),
      defensiveMaxMarginUsd: Number(value.marketGate.defensiveMaxMarginUsd || 0)
    } : null,
    exitManager: {
      ready: value?.exitManager?.ready === true,
      enabled: value?.exitManager?.enabled === true,
      entryOnly: value?.exitManager?.entryOnly === true,
      protectionTriggerRoe: Number(value?.exitManager?.protectionTriggerRoe || 0),
      protectionLockRoe: Number(value?.exitManager?.protectionLockRoe || 0),
      closeOnReversal: value?.exitManager?.closeOnReversal !== false,
      lastAction: String(value?.exitManager?.lastAction || "").slice(0, 240),
      note: String(value?.exitManager?.note || "").slice(0, 240)
    }
  };
}

function normalizeAiExperiment(value) {
  if (!value || typeof value !== "object") return null;
  const bucket = (item = {}) => ({
    candidates: Number(item.candidates || 0),
    wins: Number(item.wins || 0),
    losses: Number(item.losses || 0),
    decided: Number(item.decided || 0),
    winRate: Number(item.winRate || 0)
  });
  return {
    enabled: value.enabled === true,
    simulationOnly: value.simulationOnly === true,
    baseline: bucket(value.baseline),
    ai: bucket(value.ai),
    topRejections: Array.isArray(value.topRejections)
      ? value.topRejections.slice(0, 4).map((item) => ({
        reason: String(item?.reason || "").slice(0, 160),
        count: Number(item?.count || 0)
      }))
      : [],
    updatedAt: value.updatedAt || null
  };
}

function normalizeMarketDirection(value) {
  if (!value || typeof value !== "object") return null;
  const bias = ["bullish", "bearish", "mixed"].includes(String(value.bias || "").toLowerCase())
    ? String(value.bias).toLowerCase()
    : "mixed";
  return {
    bias,
    strength: String(value.strength || "mixed").slice(0, 20),
    label: String(value.label || "MIXTA / SIN DIRECCION CLARA").slice(0, 80),
    score: Number(value.score || 0),
    bullishPercent: Number(value.bullishPercent || 0),
    bearishPercent: Number(value.bearishPercent || 0),
    mixedPercent: Number(value.mixedPercent || 0),
    samples: Number(value.samples || 0),
    updatedAt: value.updatedAt || null
  };
}

function normalizeTraderProfile(value) {
  const profile = String(value || "balanced").trim().toLowerCase();
  return ["conservative", "balanced", "aggressive"].includes(profile) ? profile : "balanced";
}

function normalizeExecutorDecisions(value = {}) {
  return {
    totalSignals: Number(value?.totalSignals || 0),
    newSignals: Number(value?.newSignals || 0),
    recentOpenSignals: Number(value?.recentOpenSignals || 0),
    totalEvents: Number(value?.totalEvents || 0),
    executableSignals: Number(value?.executableSignals || 0),
    topRanked: Array.isArray(value?.topRanked) ? value.topRanked.slice(0, 5).map((item) => ({
      pair: String(item?.pair || "").slice(0, 40),
      side: String(item?.side || "").slice(0, 10),
      score: Number(item?.score || 0),
      rank: Number(item?.rank || 0),
      reason: String(item?.reason || "").slice(0, 160)
    })) : [],
    rejected: value?.rejected && typeof value.rejected === "object" ? value.rejected : {},
    examples: Array.isArray(value?.examples) ? value.examples.slice(0, 6) : [],
    updatedAt: value?.updatedAt || null
  };
}

function normalizeExecutorLearning(value = {}) {
  return {
    day: String(value?.day || "").slice(0, 20),
    runs: Number(value?.runs || 0),
    liveOrders: Number(value?.liveOrders || 0),
    lesson: String(value?.lesson || "").slice(0, 240),
    topRejects: Array.isArray(value?.topRejects) ? value.topRejects.slice(0, 5) : [],
    examples: Array.isArray(value?.examples) ? value.examples.slice(0, 5) : [],
    outcomes: {
      wins: Number(value?.outcomes?.wins || 0),
      losses: Number(value?.outcomes?.losses || 0),
      slLosses: Number(value?.outcomes?.slLosses || 0),
      reversalLosses: Number(value?.outcomes?.reversalLosses || 0),
      profitGivebacks: Number(value?.outcomes?.profitGivebacks || 0),
      topLossReasons: Array.isArray(value?.outcomes?.topLossReasons) ? value.outcomes.topLossReasons.slice(0, 4) : [],
      lossExamples: Array.isArray(value?.outcomes?.lossExamples) ? value.outcomes.lossExamples.slice(0, 5) : [],
      comparison: normalizeOutcomeComparison(value?.outcomes?.comparison)
    },
    selfImprovement: Array.isArray(value?.selfImprovement)
      ? value.selfImprovement.slice(0, 5).map((item) => ({
        title: String(item?.title || "").slice(0, 64),
        detail: String(item?.detail || "").slice(0, 180)
      })).filter((item) => item.title && item.detail)
      : [],
    updatedAt: value?.updatedAt || null
  };
}

function normalizeOutcomeComparison(value = {}) {
  const bucket = (item = {}) => ({
    samples: Number(item.samples || 0),
    averageScore: Number(item.averageScore || 0),
    averageVolumeRatio: Number(item.averageVolumeRatio || 0),
    averageAdx: Number(item.averageAdx || 0),
    counterMarketPercent: Number(item.counterMarketPercent || 0)
  });
  return { winners: bucket(value?.winners), losses: bucket(value?.losses) };
}

function normalizeExecutorAccountRisk(value = {}) {
  return {
    enabled: value?.enabled === true,
    equity: Number(value?.equity || 0),
    available: Number(value?.available || 0),
    equitySpendable: Number(value?.equitySpendable || 0),
    positionBudgetUsd: Number(value?.positionBudgetUsd || 0),
    marginCapUsd: Number(value?.marginCapUsd || 0),
    maxOpenByEquity: Number(value?.maxOpenByEquity || 0),
    maxTradesByEquity: Number(value?.maxTradesByEquity || 0),
    maxTradesPerDay: Number(value?.maxTradesPerDay || 0),
    updatedAt: value?.updatedAt || null
  };
}

function normalizeExecutorOrder(value = {}) {
  return {
    id: String(value?.id || "").slice(0, 180),
    source: String(value?.source || "").slice(0, 40),
    pair: String(value?.pair || value?.symbol || "").slice(0, 40),
    side: String(value?.side || "").slice(0, 10),
    status: String(value?.status || "").slice(0, 20),
    acknowledgementUncertain: value?.acknowledgementUncertain === true,
    marginUsd: Number(value?.marginUsd || 0),
    notionalUsd: Number(value?.notionalUsd || 0),
    entry: Number(value?.entry || 0),
    tp1: Number(value?.tp1 || 0),
    sl: Number(value?.sl || 0),
    createdAt: value?.createdAt || null,
    exitPlanReady: value?.exitPlanReady === true,
    currentRoe: Number(value?.currentRoe || 0),
    maxRoe: Number(value?.maxRoe || 0),
    protectionActive: value?.protectionActive === true,
    exitReason: String(value?.exitReason || "").slice(0, 160)
  };
}

function settledValue(result, fallback = null) {
  return result?.status === "fulfilled" ? result.value : fallback;
}

function normalizePercent(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return NaN;
  return Math.abs(number) <= 1 ? number * 100 : number;
}

function normalizeSignals(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((signal) => signal && signal.id && signal.pair).slice(0, MAX_HISTORY);
}

function parseJson(value, fallback) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function sma(values, period) {
  const slice = values.slice(-period);
  if (slice.length < period) return NaN;
  return slice.reduce((sum, value) => sum + value, 0) / period;
}

function emaSeries(values, period) {
  const result = Array(values.length).fill(NaN);
  if (values.length < period) return result;
  const multiplier = 2 / (period + 1);
  let value = values.slice(0, period).reduce((sum, item) => sum + item, 0) / period;
  result[period - 1] = value;
  for (let index = period; index < values.length; index += 1) {
    value = (values[index] - value) * multiplier + value;
    result[index] = value;
  }
  return result;
}

function rsi(values, period) {
  if (values.length <= period) return NaN;
  const changes = values.slice(1).map((value, index) => value - values[index]);
  let gain = changes.slice(0, period).reduce((sum, change) => sum + Math.max(change, 0), 0) / period;
  let loss = changes.slice(0, period).reduce((sum, change) => sum + Math.max(-change, 0), 0) / period;
  for (const change of changes.slice(period)) {
    gain = ((gain * (period - 1)) + Math.max(change, 0)) / period;
    loss = ((loss * (period - 1)) + Math.max(-change, 0)) / period;
  }
  if (!loss) return 100;
  return 100 - (100 / (1 + gain / loss));
}

function atr(highs, lows, closes, period) {
  const ranges = highs.slice(1).map((high, index) => Math.max(
    high - lows[index + 1],
    Math.abs(high - closes[index]),
    Math.abs(lows[index + 1] - closes[index])
  ));
  return sma(ranges, period);
}

function adx(highs, lows, closes, period) {
  if (highs.length < period * 2 + 1 || lows.length !== highs.length || closes.length !== highs.length) return NaN;
  const trueRanges = [];
  const plusMoves = [];
  const minusMoves = [];
  for (let index = 1; index < highs.length; index += 1) {
    trueRanges.push(Math.max(
      highs[index] - lows[index],
      Math.abs(highs[index] - closes[index - 1]),
      Math.abs(lows[index] - closes[index - 1])
    ));
    const upMove = highs[index] - highs[index - 1];
    const downMove = lows[index - 1] - lows[index];
    plusMoves.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusMoves.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }
  let smoothedTr = trueRanges.slice(0, period).reduce((sum, value) => sum + value, 0);
  let smoothedPlus = plusMoves.slice(0, period).reduce((sum, value) => sum + value, 0);
  let smoothedMinus = minusMoves.slice(0, period).reduce((sum, value) => sum + value, 0);
  const dxValues = [];
  for (let index = period; index < trueRanges.length; index += 1) {
    smoothedTr = smoothedTr - (smoothedTr / period) + trueRanges[index];
    smoothedPlus = smoothedPlus - (smoothedPlus / period) + plusMoves[index];
    smoothedMinus = smoothedMinus - (smoothedMinus / period) + minusMoves[index];
    const plusDi = smoothedTr ? (100 * smoothedPlus) / smoothedTr : 0;
    const minusDi = smoothedTr ? (100 * smoothedMinus) / smoothedTr : 0;
    const denominator = plusDi + minusDi;
    dxValues.push(denominator ? (100 * Math.abs(plusDi - minusDi)) / denominator : 0);
  }
  return sma(dxValues, period);
}

function stdDev(values) {
  if (!values.length) return NaN;
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + ((value - average) ** 2), 0) / values.length);
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function formatNumber(value, digits) {
  return Number.isFinite(value) ? value.toFixed(digits) : "n/a";
}

function formatSigned(value) {
  if (!Number.isFinite(value)) return "n/a";
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}`;
}

function formatCompact(value) {
  if (!Number.isFinite(value)) return "n/a";
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function formatPrice(value) {
  if (!Number.isFinite(value)) return "--";
  if (Math.abs(value) >= 1000) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (Math.abs(value) >= 1) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(12).replace(/0+$/, "").replace(/\.$/, "")}`;
}

function formatDate(value) {
  return new Date(value).toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

function formatDuration(milliseconds) {
  const minutes = Math.round(milliseconds / 60000);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function nextBatchLabel(universe, cursor) {
  if (!universe.length) return "";
  const labels = [];
  for (let offset = 0; offset < Math.min(8, universe.length); offset += 1) {
    labels.push(universe[(cursor + offset) % universe.length].symbol);
  }
  return labels.join(", ");
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
