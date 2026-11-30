import {createHash} from 'node:crypto';

export const EXCHANGES = Object.freeze([
  {id: 'bitget', label: 'Bitget', ccxt: 'bitget', passphrase: true, defaultType: 'swap', verified: true},
  {id: 'binance', label: 'Binance USDⓈ-M', ccxt: 'binanceusdm', passphrase: false, defaultType: 'swap', verified: false},
  {id: 'bybit', label: 'Bybit', ccxt: 'bybit', passphrase: false, defaultType: 'swap', verified: false},
  {id: 'okx', label: 'OKX', ccxt: 'okx', passphrase: true, defaultType: 'swap', verified: false},
  {id: 'kucoin', label: 'KuCoin Futures', ccxt: 'kucoinfutures', passphrase: true, defaultType: 'swap', verified: false},
  {id: 'gate', label: 'Gate.io', ccxt: 'gate', passphrase: false, defaultType: 'swap', verified: false},
  {id: 'htx', label: 'HTX Futures', ccxt: 'htx', passphrase: false, defaultType: 'swap', verified: false},
  {id: 'phemex', label: 'Phemex', ccxt: 'phemex', passphrase: false, defaultType: 'swap', verified: false},
  {id: 'bingx', label: 'BingX', ccxt: 'bingx', passphrase: false, defaultType: 'swap', verified: false},
  {id: 'deribit', label: 'Deribit', ccxt: 'deribit', passphrase: false, defaultType: 'swap', verified: false},
  {id: 'krakenfutures', label: 'Kraken Futures', ccxt: 'krakenfutures', passphrase: false, defaultType: 'swap', verified: false},
  {id: 'mexc', label: 'MEXC', ccxt: 'mexc', passphrase: false, defaultType: 'swap', verified: false}
]);

const BY_ID = new Map(EXCHANGES.map(item => [item.id, Object.freeze(item)]));

export function exchangeDefinition(id) {
  return BY_ID.get(String(id || '').toLowerCase()) || null;
}

export function publicExchanges() {
  return EXCHANGES.map(({id, label, passphrase, verified}) => ({id, label, passphrase, verified: verified === true}));
}

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function safeError(error) {
  const text = String(error?.message || error || 'exchange-error').replace(/[\r\n]+/g, ' ').slice(0, 220);
  return text || 'exchange-error';
}

async function ccxtModule() {
  try {
    return await import('ccxt');
  } catch {
    throw Object.assign(Error('LIVE_EXCHANGE_LIBRARY_UNAVAILABLE'), {status: 503});
  }
}

export async function createAdapter(definition, credentials, {timeout = 15000} = {}) {
  if (!definition) throw Object.assign(Error('LIVE_EXCHANGE_UNSUPPORTED'), {status: 400});
  const module = await ccxtModule();
  const Constructor = module[definition.ccxt] || module.default?.[definition.ccxt];
  if (typeof Constructor !== 'function') throw Object.assign(Error('LIVE_EXCHANGE_UNSUPPORTED'), {status: 503});
  const exchange = new Constructor({
    apiKey: credentials.apiKey,
    secret: credentials.secret,
    ...(credentials.passphrase ? {password: credentials.passphrase} : {}),
    enableRateLimit: true,
    timeout,
    options: {defaultType: definition.defaultType, adjustForTimeDifference: true}
  });
  await exchange.loadMarkets();
  return exchange;
}

export async function inspectKeyPermissions(exchange, definition) {
  const id = definition?.id;
  try {
    if (id === 'binance') {
      const result = await exchange.sapiGetAccountApiRestrictions();
      const data = result?.data || result || {};
      return {checked: true, withdrawals: data.enableWithdrawals === true, trading: data.enableFutures === true, reading: data.enableReading !== false};
    }
    if (id === 'bitget') {
      const result = await exchange.private_spot_get_v2_spot_account_info();
      const authorities = Array.isArray(result?.data?.authorities) ? result.data.authorities.map(String) : [];
      return {
        checked: true,
        withdrawals: authorities.includes('wwow'),
        trading: ['coow', 'cpow', 'stow', 'smow', 'ttow'].some(value => authorities.includes(value)),
        reading: true,
        authorities
      };
    }
    if (id === 'bybit') {
      const result = await exchange.privateGetV5UserQueryApi();
      const data = result?.result || result?.data?.result || {};
      const permissions = data.permissions || {};
      const wallet = Array.isArray(permissions.Wallet) ? permissions.Wallet : [];
      const contract = Array.isArray(permissions.ContractTrade) ? permissions.ContractTrade : [];
      return {checked: true, withdrawals: wallet.includes('Withdraw') || wallet.includes('Withdrawal'), trading: contract.includes('Order') || contract.includes('Position'), reading: true};
    }
    if (id === 'okx') {
      const result = await exchange.privateGetAccountConfig();
      const data = result?.data?.[0] || result?.data || {};
      const perm = String(data.perm || '').toLowerCase();
      return {checked: true, withdrawals: perm.includes('withdraw'), trading: perm.includes('trade') || perm === 'read_write', reading: true};
    }
  } catch {
    return {checked: false, withdrawals: null, trading: null, reading: true};
  }
  return {checked: false, withdrawals: null, trading: null, reading: true};
}

export function normalizeBalance(balance) {
  return {
    currency: 'USDT',
    total: number(balance?.total?.USDT ?? balance?.USDT?.total),
    free: number(balance?.free?.USDT ?? balance?.USDT?.free),
    used: number(balance?.used?.USDT ?? balance?.USDT?.used)
  };
}

export async function probeExchange(definition, credentials, options = {}) {
  let exchange;
  try {
    exchange = await createAdapter(definition, credentials, options);
    let balance;
    try {
      balance = await exchange.fetchBalance({type: 'swap'});
    } catch {
      balance = await exchange.fetchBalance();
    }
    const normalizedBalance = normalizeBalance(balance);
    let positions = [];
    try {
      positions = normalizePositions(await exchange.fetchPositions());
    } catch {
      positions = [];
    }
    const permissions = await inspectKeyPermissions(exchange, definition);
    return {
      status: 'connected',
      balance: normalizedBalance,
      positions,
      permissions,
      checkedAt: Date.now()
    };
  } catch (error) {
    if (/apikey\/password is incorrect|invalid api|api.?key|signature|authentication|unauthorized|\b40012\b|\b401\b/i.test(String(error?.message || error))) {
      throw Object.assign(Error('LIVE_EXCHANGE_AUTH_FAILED'), {status: 409, cause: error});
    }
    throw error;
  } finally {
    try { if (exchange) await exchange.close(); } catch {}
  }
}

export function normalizePositions(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(position => {
    const amount = Math.abs(number(position?.contracts ?? position?.contractSize ?? position?.info?.total));
    if (!(amount > 0)) return [];
    return [{
      symbol: String(position?.symbol || position?.info?.symbol || ''),
      side: String(position?.side || '').toLowerCase(),
      amount,
      entry: number(position?.entryPrice ?? position?.info?.openPriceAvg),
      mark: number(position?.markPrice ?? position?.info?.markPrice),
      leverage: number(position?.leverage ?? position?.info?.leverage),
      margin: number(position?.initialMargin ?? position?.info?.margin),
      unrealizedPnl: number(position?.unrealizedPnl ?? position?.info?.unrealizedPL),
      tp: number(position?.takeProfitPrice ?? position?.info?.presetTakeProfitPrice),
      sl: number(position?.stopLossPrice ?? position?.info?.presetStopLossPrice),
      raw: {
        id: position?.id || null,
        symbol: position?.symbol || null,
        side: position?.side || null
      }
    }];
  });
}

export function resolveMarket(exchange, pair) {
  const cleaned = String(pair || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return null;
  const candidates = [];
  for (const market of Object.values(exchange.markets || {})) {
    if (!market || market.swap === false) continue;
    const id = String(market.id || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const symbol = String(market.symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (id === cleaned || symbol === cleaned || symbol === `${cleaned}USDT`) {
      candidates.push(market);
    }
  }
  candidates.sort((a, b) => (a.linear === true ? -1 : 0) - (b.linear === true ? -1 : 0));
  return candidates[0] || null;
}

export async function marketPrice(exchange, symbol) {
  const ticker = await exchange.fetchTicker(symbol);
  const price = number(ticker?.last ?? ticker?.close ?? ticker?.ask ?? ticker?.bid);
  if (!(price > 0)) throw Object.assign(Error('LIVE_MARKET_PRICE_UNAVAILABLE'), {status: 503});
  return price;
}

export async function placeMarketOrder(exchange, {symbol, side, marginUsd, leverage, clientOrderId, takeProfit, stopLoss}) {
  const requestedLeverage = Math.max(1, Number(leverage) || 1);
  const maximumLeverage = Number(exchange.market(symbol)?.limits?.leverage?.max || 0);
  const effectiveLeverage = maximumLeverage > 0 ? Math.min(requestedLeverage, maximumLeverage) : requestedLeverage;
  if (exchange.id === 'bitget') {
    const holdSide = String(side).toLowerCase() === 'short' ? 'short' : 'long';
    await exchange.setLeverage(effectiveLeverage, symbol, {marginCoin: 'USDT', holdSide});
    try { await exchange.setMarginMode('isolated', symbol, {marginCoin: 'USDT'}); } catch {}
  } else {
    try { await exchange.setMarginMode('isolated', symbol); } catch {}
    await exchange.setLeverage(effectiveLeverage, symbol);
  }
  const price = await marketPrice(exchange, symbol);
  const notional = Number(marginUsd) * effectiveLeverage;
  if (!(notional > 0)) throw Object.assign(Error('LIVE_ORDER_SIZE_INVALID'), {status: 400});
  let amount = exchange.amountToPrecision(symbol, notional / price);
  amount = Number(amount);
  const minimumAmount = Number(exchange.market(symbol)?.limits?.amount?.min || 0);
  if (minimumAmount > 0 && amount < minimumAmount) {
    throw Object.assign(Error(`LIVE_ORDER_BELOW_MINIMUM: ${symbol} amount ${amount} < ${minimumAmount}`), {code: 'LIVE_ORDER_BELOW_MINIMUM', status: 409});
  }
  if (!(amount > 0)) throw Object.assign(Error('LIVE_ORDER_SIZE_INVALID'), {status: 400});
  const orderSide = String(side).toLowerCase() === 'short' ? 'sell' : 'buy';
  const request = {clientOrderId};
  let order;
  const tp = Number(takeProfit) || 0, sl = Number(stopLoss) || 0;
  const hedged = exchange.id === 'bitget';
  if (tp > 0 && sl > 0 && typeof exchange.createOrderWithTakeProfitAndStopLoss === 'function') {
    try {
      order = await exchange.createOrderWithTakeProfitAndStopLoss(symbol, 'market', orderSide, amount, undefined, tp, sl, {
        ...request, takeProfitType: 'market', stopLossType: 'market', ...(hedged ? {hedged: true} : {})
      });
    } catch (error) {
      // The entry itself has not been submitted when the bracket request is
      // rejected. Surface the error instead of silently opening an unprotected
      // position.
      throw error;
    }
  } else {
    order = await exchange.createOrder(symbol, 'market', orderSide, amount, undefined, { ...request, ...(hedged ? {hedged: true} : {}) });
  }
  return {order, amount, price, notional, orderSide, clientOrderId, leverage: effectiveLeverage, protected: tp > 0 && sl > 0};
}

export async function closeMarketPosition(exchange, {symbol, side, amount, clientOrderId}) {
  const closeSide = String(side).toLowerCase() === 'long' ? 'sell' : 'buy';
  const order = await exchange.createOrder(symbol, 'market', closeSide, amount, undefined, {
    reduceOnly: true, clientOrderId,
    ...(exchange.id === 'bitget' ? {hedged: true} : {})
  });
  return order;
}

export function clientOrderId(connectionId, signalId) {
  return 'jlive-' + createHash('sha256').update(`${connectionId}|${signalId}`).digest('hex').slice(0, 24);
}

export {safeError};
