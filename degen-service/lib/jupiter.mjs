// Jupiter quote/swap and Solana broadcast for the Degen service.
import {Connection, VersionedTransaction} from '@solana/web3.js';

const JUP = 'https://api.jup.ag/swap/v1';
const HEADERS = {'User-Agent': 'JamdDmajDegenService/1.0', 'Content-Type': 'application/json'};

async function json(url, options = {}, timeout = 20000) {
  const response = await fetch(url, {...options, signal: AbortSignal.timeout(timeout)});
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { throw new Error('JUPITER_NON_JSON'); }
  if (!response.ok) throw new Error(`JUPITER_${response.status}:${String(body?.error || body?.message || '').slice(0, 120)}`);
  return body;
}

export async function quote({inputMint, outputMint, amount, slippageBps = 150}) {
  const query = new URLSearchParams({inputMint, outputMint, amount: String(amount), slippageBps: String(slippageBps), restrictIntermediateTokens: 'true'});
  return json(`${JUP}/quote?${query}`, {headers: HEADERS});
}

export async function prepareSwap({quoteResponse, userPublicKey}) {
  const body = await json(`${JUP}/swap`, {
    method: 'POST', headers: HEADERS,
    body: JSON.stringify({quoteResponse, userPublicKey, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true})
  }, 30000);
  if (!body?.swapTransaction) throw new Error('JUPITER_SWAP_MISSING');
  return body;
}

export async function signAndSend({swapTransaction, keypair, rpcUrl, confirmation = 'confirmed'}) {
  const connection = new Connection(rpcUrl, 'confirmed');
  const tx = VersionedTransaction.deserialize(Buffer.from(swapTransaction, 'base64'));
  tx.sign([keypair]);
  const signature = await connection.sendRawTransaction(tx.serialize(), {skipPreflight: false, maxRetries: 2});
  const started = Date.now();
  while (Date.now() - started < 45000) {
    const status = await connection.getSignatureStatuses([signature], {searchTransactionHistory: false});
    const value = status?.value?.[0];
    if (value?.err) throw new Error('SWAP_FAILED:' + JSON.stringify(value.err).slice(0, 160));
    if (value?.confirmationStatus === confirmation || value?.confirmationStatus === 'finalized') {
      return {signature, confirmed: true, slot: value.slot || null};
    }
    await new Promise(resolve => setTimeout(resolve, 1200));
  }
  return {signature, confirmed: false, slot: null};
}

export async function solUsdPrice() {
  const data = await json('https://api.dexscreener.com/latest/dex/tokens/So11111111111111111111111111111111111111112', {headers: HEADERS});
  const pairs = (Array.isArray(data?.pairs) ? data.pairs : []).filter(pair => pair?.quoteToken?.symbol === 'USDC' && Number(pair?.priceUsd) > 0);
  const price = Number(pairs.sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0))[0]?.priceUsd);
  if (!(price > 0)) throw new Error('SOL_PRICE_UNAVAILABLE');
  return price;
}
