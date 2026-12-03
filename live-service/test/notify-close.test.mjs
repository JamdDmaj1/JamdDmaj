import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {createVault, vaultContext} from '../src/vault.mjs';
import {openStore} from '../src/store.mjs';
import {startEngine} from '../src/engine.mjs';

const account = 'c'.repeat(64);
const connectionId = '22222222-2222-4222-8222-222222222222';

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'jamd-live-notify-'));
  const store = openStore(join(dir, 'live.sqlite'));
  const vault = createVault(randomBytes(32));
  const context = vaultContext({accountHash: account, connectionId, exchange: 'bitget'});
  store.user(account, 'live-risk-v1');
  store.createConnection({
    id: connectionId, accountHash: account, exchange: 'bitget', label: 'notify-test',
    keyEnc: vault.seal('key', context), secretEnc: vault.seal('secret', context), passphraseEnc: null,
    status: 'connected', balance: {total: 100}, positions: [],
    marginUsd: 10, leverage: 5, maxOpen: 1, protectionRoe: 4, dailyLossUsd: 50, maxTradesDay: 3
  });
  store.setLive(account, connectionId, true);
  return {dir, store, vault};
}

test('close notification includes realized P&L and TP reason', async () => {
  const {dir, store, vault} = fixture();
  const notifications = [];
  const originalFetch = globalThis.fetch;
  let phase = 0;
  const exchange = {
    id: 'bitget',
    markets: {'BTC/USDT:USDT': {id: 'BTCUSDT', symbol: 'BTC/USDT:USDT', swap: true, linear: true}},
    async fetchPositions() {
      return phase === 0 ? [] : [{
        symbol: 'BTC/USDT:USDT', side: 'long', contracts: 0.5, entryPrice: 100, markPrice: 110,
        leverage: 5, initialMargin: 10, unrealizedPnl: 5, id: 'position-1'
      }];
    },
    async fetchTicker() { return {last: phase === 0 ? 100 : 110}; },
    market(symbol) { return this.markets[symbol] || null; },
    amountToPrecision(_symbol, amount) { return String(amount); },
    async setMarginMode() {},
    async setLeverage() {},
    async createOrderWithTakeProfitAndStopLoss() { return {id: 'open-1'}; },
    async createOrder() { return {id: 'close-1'}; },
    async close() {}
  };
  const signal = {
    id: 'signal-close-test', pair: 'BTCUSDT', side: 'long', score: 20, entry: 100,
    tp1: 110, sl: 95, createdAt: Date.now(), status: 'OPEN'
  };
  globalThis.fetch = async (url, options) => {
    if (String(url) === 'https://notify.test') {
      notifications.push(JSON.parse(options.body).text);
      return new Response(JSON.stringify({ok: true, messageId: 1}), {status: 200});
    }
    return new Response(JSON.stringify({open: []}), {status: 200});
  };
  const engine = startEngine({
    config: {
      engineEnabled: true, engineIntervalMs: 60000, signalUrl: 'https://signal.test',
      cronSecret: 'secret', requestTimeoutMs: 5000, betaMode: true,
      betaAllowlist: [account], verifiedExchanges: ['bitget'], allowUnverifiedExchanges: false,
      notifyUrl: 'https://notify.test', notifySecret: 'notify-secret'
    },
    store, vault, vaultContext,
    fetchImpl: async () => new Response(JSON.stringify({open: phase === 0 ? [signal] : []}), {status: 200}),
    adapterFactory: async () => exchange,
    log: {warn() {}}
  });
  try {
    await engine.runOnce();
    phase = 1;
    await engine.runOnce();
    const close = notifications.find(text => text.startsWith('LIVE TRADE CLOSED'));
    assert.ok(close, 'close notification was not sent');
    assert.match(close, /P&L: \+5\.00 USDT/);
    assert.match(close, /Reason: TAKE PROFIT/);
    assert.equal(store.listPositions(account).filter(row => row.status === 'OPEN').length, 0);
  } finally {
    engine.stop();
    globalThis.fetch = originalFetch;
    store.close();
    rmSync(dir, {recursive: true, force: true});
  }
});
