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
