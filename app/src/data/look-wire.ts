// The metadata prelude is ASCII percent-encoded. The JPEG follows unchanged.
export function encodeLookImage(versionId: string, stepId: string, base64: string): ArrayBuffer | undefined {
  if (typeof atob !== 'function') return undefined;
  const metadata = encodeURIComponent(versionId) + '\n' + encodeURIComponent(stepId) + '\n1\n';
  const decoded = atob(base64);
  const buffer = new ArrayBuffer(metadata.length + decoded.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < metadata.length; i++) bytes[i] = metadata.charCodeAt(i);
  for (let i = 0; i < decoded.length; i++) bytes[metadata.length + i] = decoded.charCodeAt(i);
  return buffer;
}
