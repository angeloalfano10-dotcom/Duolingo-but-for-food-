import { decodeBase64Bytes } from './photo-wire.ts';

// The metadata prelude is ASCII percent-encoded. The JPEG follows unchanged.
export function encodeLookImage(versionId: string, stepId: string, base64: string): ArrayBuffer | undefined {
  const metadata = encodeURIComponent(versionId) + '\n' + encodeURIComponent(stepId) + '\n1\n';
  const decoded = decodeBase64Bytes(base64);
  const buffer = new ArrayBuffer(metadata.length + decoded.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < metadata.length; index += 1) {
    bytes[index] = metadata.charCodeAt(index);
  }
  bytes.set(decoded, metadata.length);
  return buffer;
}
