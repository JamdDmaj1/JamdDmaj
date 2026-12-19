const TRIAL_TOKEN = /^[a-f0-9]{64}$/;

export function createDegenAuth({
  rewardsBase,
  appBase = 'https://www.jamddmaj.com',
  rewardsProxySecret = '',
  fetchImpl = fetch,
  timeoutMs = 8000
} = {}) {
  const rewardsUrl = String(rewardsBase || '').replace(/\/+$/, '');
  const appUrl = String(appBase || '').replace(/\/+$/, '');
  if (!rewardsUrl) throw Error('DEGEN_REWARDS_BASE_REQUIRED');

  async function rewardsUser(token) {
    try {
      const response = await fetchImpl(`${rewardsUrl}/api/me`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...(rewardsProxySecret ? {'x-rewards-proxy-secret': rewardsProxySecret} : {})
        },
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) return null;
      const data = await response.json().catch(() => null);
      return data?.user || data?.me || null;
    } catch {
      return null;
    }
  }

  async function bridgedRewardsToken(token) {
    if (!appUrl || !TRIAL_TOKEN.test(token)) return '';
    try {
      const response = await fetchImpl(`${appUrl}/api/wallet-session`, {
        method: 'POST',
        headers: {Authorization: `Bearer ${token}`, Accept: 'application/json'},
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) return '';
      const data = await response.json().catch(() => null);
      const value = String(data?.token || '');
      return value && value.length <= 512 ? value : '';
    } catch {
      return '';
    }
  }

  return async function authenticate(request) {
    const header = String(request?.headers?.authorization || '');
    if (!header.startsWith('Bearer ')) return null;
    const token = header.slice(7).trim();
    if (!token || token.length > 512) return null;
    const directUser = await rewardsUser(token);
    if (directUser) return directUser;
    const bridgeToken = await bridgedRewardsToken(token);
    if (!bridgeToken) return null;
    return rewardsUser(bridgeToken);
  };
}
