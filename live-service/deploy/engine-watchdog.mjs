#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const HEALTH_URL = "http://127.0.0.1:8790/live/health";
const DEFAULT_STALE_MS = 5 * 60 * 1000;
const HTTP_TIMEOUT_MS = 8000;
const RESTART_TIMEOUT_MS = 60000;
const SERVICE = "jamddmaj-live";

export function shouldRestartEngine(health, now, staleMs = DEFAULT_STALE_MS) {
  if (!health || health.ok !== true) return false;
  if (health.engineEnabled !== true || health.engine?.enabled !== true) return false;
  const lastRunAt = Number(health.engine.lastRunAt);
  const startedAt = Number(health.startedAt);
  const reference = Number.isFinite(lastRunAt) && lastRunAt > 0
    ? lastRunAt
    : (Number.isFinite(startedAt) && startedAt > 0 ? startedAt : 0);
  if (!reference) return false;
  return now - reference > staleMs;
}

export async function runWatchdog({
  healthUrl = HEALTH_URL,
  staleMs = DEFAULT_STALE_MS,
  now = Date.now,
  fetchImpl = fetch,
  restart,
  dryRun = false,
  log = console
} = {}) {
  if (typeof restart !== "function") throw new Error("LIVE_WATCHDOG_RESTART_REQUIRED");
  const response = await fetchImpl(healthUrl, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`LIVE_WATCHDOG_HEALTH_HTTP_${response.status}`);
  const health = await response.json();
  const instant = Number(now());
  if (!shouldRestartEngine(health, instant, staleMs)) {
    return { checked: true, stale: false, restarted: false };
  }
  const lastRunAt = Number(health.engine.lastRunAt);
  const startedAt = Number(health.startedAt);
  const reference = Number.isFinite(lastRunAt) && lastRunAt > 0 ? lastRunAt : startedAt;
  const ageMs = instant - reference;
  const action = dryRun ? "would restart" : "restarting";
  log.warn(`LIVE_WATCHDOG: engine heartbeat stale for ${Math.round(ageMs / 1000)}s; ${action} ${SERVICE}`);
  if (dryRun) return { checked: true, stale: true, restarted: false, dryRun: true, ageMs };
  await restart();
  return { checked: true, stale: true, restarted: true, ageMs };
}

function positiveMs(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const staleMs = positiveMs(process.env.JAMDDMAJ_LIVE_WATCHDOG_STALE_MS, DEFAULT_STALE_MS);
  const healthUrl = String(process.env.JAMDDMAJ_LIVE_WATCHDOG_URL || HEALTH_URL).trim() || HEALTH_URL;
  try {
    const result = await runWatchdog({
      healthUrl,
      staleMs,
      dryRun,
      restart: async () => {
        execFileSync("/usr/bin/systemctl", ["restart", SERVICE], {
          stdio: "inherit",
          timeout: RESTART_TIMEOUT_MS
        });
      }
    });
    if (dryRun) console.log(JSON.stringify(result));
  } catch (error) {
    console.error("LIVE_WATCHDOG_ERROR", error?.message || String(error));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
