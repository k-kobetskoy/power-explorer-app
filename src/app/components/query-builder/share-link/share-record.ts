import { EnvironmentUrls, parseEnvironmentUrl } from '../../../services/environment-url';

// The record the site keeps: base64url of IV + AES-128-GCM(deflate-raw(JSON)). The page of the site reads it too, so
// the format is fixed by the protocol note of PER-359. A record that is read comes from another person.

export const MAX_UNPACKED_BYTES = 1_048_576;
/** The limit of the server, on IV, ciphertext and tag together */
export const MAX_SEALED_BYTES = 102_400;

const IV_BYTES = 12;
const KEY_BYTES = 16;
const TAG_BYTES = 16;
const MAX_DATA_LENGTH = Math.ceil(MAX_SEALED_BYTES * 4 / 3);
const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** An encrypted query, and the key that only the link gets */
export interface SealedQuery {
  data: string;
  key: string;
}

export interface SharedQuery {
  xml: string;
  /** The environment the author worked in, when they chose to add it */
  environment: EnvironmentUrls | null;
}

/** Null when the query is too large for a link. `environment` is the address of an environment */
export async function sealQuery(xml: string, environment?: string): Promise<SealedQuery | null> {
  const json = new TextEncoder().encode(JSON.stringify({ v: 1, xml, ...(environment && { environment }) }));
  if (json.byteLength > MAX_UNPACKED_BYTES) return null;

  const packed = new Uint8Array(await new Response(new Blob([json]).stream()
    .pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  if (IV_BYTES + packed.byteLength + TAG_BYTES > MAX_SEALED_BYTES) return null;

  const key = crypto.getRandomValues(new Uint8Array(KEY_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, tagLength: 8 * TAG_BYTES },
    await aesKey(key, 'encrypt'), packed);

  const sealed = new Uint8Array(IV_BYTES + encrypted.byteLength);
  sealed.set(iv);
  sealed.set(new Uint8Array(encrypted), IV_BYTES);
  return { data: toBase64Url(sealed), key: toBase64Url(key) };
}

/** Rejects for a wrong key and for anything that is not a record of this format */
export async function openSharedRecord(data: string, key: string): Promise<SharedQuery> {
  if (data.length > MAX_DATA_LENGTH || !BASE64URL.test(data)) throw new Error('Unknown record');

  const sealed = fromBase64Url(data);
  const packed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.subarray(0, IV_BYTES), tagLength: 8 * TAG_BYTES },
    await aesKey(fromBase64Url(key), 'decrypt'), sealed.subarray(IV_BYTES));
  const record = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await unpack(packed)));

  const { v, xml, environment } = record ?? {};
  if (v !== 1 || typeof xml !== 'string' || (environment !== undefined && typeof environment !== 'string')) {
    throw new Error('Unknown record');
  }
  return { xml, environment: environment === undefined ? null : parseEnvironmentUrl(environment) };
}

/** What the server counts the links of an account by. The id of the account itself is never sent */
export async function accountFingerprint(homeAccountId: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`power-explorer-share:${homeAccountId}`));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function aesKey(key: Uint8Array<ArrayBuffer>, usage: KeyUsage): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', key, 'AES-GCM', false, [usage]);
}

/** Stops early, so that a small record cannot fill the memory of the reader */
async function unpack(packed: ArrayBuffer): Promise<ArrayBuffer> {
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: BlobPart[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;

    length += value.byteLength;
    if (length > MAX_UNPACKED_BYTES) {
      await reader.cancel();
      throw new Error('The record is too large');
    }
    chunks.push(value);
  }
  return new Blob(chunks).arrayBuffer();
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  // In steps: a call takes only so many arguments
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
}
