import bs58 from 'bs58';
import nacl from 'tweetnacl';

export function createCustodialWallet(address, encodedSecret) {
  const seed = Uint8Array.from(atob(String(encodedSecret || '')), value => value.charCodeAt(0));
  if (seed.length !== 32) throw Error('CUSTODIAL_SECRET_INVALID');
  const keypair = nacl.sign.keyPair.fromSeed(seed);
  seed.fill(0);
  if (bs58.encode(keypair.publicKey) !== address) throw Error('CUSTODIAL_ADDRESS_MISMATCH');
  const account = {address, publicKey: keypair.publicKey, chains: ['solana:mainnet'], features: ['solana:signTransaction']};
  const feature = {
    version: '1.0.0',
    supportedTransactionVersions: ['legacy', 0],
    signTransaction: async ({transaction}) => {
      const bytes = transaction instanceof Uint8Array ? transaction : new Uint8Array(transaction);
      const count = bytes[0] || 0;
      if (bytes.length < 1 + 64 * count) throw Error('CUSTODIAL_TRANSACTION_INVALID');
      const message = bytes.subarray(1 + 64 * count);
      const signature = nacl.sign.detached(message, keypair.secretKey);
      const signed = bytes.slice();
      signed.set(signature, 1);
      return [{signedTransaction: signed}];
    }
  };
  return {
    account,
    wallet: {name: 'JamdDmaj Custodial', chains: ['solana:mainnet'], accounts: [account], features: {'solana:signTransaction': feature}}
  };
}
