// Compact binary request bodies for photo-bearing Edge Functions. The metadata prelude is
// ASCII; the JPEG bytes follow unchanged. Decoding into one ArrayBuffer avoids building an
// intermediate binary string on runtimes without Uint8Array.fromBase64.

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_CODES = new Int16Array(128).fill(-1);
for (let index = 0; index < BASE64_ALPHABET.length; index += 1) {
  BASE64_CODES[BASE64_ALPHABET.charCodeAt(index)] = index;
}

function isSpace(code: number): boolean {
  return code === 9 || code === 10 || code === 13 || code === 32;
}

function decodeBase64Fallback(base64: string): Uint8Array {
  let symbols = 0;
  let padding = 0;
  for (let index = 0; index < base64.length; index += 1) {
    const code = base64.charCodeAt(index);
    if (isSpace(code)) continue;
    if (code === 61) {
      padding += 1;
      continue;
    }
    if (code >= 128 || BASE64_CODES[code]! < 0) throw new Error('Invalid base64 input.');
    symbols += 1;
  }
  if (padding > 2 || (symbols + padding) % 4 !== 0) throw new Error('Invalid base64 input.');
  const groups = (symbols + padding) / 4;
  const output = new Uint8Array(groups * 3 - padding);
  let out = 0;
  let buffer = 0;
  let bits = 0;
  let seen = 0;
  for (let index = 0; index < base64.length; index += 1) {
    const code = base64.charCodeAt(index);
    if (isSpace(code)) continue;
    if (code === 61) break;
    seen += 1;
    buffer = (buffer << 6) | BASE64_CODES[code]!;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output[out++] = (buffer >> bits) & 0xff;
    }
    if (seen % 4 === 0) {
      buffer = 0;
      bits = 0;
    }
  }
  return output.subarray(0, out);
}

export function decodeBase64Bytes(base64: string): Uint8Array {
  if (typeof base64 !== 'string') throw new TypeError('Base64 input must be a string.');
  const nativeFromBase64 = (Uint8Array as unknown as {
    fromBase64?: (value: string) => Uint8Array;
  }).fromBase64;
  if (typeof nativeFromBase64 === 'function') return nativeFromBase64(base64);
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }
  return decodeBase64Fallback(base64);
}

/** Encodes bytes as standard base64 without relying on runtime-specific helpers. */
export function encodeBase64Bytes(bytes: Uint8Array): string {
  let output = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index]!;
    const b = index + 1 < bytes.length ? bytes[index + 1]! : undefined;
    const c = index + 2 < bytes.length ? bytes[index + 2]! : undefined;
    output += BASE64_ALPHABET[a >> 2]!;
    output += BASE64_ALPHABET[((a & 3) << 4) | ((b ?? 0) >> 4)]!;
    if (b === undefined) {
      output += '==';
      break;
    }
    output += BASE64_ALPHABET[((b & 15) << 2) | ((c ?? 0) >> 6)]!;
    if (c === undefined) {
      output += '=';
      break;
    }
    output += BASE64_ALPHABET[c & 63]!;
  }
  return output;
}

function concatAscii(metadata: string, payload: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(metadata.length + payload.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < metadata.length; index += 1) {
    bytes[index] = metadata.charCodeAt(index);
  }
  bytes.set(payload, metadata.length);
  return buffer;
}

/** Upload metadata (UUIDs, ASCII) followed by the raw JPEG bytes. */
export function encodePhotoUpload(householdId: string, uploadId: string, base64: string): ArrayBuffer {
  return concatAscii(`${householdId}\n${uploadId}\n`, decodeBase64Bytes(base64));
}
