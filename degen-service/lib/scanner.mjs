// Read-only Degen scanner shared by the server service.
import {latestSolanaProfiles, latestSolanaBoosts, tokenPairs, rugReport, bestPair} from '../../degen-lab/lib/sources.mjs';
import {normalizeCandidate, scoreCandidate} from '../../degen-lab/lib/score.mjs';

async function mapLimit(items, limit, worker) {
  const results = [];
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor++;
      try { results[index] = await worker(items[index]); } catch (error) { results[index] = {error: String(error?.message || error)}; }
    }
  }
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, run));
  return results;
}

export async function scanDegen(limit = 12) {
  const [profiles, boosts] = await Promise.all([latestSolanaProfiles(limit * 2), latestSolanaBoosts(limit * 2)]);
  const seen = new Set();
  const seeds = [];
  for (const profile of [...profiles, ...boosts]) {
    if (!profile?.tokenAddress || seen.has(profile.tokenAddress)) continue;
    seen.add(profile.tokenAddress);
    seeds.push({mint: profile.tokenAddress, profile});
    if (seeds.length >= limit) break;
  }
  const rows = await mapLimit(seeds, 3, async ({mint, profile}) => {
    const [pairs, rug] = await Promise.all([tokenPairs(mint), rugReport(mint)]);
    const pair = bestPair(pairs);
    if (!pair) return null;
    const candidate = normalizeCandidate({mint, profile, pair, rug});
    return {candidate, scores: scoreCandidate(candidate)};
  });
  return rows.filter(row => row?.candidate).sort((a, b) => b.scores.degenScore - a.scores.degenScore);
}
