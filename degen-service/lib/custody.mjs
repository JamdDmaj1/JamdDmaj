// Server-side access to the Gmail custodial wallet. Never log the seed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {Keypair} from '@solana/web3.js';

export function readEnv(path) {
  const env = {};
  for (const line of fs.readFileSync(path, 'utf8').split(/\r?\n/)) {
    const index = line.indexOf('=');
    if (index > 0) env[line.slice(0, index)] = line.slice(index + 1).replace(/^["']|["']$/g, '');
  }
  return env;
}

export function decryptCustodialSeed(encoded, custodyKey) {
  const key = Buffer.from(String(custodyKey), 'base64');
  if (key.length !== 32) throw new Error('custody key invalid');
  const raw = Buffer.from(String(encoded), 'base64');
  if (raw.length < 29) throw new Error('custodial secret invalid');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const encrypted = raw.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

export function loadCustodialWallet({email, envPath = '/etc/jamddmaj-rewards/rewards.env', dbPath = '/var/lib/jamddmaj-rewards/rewards.sqlite', custodyKey = null}) {
  const env = readEnv(envPath);
  const key = custodyKey || env.WALLET_CUSTODY_KEY;
  if (!key) throw new Error('WALLET_CUSTODY_KEY missing');
  const db = new DatabaseSync(dbPath, {readOnly: true});
  try {
    const row = db.prepare('SELECT email,address,secret_cipher FROM custodial_wallets WHERE lower(email)=lower(?)').get(email);
    if (!row) throw new Error('custodial wallet not found');
    const seed = decryptCustodialSeed(row.secret_cipher, key);
    const keypair = Keypair.fromSeed(seed);
    if (keypair.publicKey.toBase58() !== row.address) throw new Error('custodial address mismatch');
    return {email: row.email, address: row.address, keypair, seed};
  } finally {
    db.close();
  }
}
