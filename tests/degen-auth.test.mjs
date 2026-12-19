import test from 'node:test';
import assert from 'node:assert/strict';
import {createDegenAuth} from '../degen-service/lib/auth.mjs';

const rewardsBase = 'https://rewards.test';
const appBase = 'https://app.test';
const trialToken = 'a'.repeat(64);
const rewardsToken = 'b'.repeat(64);
const request = token => ({headers: {authorization: `Bearer ${token}`}});
const response = (body, status = 200) => ({ok: status >= 200 && status < 300, status, async json() { return body; }});

test('a normal Rewards session works without bridging', async () => {
  const calls = [];
  const auth = createDegenAuth({
    rewardsBase,
    appBase,
    rewardsProxySecret: 'proxy-secret',
    fetchImpl: async (url, options) => {
      calls.push({url, options});
      return response({ok: true, user: {email: 'owner@example.com'}});
    }
  });
  const user = await auth(request(rewardsToken));
  assert.equal(user.email, 'owner@example.com');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${rewardsBase}/api/me`);
  assert.equal(calls[0].options.headers.Authorization, `Bearer ${rewardsToken}`);
  assert.equal(calls[0].options.headers['x-rewards-proxy-secret'], 'proxy-secret');
});

test('the native trial session is exchanged for a Rewards session before retrying', async () => {
  const calls = [];
  const auth = createDegenAuth({
    rewardsBase,
    appBase,
    fetchImpl: async (url, options) => {
      calls.push({url, options});
      if (url === `${rewardsBase}/api/me`) {
        const token = String(options.headers.Authorization || '').slice(7);
        return response(token === rewardsToken ? {ok: true, user: {email: 'owner@example.com'}} : {ok: true, user: null});
      }
      if (url === `${appBase}/api/wallet-session`) {
        return response({ok: true, token: rewardsToken});
      }
      throw Error(`unexpected ${url}`);
    }
  });
  const user = await auth(request(trialToken));
  assert.equal(user.email, 'owner@example.com');
  assert.deepEqual(calls.map(call => call.url), [
    `${rewardsBase}/api/me`,
    `${appBase}/api/wallet-session`,
    `${rewardsBase}/api/me`
  ]);
  assert.equal(calls[1].options.method, 'POST');
  assert.equal(calls[1].options.headers.Authorization, `Bearer ${trialToken}`);
  assert.equal(calls[2].options.headers.Authorization, `Bearer ${rewardsToken}`);
});

test('an unlinked or expired app session stays unauthenticated', async () => {
  let bridged = 0;
  const auth = createDegenAuth({
    rewardsBase,
    appBase,
    fetchImpl: async (url) => {
      if (url === `${rewardsBase}/api/me`) return response({ok: true, user: null});
      if (url === `${appBase}/api/wallet-session`) {
        bridged += 1;
        return response({ok: false, error: 'google_login_required'}, 401);
      }
      throw Error(`unexpected ${url}`);
    }
  });
  assert.equal(await auth(request(trialToken)), null);
  assert.equal(bridged, 1);
});

test('missing, malformed or oversized tokens are rejected without network calls', async () => {
  let calls = 0;
  const auth = createDegenAuth({
    rewardsBase,
    appBase,
    fetchImpl: async () => { calls += 1; return response({user: null}); }
  });
  assert.equal(await auth({headers: {}}), null);
  assert.equal(await auth({headers: {authorization: 'Basic abc'}}), null);
  assert.equal(await auth({headers: {authorization: `Bearer ${'c'.repeat(513)}`}}), null);
  assert.equal(calls, 0);
});

test('a non-trial token that Rewards rejects is not sent to the wallet bridge', async () => {
  const calls = [];
  const auth = createDegenAuth({
    rewardsBase,
    appBase,
    fetchImpl: async (url) => {
      calls.push(url);
      return response({ok: true, user: null});
    }
  });
  assert.equal(await auth(request('not-a-trial-token')), null);
  assert.deepEqual(calls, [`${rewardsBase}/api/me`]);
});
