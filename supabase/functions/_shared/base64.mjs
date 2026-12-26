// Base64 helpers for photo-processing Edge paths. Prefer the built-in Uint8Array base64 methods
// when the runtime has them; otherwise use a tight charCodeAt loop instead of
// Uint8Array.from(atob(...), callback) / String.fromCharCode(...largeChunk), which allocate and
// call per byte and dominate CPU/memory at 1–10 MiB JPEG sizes.

export function decodeBase64(base64) {
  if (typeof base64 !== 'string') throw new TypeError('Base64 input must be a string.');
  const nativeFromBase64 = (/** @type {any} */ (Uint8Array)).fromBase64;
  if (typeof nativeFromBase64 === 'function') {
    return nativeFromBase64(base64);
  }
  const binary = atob(base64);
  const length = binary.length;
  const bytes = new Uint8Array(length);
  for (let index = 0; index < length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export function encodeBase64(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Base64 input must be bytes.');
  const nativeToBase64 = (/** @type {any} */ (bytes)).toBase64;
  if (typeof nativeToBase64 === 'function') {
    return nativeToBase64.call(bytes);
  }
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}
