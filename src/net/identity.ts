import { type CryptoKeyBundle, generateKeyBundle } from 'dandelion-mesh';

export const MODULUS_LENGTH = 2048;
const SESSION_KEY_BUNDLE = 'mental-holdem:keyBundle';
const SESSION_PEER_ID = 'mental-holdem:peerId';

/**
 * Derive a short, deterministic peer ID from an RSA public key JWK: SHA-256 of the JSON,
 * first 8 bytes in base36.
 */
export async function derivePeerId(publicKeyJwk: JsonWebKey): Promise<string> {
  const encoded = new TextEncoder().encode(JSON.stringify(publicKeyJwk));
  const hash = await crypto.subtle.digest('SHA-256', encoded);
  const bytes = new Uint8Array(hash).slice(0, 8);
  let num = 0n;
  for (const b of bytes) num = (num << 8n) | BigInt(b);
  return num.toString(36);
}

export interface Identity {
  bundle: CryptoKeyBundle;
  peerId: string;
}

/** A fresh, throw-away identity (used for bots). */
export async function createIdentity(): Promise<Identity> {
  const bundle = await generateKeyBundle(MODULUS_LENGTH);
  return { bundle, peerId: await derivePeerId(bundle.publicKeyJwk) };
}

/**
 * The human player's identity for this tab. Stored in sessionStorage so a page refresh keeps
 * the same peer id (and the Raft log replay can recover the game).
 */
export async function getOrCreateSessionIdentity(storage: Storage = sessionStorage): Promise<Identity> {
  const storedPeerId = storage.getItem(SESSION_PEER_ID);
  const storedBundle = storage.getItem(SESSION_KEY_BUNDLE);
  if (storedPeerId && storedBundle) {
    const { publicKeyJwk, privateKeyJwk } = JSON.parse(storedBundle);
    const algo = { name: 'RSA-OAEP', hash: 'SHA-256' };
    const publicKey = await crypto.subtle.importKey('jwk', publicKeyJwk, algo, true, ['encrypt']);
    const privateKey = await crypto.subtle.importKey('jwk', privateKeyJwk, algo, true, ['decrypt']);
    return { bundle: { publicKey, privateKey, publicKeyJwk }, peerId: storedPeerId };
  }
  const { bundle, peerId } = await createIdentity();
  const privateKeyJwk = await crypto.subtle.exportKey('jwk', bundle.privateKey);
  storage.setItem(SESSION_KEY_BUNDLE, JSON.stringify({ publicKeyJwk: bundle.publicKeyJwk, privateKeyJwk }));
  storage.setItem(SESSION_PEER_ID, peerId);
  return { bundle, peerId };
}
