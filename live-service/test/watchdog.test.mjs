import test from "node:test";
import assert from "node:assert/strict";
import { shouldRestartEngine, runWatchdog } from "../deploy/engine-watchdog.mjs";

const now = 2_000_000_000_000;
const basic = (engine = {}) => ({
  ok: true,
  engineEnabled: true,
  startedAt: now - 10_000,
  engine: { enabled: true, lastRunAt: now - 1000, ...engine }
});

test("an enabled engine with a stale heartbeat asks for a restart", () => {
  assert.equal(shouldRestartEngine(basic({ lastRunAt: now - 300_001 }), now, 300_000), true);
});

test("a fresh heartbeat does not ask for a restart", () => {
  assert.equal(shouldRestartEngine(basic({ lastRunAt: now - 299_999 }), now, 300_000), false);
});

test("a disabled engine is never restarted by the watchdog", () => {
  assert.equal(shouldRestartEngine({ ...basic(), engineEnabled: false }, now, 300_000), false);
  assert.equal(shouldRestartEngine({ ...basic(), engine: { enabled: false, lastRunAt: now - 999_999 } }, now, 300_000), false);
});

test("a missing heartbeat falls back to service start time and never trusts bad health", () => {
  assert.equal(shouldRestartEngine(basic({ lastRunAt: null }), now, 300_000), false);
  assert.equal(shouldRestartEngine({ ...basic(), startedAt: now - 300_001, engine: { enabled: true, lastRunAt: null } }, now, 300_000), true);
  assert.equal(shouldRestartEngine({ ok: false, engineEnabled: true, engine: { enabled: true, lastRunAt: now - 999_999 } }, now, 300_000), false);
});

test("watchdog runs the restart callback only for a stale enabled engine", async () => {
  let restarts = 0;
  const fetchImpl = async () => ({ ok: true, json: async () => basic({ lastRunAt: now - 300_001 }) });
  const result = await runWatchdog({
    fetchImpl,
    now: () => now,
    staleMs: 300_000,
    restart: async () => { restarts += 1; },
    log: { warn() {} }
  });
  assert.equal(result.restarted, true);
  assert.equal(restarts, 1);
});

test("watchdog dry-run reports staleness without restarting and ignores fresh health", async () => {
  let restarts = 0;
  const dry = await runWatchdog({
    fetchImpl: async () => ({ ok: true, json: async () => basic({ lastRunAt: now - 300_001 }) }),
    now: () => now,
    staleMs: 300_000,
    dryRun: true,
    restart: async () => { restarts += 1; },
    log: { warn() {} }
  });
  assert.equal(dry.restarted, false);
  assert.equal(dry.stale, true);
  assert.equal(restarts, 0);
  const fresh = await runWatchdog({
    fetchImpl: async () => ({ ok: true, json: async () => basic({ lastRunAt: now - 1000 }) }),
    now: () => now,
    staleMs: 300_000,
    restart: async () => { restarts += 1; },
    log: { warn() {} }
  });
  assert.equal(fresh.stale, false);
  assert.equal(restarts, 0);
});
