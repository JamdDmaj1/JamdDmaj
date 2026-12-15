// Deterministic research scoring. This is a filter, never a guarantee.

const finite = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const pct = value => Math.max(0, Math.min(100, finite(value)));

export function normalizeCandidate({mint, profile = {}, pair, rug = {}}) {
  const summary = rug.summary || {};
  const report = rug.report || {};
  const token = report.token || {};
  const risks = Array.isArray(report.risks) ? report.risks : (Array.isArray(summary.risks) ? summary.risks : []);
  const topHolders = Array.isArray(report.topHolders) ? report.topHolders : [];
  const top10 = topHolders
    .slice(0, 10)
    .reduce((sum, holder) => sum + finite(holder?.pct), 0);
  const insiderPct = topHolders
    .slice(0, 10)
    .filter(holder => holder?.insider === true)
    .reduce((sum, holder) => sum + finite(holder?.pct), 0);
  const socials = Array.isArray(pair?.info?.socials) ? pair.info.socials : [];
  const websites = Array.isArray(pair?.info?.websites) ? pair.info.websites : [];
  const profileLinks = Array.isArray(profile?.links) ? profile.links : [];
  const createdAt = finite(pair?.pairCreatedAt);
  const ageMinutes = createdAt > 0 ? Math.max(0, (Date.now() - createdAt) / 60000) : null;
  const liquidityUsd = finite(pair?.liquidity?.usd);
  const volume5m = finite(pair?.volume?.m5);
  const volume1h = finite(pair?.volume?.h1);
  const buys5m = finite(pair?.txns?.m5?.buys);
  const sells5m = finite(pair?.txns?.m5?.sells);
  const buys1h = finite(pair?.txns?.h1?.buys);
  const sells1h = finite(pair?.txns?.h1?.sells);
  const mintAuthority = token?.mintAuthority || null;
  const freezeAuthority = token?.freezeAuthority || null;
  const lpLockedPct = summary?.lpLockedPct ?? report?.lpLockedPct ?? null;
  const rugScore = summary?.score_normalised ?? summary?.score ?? null;
  return {
    mint,
    symbol: String(pair?.baseToken?.symbol || profile?.description?.slice(0, 12) || mint.slice(0, 6)),
    name: String(pair?.baseToken?.name || ''),
    pairAddress: pair?.pairAddress || null,
    dex: pair?.dexId || null,
    quote: pair?.quoteToken?.symbol || null,
    priceUsd: finite(pair?.priceUsd),
    liquidityUsd,
    fdv: finite(pair?.fdv),
    marketCap: finite(pair?.marketCap),
    ageMinutes,
    buys5m, sells5m, buys1h, sells1h,
    volume5m, volume1h,
    change5m: finite(pair?.priceChange?.m5),
    change1h: finite(pair?.priceChange?.h1),
    mintAuthority, freezeAuthority,
    lpLockedPct: lpLockedPct == null ? null : pct(lpLockedPct),
    rugScore,
    top10Pct: top10,
    insiderPct,
    creatorBalance: finite(report?.creatorBalance),
    supply: finite(token?.supply),
    decimals: Number.isInteger(Number(token?.decimals)) ? Number(token.decimals) : null,
    socials: socials.filter(item => item && item.url).map(item => ({type: String(item.type || ''), url: String(item.url)})),
    websites: websites.filter(item => item && item.url).map(item => ({type: String(item.label || 'website'), url: String(item.url)})),
    profileLinks: profileLinks.filter(item => item && item.url).map(item => ({type: String(item.label || item.type || ''), url: String(item.url)})),
    risks: risks.map(item => ({name: String(item?.name || ''), description: String(item?.description || ''), level: String(item?.level || ''), score: finite(item?.score)}))
  };
}

export function scoreCandidate(candidate) {
  const reasons = [];
  let safety = 100;
  const critical = candidate.risks.filter(risk => /danger|critical|high/i.test(risk.level));
  const warnings = candidate.risks.filter(risk => !/danger|critical|high/i.test(risk.level));
  if (candidate.mintAuthority) { safety -= 30; reasons.push('mint authority active'); }
  if (candidate.freezeAuthority) { safety -= 25; reasons.push('freeze authority active'); }
  if (candidate.lpLockedPct == null) { safety -= 20; reasons.push('LP lock unknown'); }
  else if (candidate.lpLockedPct < 80) { safety -= 30; reasons.push(`LP locked only ${candidate.lpLockedPct.toFixed(0)}%`); }
  else if (candidate.lpLockedPct < 95) { safety -= 10; reasons.push(`LP locked ${candidate.lpLockedPct.toFixed(0)}%`); }
  if (candidate.insiderPct > 5) { safety -= 25; reasons.push(`insider holders ${candidate.insiderPct.toFixed(0)}%`); }
  if (candidate.top10Pct > 50) { safety -= 30; reasons.push(`top10 holders ${candidate.top10Pct.toFixed(0)}%`); }
  else if (candidate.top10Pct > 35) { safety -= 15; reasons.push(`top10 holders ${candidate.top10Pct.toFixed(0)}%`); }
  if (candidate.liquidityUsd < 5000) { safety -= 30; reasons.push('liquidity below $5k'); }
  else if (candidate.liquidityUsd < 15000) { safety -= 15; reasons.push('liquidity below $15k'); }
  if (critical.length) { safety -= 25 * Math.min(3, critical.length); reasons.push(`${critical.length} critical risk flag(s)`); }
  if (warnings.length) safety -= Math.min(15, warnings.length * 4);
  safety = Math.max(0, Math.min(100, Math.round(safety)));

  let momentum = 50;
  const buyRatio = candidate.buys1h > 0 ? candidate.buys1h / Math.max(1, candidate.buys1h + candidate.sells1h) : 0;
  if (buyRatio >= 0.6) momentum += 15; else if (buyRatio >= 0.52) momentum += 7; else if (buyRatio < 0.45) momentum -= 12;
  if (candidate.change5m > 0) momentum += 6;
  if (candidate.change1h > 25) momentum += 10; else if (candidate.change1h < -20) momentum -= 15;
  if (candidate.liquidityUsd > 0 && candidate.volume5m / candidate.liquidityUsd > 0.15) momentum += 10;
  if (candidate.ageMinutes != null && candidate.ageMinutes >= 10) momentum += 4;
  if (candidate.ageMinutes != null && candidate.ageMinutes > 720) momentum -= 15;
  const hasTwitter = [...candidate.socials, ...candidate.profileLinks].some(link => /x\.com|twitter\.com/i.test(link.url));
  const hasCommunity = candidate.socials.length + candidate.profileLinks.length + candidate.websites.length > 0;
  if (!hasCommunity) momentum -= 10; else momentum += 5;
  if (!hasTwitter) momentum -= 2;
  momentum = Math.max(0, Math.min(100, Math.round(momentum)));

  const degenScore = Math.round(safety * 0.65 + momentum * 0.35);
  const ageReady = candidate.ageMinutes != null && candidate.ageMinutes >= 10;
  const hardGate = safety >= 90
    && degenScore >= 80
    && momentum >= 65
    && candidate.liquidityUsd >= 25000
    && candidate.volume1h <= candidate.liquidityUsd * 20
    && candidate.lpLockedPct != null && candidate.lpLockedPct >= 95
    && !candidate.mintAuthority && !candidate.freezeAuthority
    && candidate.top10Pct <= 28
    && candidate.insiderPct <= 5
    && candidate.change1h <= 80
    && candidate.change5m <= 25
    && ageReady
    && hasTwitter
    && hasCommunity
    && !critical.length;
  const sellPressure = candidate.buys5m < candidate.sells5m * 1.2;
  const weakHourly = buyRatio < 0.55;
  const autoEligible = hardGate && !sellPressure && !weakHourly;
  const paperEligible = hardGate;
  const gateReasons = [...reasons];
  if (safety < 90) gateReasons.push('safety below 90');
  if (degenScore < 80) gateReasons.push('degen score below 80');
  if (momentum < 60) gateReasons.push('momentum below 60');
  if (candidate.lpLockedPct == null) gateReasons.push('LP lock unknown');
  else if (candidate.lpLockedPct < 95) gateReasons.push('LP lock below 95%');
  if (candidate.top10Pct > 28) gateReasons.push('top10 above 28%');
  if (candidate.insiderPct > 5) gateReasons.push('insider holders above 5%');
  if (candidate.liquidityUsd < 25000) gateReasons.push('liquidity below 25k');
  if (candidate.liquidityUsd > 0 && candidate.volume1h > candidate.liquidityUsd * 20) gateReasons.push('1h turnover above 20x liquidity');
  if (!ageReady) gateReasons.push('age below 10 minutes');
  if (!hasTwitter) gateReasons.push('no X/Twitter link');
  if (!hasCommunity) gateReasons.push('no social/community link');
  if (sellPressure) gateReasons.push('5m sell pressure');
  if (weakHourly) gateReasons.push('1h buy ratio below 55%');
  if (candidate.change1h > 80) gateReasons.push('1h move above 80%');
  if (candidate.change5m > 25) gateReasons.push('5m move above 25%');

  const grade = safety >= 85 && momentum >= 65 ? 'A'
    : safety >= 75 && momentum >= 55 ? 'B'
    : safety >= 65 ? 'C' : 'D';
  return {
    safetyScore: safety,
    momentumScore: momentum,
    degenScore,
    grade,
    eligible: autoEligible,
    autoEligible,
    paperEligible,
    gateReasons: [...new Set(gateReasons)],
    buyRatio: Number(buyRatio.toFixed(3)),
    hasTwitter,
    hasCommunity,
    reasons
  };
}

export function simulateEntry(candidate, usd = 10, slippageBps = 200, feeBps = 50) {
  const price = candidate.priceUsd;
  if (!(price > 0)) return null;
  const grossTokens = usd / price;
  const tokens = grossTokens * (1 - slippageBps / 10000);
  const feeUsd = usd * feeBps / 10000;
  return {
    mint: candidate.mint,
    symbol: candidate.symbol,
    entryPriceUsd: price,
    usd,
    feeUsd,
    tokens,
    costUsd: usd + feeUsd,
    openedAt: new Date().toISOString(),
    takeProfitPct: 40,
    stopLossPct: 25,
    maxHoldMinutes: 30,
    status: 'OPEN'
  };
}
