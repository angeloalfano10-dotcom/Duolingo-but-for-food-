// Strip complete JPEG metadata segments while preserving the compressed image and scan data.
export function stripJpegMetadata(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('Send a JPEG photo.');
  const chunks = [bytes.subarray(0, 2)];
  let total = 2;
  let cursor = 2;
  let sawScan = false;
  const keep = (start, end) => {
    chunks.push(bytes.subarray(start, end));
    total += end - start;
  };

  while (cursor < bytes.length) {
    const start = cursor;
    if (bytes[cursor++] !== 0xff) break;
    while (bytes[cursor] === 0xff) cursor++;
    const marker = bytes[cursor++];
    if (marker === 0xd9 && sawScan) {
      keep(start, cursor);
      const clean = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        clean.set(chunk, offset);
        offset += chunk.length;
      }
      return clean;
    }
    if (marker === undefined || marker === 0 || marker === 1 || (marker >= 0xd0 && marker <= 0xd9)) break;

    const length = bytes[cursor] * 256 + bytes[cursor + 1];
    const end = cursor + length;
    if (!Number.isFinite(length) || length < 2 || end > bytes.length) break;

    if (marker >= 0xe0 && marker <= 0xef || marker === 0xfe) {
      cursor = end;
      continue;
    }
    cursor = end;
    if (marker === 0xda) {
      sawScan = true;
      while (cursor < bytes.length) {
        if (bytes[cursor++] !== 0xff) continue;
        const prefix = cursor - 1;
        while (bytes[cursor] === 0xff) cursor++;
        const next = bytes[cursor];
        if (next === 0 || next >= 0xd0 && next <= 0xd7) {
          cursor++;
          continue;
        }
        cursor = prefix;
        break;
      }
    }
    keep(start, cursor);
  }
  throw new Error('The JPEG could not be read.');
}

// Frame headers describe the decoded size without decoding pixels. Photo upload uses this to
// reject decompression bombs before clients try to decode the stored image.
const START_OF_FRAME = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

export function jpegDimensions(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }
  let cursor = 2;
  while (cursor < bytes.length) {
    if (bytes[cursor++] !== 0xff) return null;
    while (bytes[cursor] === 0xff) cursor++;
    const marker = bytes[cursor++];
    if (marker === undefined) return null;
    if (marker === 0xd9 || marker === 0xda) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (cursor + 2 > bytes.length) return null;
    const length = bytes[cursor] * 256 + bytes[cursor + 1];
    if (length < 2 || cursor + length > bytes.length) return null;
    if (START_OF_FRAME.has(marker)) {
      if (length < 7 || cursor + 7 > bytes.length) return null;
      const precision = bytes[cursor + 2];
      const height = bytes[cursor + 3] * 256 + bytes[cursor + 4];
      const width = bytes[cursor + 5] * 256 + bytes[cursor + 6];
      if (!precision || width === 0 || height === 0) return null;
      return { width, height };
    }
    cursor += length;
  }
  return null;
}
