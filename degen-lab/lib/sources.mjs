// Read-only public data sources for the Degen research lab.
// No wallet keys, no signing, no orders.

const UA = 'JamdDmajDegenLab/1.0 (read-only research)';

async function getJson(url, timeoutMs = 20000) {
  const response = await fetch(url, {
    headers: {'User-Agent': UA, Accept: 'application/json'},
    signal: AbortSignal.timeout(timeoutMs)
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP_${response.status}:${url}`);
  if (text.length > 2_000_000) throw new Error('RESPONSE_TOO_LARGE');
  return JSON.parse(text);
}

export async function latestSolanaProfiles(limit = 20) {
  const data = await getJson('https://api.dexscreener.com/token-profiles/latest/v1');
  return (Array.isArray(data) ? data : [])
    .filter(item => item?.chainId === 'solana' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(item.tokenAddress || '')))
    .slice(0, limit);
}

export async function latestSolanaBoosts(limit = 20) {
  const data = await getJson('https://api.dexscreener.com/token-boosts/latest/v1');
  return (Array.isArray(data) ? data : [])
    .filter(item => item?.chainId === 'solana' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(String(item.tokenAddress || '')))
    .slice(0, limit);
}

export async function tokenPairs(mint) {
  const data = await getJson(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(mint)}`);
  return Array.isArray(data?.pairs) ? data.pairs : [];
}

async function retry(fn, attempts = 3) {
  let last;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try { return await fn(); } catch (error) { last = error; if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, attempt * 400)); }
  }
  throw last;
}

export async function rugReport(mint) {
  const base = 'https://api.rugcheck.xyz/v1/tokens/' + encodeURIComponent(mint);
  const [summaryResult, reportResult] = await Promise.allSettled([
    retry(() => getJson(base + '/report/summary')),
    retry(() => getJson(base + '/report'))
  ]);
  const summary = summaryResult.status === 'fulfilled' ? summaryResult.value : null;
  const report = reportResult.status === 'fulfilled' ? reportResult.value : null;
  return {
    summary, report,
    error: !summary || !report ? String((summaryResult.reason || reportResult.reason || 'partial RugCheck response').message || '') : null
  };
}

export function bestPair(pairs) {
  return [...(pairs || [])]
    .filter(pair => pair?.baseToken?.address && Number(pair?.liquidity?.usd) > 0)
    .sort((a, b) => Number(b.liquidity?.usd || 0) - Number(a.liquidity?.usd || 0))[0] || null;
}

export function socialLinks(pair, profile = {}) {
  const links = [];
  for (const item of [...(pair?.info?.socials || []), ...(pair?.info?.websites || []), ...(profile.links || [])]) {
    if (!item) continue;
    const type = String(item.type || item.label || '').toLowerCase();
    const url = String(item.url || '').trim();
    if (!/^https?:\/\//i.test(url)) continue;
    if (links.some(link => link.url === url)) continue;
    links.push({type, url});
  }
  return links;
}
