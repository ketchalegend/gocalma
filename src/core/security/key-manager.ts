import type { KeyFilePayload, TokenMappingEntry } from '../../types/domain';

const VERSION = '1.2.0';
const PBKDF2_ITERATIONS = 600_000;
const BASE64_CHUNK_SIZE = 0x8000;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += BASE64_CHUNK_SIZE) {
    const chunk = bytes.subarray(index, index + BASE64_CHUNK_SIZE);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function toBufferSource(bytes: Uint8Array): BufferSource {
  return Uint8Array.from(bytes) as unknown as BufferSource;
}

async function sha256Base64(input: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', toBufferSource(input));
  return toBase64(new Uint8Array(digest));
}

export async function hashBytes(input: Uint8Array): Promise<string> {
  return sha256Base64(input);
}

/** Derive a wrapping key from a password using PBKDF2 */
async function deriveWrappingKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Wrap (encrypt) the raw key material with a password-derived key */
async function wrapKeyMaterial(rawKeyBase64: string, password: string): Promise<{ wrapped: string; salt: string; iv: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrappingKey = await deriveWrappingKey(password, salt);
  const rawKeyBytes = fromBase64(rawKeyBase64);
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrappingKey, toBufferSource(rawKeyBytes)),
  );
  return { wrapped: toBase64(encrypted), salt: toBase64(salt), iv: toBase64(iv) };
}

/** Unwrap (decrypt) the key material using a password */
async function unwrapKeyMaterial(wrappedBase64: string, password: string, saltBase64: string, ivBase64: string): Promise<string> {
  const salt = fromBase64(saltBase64);
  const iv = fromBase64(ivBase64);
  const wrappingKey = await deriveWrappingKey(password, salt);
  const decrypted = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, wrappingKey, toBufferSource(fromBase64(wrappedBase64))),
  );
  return toBase64(decrypted);
}

export async function createKeyFilePayload(
  mapping: TokenMappingEntry[],
  originalPdfBytes: Uint8Array,
  redactedPdfBytes: Uint8Array,
  originalFileName: string,
  password?: string,
): Promise<KeyFilePayload> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const rawKey = new Uint8Array(await crypto.subtle.exportKey('raw', key));

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const originalPdfIv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(mapping));
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      toBufferSource(encoded),
    ),
  );
  const encryptedOriginalPdf = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: originalPdfIv },
      key,
      toBufferSource(originalPdfBytes),
    ),
  );

  let keyMaterial = toBase64(rawKey);
  let passwordProtected = false;
  let salt: string | undefined;

  if (password) {
    const wrapped = await wrapKeyMaterial(keyMaterial, password);
    keyMaterial = wrapped.wrapped;
    salt = wrapped.salt;
    passwordProtected = true;
    // Store the wrapping IV alongside salt for unwrapping
    salt = `${wrapped.salt}:${wrapped.iv}`;
  }

  return {
    version: VERSION,
    algorithm: 'AES-GCM',
    iv: toBase64(iv),
    ciphertext: toBase64(encrypted),
    keyMaterial,
    docHash: await sha256Base64(originalPdfBytes),
    redactedDocHash: await sha256Base64(redactedPdfBytes),
    originalPdfIv: toBase64(originalPdfIv),
    originalPdfCiphertext: toBase64(encryptedOriginalPdf),
    originalFileName,
    passwordProtected,
    salt,
    createdAt: new Date().toISOString(),
  };
}

export async function decryptKeyFilePayload(payload: KeyFilePayload, password?: string): Promise<TokenMappingEntry[]> {
  let keyMaterialBase64 = payload.keyMaterial;

  if (payload.passwordProtected) {
    if (!password) throw new Error('This key file is password-protected. Please provide a password.');
    if (!payload.salt) throw new Error('Password-protected key file is missing salt.');
    const [saltBase64, ivBase64] = payload.salt.split(':');
    keyMaterialBase64 = await unwrapKeyMaterial(keyMaterialBase64, password, saltBase64, ivBase64);
  }

  const keyBytes = fromBase64(keyMaterialBase64);
  const key = await crypto.subtle.importKey('raw', toBufferSource(keyBytes), { name: 'AES-GCM' }, false, ['decrypt']);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toBufferSource(fromBase64(payload.iv)) },
    key,
    toBufferSource(fromBase64(payload.ciphertext)),
  );

  return JSON.parse(new TextDecoder().decode(decrypted)) as TokenMappingEntry[];
}

export async function decryptOriginalPdfBytes(payload: KeyFilePayload, password?: string): Promise<Uint8Array> {
  if (!payload.originalPdfCiphertext || !payload.originalPdfIv) {
    throw new Error('This key file does not contain the original PDF. Regenerate it with the current GoCalma version.');
  }

  let keyMaterialBase64 = payload.keyMaterial;

  if (payload.passwordProtected) {
    if (!password) throw new Error('This key file is password-protected. Please provide a password.');
    if (!payload.salt) throw new Error('Password-protected key file is missing salt.');
    const [saltBase64, ivBase64] = payload.salt.split(':');
    keyMaterialBase64 = await unwrapKeyMaterial(keyMaterialBase64, password, saltBase64, ivBase64);
  }

  const keyBytes = fromBase64(keyMaterialBase64);
  const key = await crypto.subtle.importKey('raw', toBufferSource(keyBytes), { name: 'AES-GCM' }, false, ['decrypt']);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toBufferSource(fromBase64(payload.originalPdfIv)) },
    key,
    toBufferSource(fromBase64(payload.originalPdfCiphertext)),
  );

  return new Uint8Array(decrypted);
}

export async function matchesRedactedPdf(payload: KeyFilePayload, redactedPdfBytes: Uint8Array): Promise<boolean | null> {
  if (!payload.redactedDocHash) return null;
  return (await sha256Base64(redactedPdfBytes)) === payload.redactedDocHash;
}

export function keyPayloadToBlob(payload: KeyFilePayload): Blob {
  return new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
}

export async function parseKeyFile(file: File): Promise<KeyFilePayload> {
  const raw = await file.text();
  return JSON.parse(raw) as KeyFilePayload;
}
