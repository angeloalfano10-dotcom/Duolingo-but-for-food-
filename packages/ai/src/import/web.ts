// Getting readable text out of a recipe web page, for the importer's link path.
// The parser in parser.ts does the recipe understanding; this only turns HTML into lines.
// Fetching is guarded against SSRF: http(s) only, no credentials in the URL, no localhost or
// private/link-local addresses (checked as literals and after DNS resolution, on every redirect),
// DNS answers pinned to the validated address, a few redirects at most, a size cap while reading
// the body and a timeout.

const MAX_BYTES = 2_000_000;
const MAX_HTML_CHARS = 2_000_000;
const MAX_HEADER_BYTES = 65_536;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15_000;
/** Longest recipe link accepted (and stored as sourceUrl) for any import path. */
export const MAX_IMPORT_URL_LENGTH = 2048;

const FETCH_HEADERS: Record<string, string> = {
  'user-agent': 'ButterthumbImporter/1.0 (+https://butterthumb.app)',
  accept: 'text/html,application/xhtml+xml',
};

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

const BLOCK_CLOSE_TAGS = [
  'p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr',
  'section', 'article', 'ul', 'ol', 'table', 'header', 'footer', 'main',
];
const SKIP_CONTENT_TAGS = ['script', 'style', 'noscript'];
const ENTITY_PATTERNS: Array<[RegExp, string]> = [
  [/&nbsp;/gi, ' '],
  [/&amp;/gi, '&'],
  [/&quot;/gi, '"'],
  [/&#39;|&apos;/gi, "'"],
  [/&lt;/gi, '<'],
  [/&gt;/gi, '>'],
];

function isHtmlWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d
    || code === 0x0b || code === 0x0c || code === 0xa0;
}

function isTagBoundary(code: number): boolean {
  return Number.isNaN(code) || code === 0x3e || code === 0x2f || isHtmlWhitespace(code);
}

// HTML tag matching is ASCII-only; toLowerCase() must not be used because Unicode characters
// such as İ (U+0130) expand when lowercased and shift offsets into the source string.
function asciiLower(value: string): string {
  return value.replace(/[A-Z]/g, (character) =>
    String.fromCharCode(character.charCodeAt(0) + 32));
}

/** Turns fetched HTML into trimmed text lines in one bounded linear pass. */
export function htmlToText(html: string): string {
  if (typeof html !== 'string' || html.length === 0) return '';
  const source = html.length > MAX_HTML_CHARS ? html.slice(0, MAX_HTML_CHARS) : html;
  const lower = asciiLower(source);
  const pieces: string[] = [];
  const skipTagWithoutClose = new Set<string>();
  let noCommentClose = false;
  let cursor = 0;
  let textStart = 0;

  const emitText = (end: number): void => {
    if (end > textStart) pieces.push(source.slice(textStart, end));
  };
  const skipTagContent = (tag: string, start: number, nameEnd: number): number => {
    if (skipTagWithoutClose.has(tag)) return -1;
    const closeIndex = lower.indexOf(`</${tag}>`, nameEnd);
    if (closeIndex < 0) {
      // A missing closing tag means none exists later either, so avoid rescanning the tail.
      skipTagWithoutClose.add(tag);
      return -1;
    }
    emitText(start);
    pieces.push(' ');
    return closeIndex + tag.length + 3;
  };

  while (cursor < source.length) {
    const lt = source.indexOf('<', cursor);
    if (lt < 0) break;

    if (source.startsWith('<!--', lt) && !noCommentClose) {
      const close = source.indexOf('-->', lt + 4);
      if (close >= 0) {
        emitText(lt);
        pieces.push(' ');
        cursor = close + 3;
        textStart = cursor;
        continue;
      }
      noCommentClose = true;
    }

    let skippedTo = -1;
    for (const tag of SKIP_CONTENT_TAGS) {
      const nameEnd = lt + 1 + tag.length;
      if (!lower.startsWith(`<${tag}`, lt) || !isTagBoundary(lower.charCodeAt(nameEnd))) continue;
      skippedTo = skipTagContent(tag, lt, nameEnd);
      if (skippedTo >= 0) break;
    }
    if (skippedTo >= 0) {
      cursor = skippedTo;
      textStart = cursor;
      continue;
    }

    if (lower.startsWith('<br', lt)) {
      let probe = lt + 3;
      while (probe < source.length && isHtmlWhitespace(source.charCodeAt(probe))) probe += 1;
      if (source[probe] === '/') probe += 1;
      if (source[probe] === '>') {
        emitText(lt);
        pieces.push('\n');
        cursor = probe + 1;
        textStart = cursor;
        continue;
      }
    }

    if (lower.startsWith('</', lt)) {
      let matched = false;
      for (const tag of BLOCK_CLOSE_TAGS) {
        if (lower.startsWith(`</${tag}>`, lt)) {
          emitText(lt);
          pieces.push('\n');
          cursor = lt + 3 + tag.length;
          textStart = cursor;
          matched = true;
          break;
        }
      }
      if (matched) continue;
    }

    const gt = source.indexOf('>', lt + 1);
    if (gt < 0) break;
    if (gt === lt + 1) {
      // `<>` is not a tag for the previous parser either; keep the `<` as text.
      cursor = lt + 1;
      continue;
    }
    emitText(lt);
    pieces.push(' ');
    cursor = gt + 1;
    textStart = cursor;
  }

  emitText(source.length);
  let text = pieces.join('');
  for (const [pattern, replacement] of ENTITY_PATTERNS) {
    text = text.replace(pattern, replacement);
  }
  return text
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

function v4ToInt(address: string): number | null {
  const parts = address.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = value * 256 + n;
  }
  return value;
}

const BLOCKED_V4: Array<[number, number]> = [
  [0x00000000, 0x00ffffff], // 0.0.0.0/8 "this network"
  [0x0a000000, 0x0affffff], // 10.0.0.0/8 private
  [0x64400000, 0x647fffff], // 100.64.0.0/10 carrier NAT
  [0x7f000000, 0x7fffffff], // 127.0.0.0/8 loopback
  [0xa9fe0000, 0xa9feffff], // 169.254.0.0/16 link-local (cloud metadata)
  [0xac100000, 0xac1fffff], // 172.16.0.0/12 private
  [0xc0000000, 0xc00000ff], // 192.0.0.0/24 protocol assignments
  [0xc0000200, 0xc00002ff], // 192.0.2.0/24 documentation
  [0xc0a80000, 0xc0a8ffff], // 192.168.0.0/16 private
  [0xc6120000, 0xc613ffff], // 198.18.0.0/15 benchmarking
  [0xc6336400, 0xc63364ff], // 198.51.100.0/24 documentation
  [0xcb007100, 0xcb0071ff], // 203.0.113.0/24 documentation
  [0xe0000000, 0xefffffff], // 224.0.0.0/4 multicast
  [0xf0000000, 0xffffffff], // 240.0.0.0/4 reserved
];

function isBlockedV4(value: number): boolean {
  return BLOCKED_V4.some(([start, end]) => value >= start && value <= end);
}

/** Expands an IPv6 address (including dotted or hextet IPv4-mapped forms) to eight hextets. */
function v6Hextets(input: string): number[] | null {
  let address = input.toLowerCase().trim().replace(/^\[|\]$/g, '');
  const zone = address.indexOf('%');
  if (zone >= 0) address = address.slice(0, zone);
  if (!address.includes(':')) return null;

  const lastColon = address.lastIndexOf(':');
  if (lastColon >= 0) {
    const last = address.slice(lastColon + 1);
    if (last.includes('.')) {
      const v4 = v4ToInt(last);
      if (v4 === null) return null;
      const high = ((v4 >>> 16) & 0xffff).toString(16);
      const low = (v4 & 0xffff).toString(16);
      address = `${address.slice(0, lastColon + 1)}${high}:${low}`;
    }
  }

  const doubleColon = address.indexOf('::');
  let head: string[];
  let tail: string[];
  if (doubleColon >= 0) {
    if (address.indexOf('::', doubleColon + 2) >= 0) return null;
    const left = address.slice(0, doubleColon);
    const right = address.slice(doubleColon + 2);
    head = left === '' ? [] : left.split(':');
    tail = right === '' ? [] : right.split(':');
    if (head.length + tail.length > 7) return null;
    for (const part of [...head, ...tail]) {
      if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    }
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    return [
      ...head.map((part) => parseInt(part, 16)),
      ...Array.from({ length: missing }, () => 0),
      ...tail.map((part) => parseInt(part, 16)),
    ];
  }

  const parts = address.split(':');
  if (parts.length !== 8) return null;
  const values: number[] = [];
  for (const part of parts) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
    values.push(parseInt(part, 16));
  }
  return values;
}

function isBlockedV6(address: string): boolean {
  const groups = v6Hextets(address);
  if (!groups) return true;
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [
    number, number, number, number, number, number, number, number,
  ];
  const lower32 = g6 * 65_536 + g7;
  // IPv4-mapped ::ffff:a.b.c.d and IPv4-compatible ::a.b.c.d (including :: and ::1).
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0 || g5 === 0xffff)) {
    return isBlockedV4(lower32);
  }
  // IPv4-translated ::ffff:0:a.b.c.d.
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) {
    return isBlockedV4(lower32);
  }
  // NAT64 64:ff9b::/96 and its local-use block 64:ff9b:1::/48.
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return isBlockedV4(lower32);
  }
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0x0001) return true;
  // 6to4 embeds an IPv4 address in the next 32 bits; Teredo is IPv6-in-UDP trickery.
  if (g0 === 0x2002) return isBlockedV4(g1 * 65_536 + g2);
  if (g0 === 0x2001 && g1 === 0x0000) return true;
  // Documentation 2001:db8::/32.
  if (g0 === 0x2001 && g1 === 0x0db8) return true;
  if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g0 & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  if ((g0 & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

/** True for addresses a recipe link must never reach: loopback, private, link-local, broadcast. */
export function isBlockedAddress(address: string): boolean {
  const trimmed = address.trim().replace(/^\[|\]$/g, '');
  const v4 = v4ToInt(trimmed);
  if (v4 !== null) return isBlockedV4(v4);
  if (trimmed.includes(':')) return isBlockedV6(trimmed);
  return false;
}

const BLOCKED_HOSTNAMES =
  /^(localhost\.?|.*\.localhost\.?|.*\.local\.?|.*\.internal\.?|metadata\.google\.internal\.?)$/i;

/** Validates a recipe link before any request goes out. Throws UnsafeUrlError. */
export function checkImportUrl(raw: string): URL {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new UnsafeUrlError('Not a valid link.');
  }
  if (raw.length > MAX_IMPORT_URL_LENGTH) {
    throw new UnsafeUrlError('This link is too long.');
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError('Not a valid link.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new UnsafeUrlError('Only http and https links can be imported.');
  }
  if (url.username !== '' || url.password !== '') {
    throw new UnsafeUrlError('Links with a username or password are not fetched.');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === '') throw new UnsafeUrlError('The link has no host.');
  if (BLOCKED_HOSTNAMES.test(host)) throw new UnsafeUrlError('Local addresses cannot be imported.');
  if (isBlockedAddress(host)) throw new UnsafeUrlError('Private addresses cannot be imported.');
  return url;
}

export type HostResolver = (hostname: string) => Promise<string[]>;

async function defaultResolveHost(hostname: string): Promise<string[]> {
  if (v4ToInt(hostname) !== null || hostname.includes(':')) return [hostname];
  const dns = await import('node:dns/promises');
  const records = await dns.lookup(hostname, { all: true });
  return records.map((record) => record.address);
}

async function resolvePublicAddresses(url: URL, resolveHost: HostResolver): Promise<string[]> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (v4ToInt(host) !== null || host.includes(':')) {
    if (isBlockedAddress(host)) throw new UnsafeUrlError('Private addresses cannot be imported.');
    return [host];
  }
  let resolved: string[];
  try {
    resolved = await resolveHost(host);
  } catch {
    throw new UnsafeUrlError('This link could not be resolved.');
  }
  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new UnsafeUrlError('This link could not be resolved.');
  }
  const addresses: string[] = [];
  for (const raw of resolved) {
    const address = String(raw).trim().replace(/^\[|\]$/g, '');
    if (v4ToInt(address) === null && v6Hextets(address) === null) {
      throw new UnsafeUrlError('This link could not be resolved.');
    }
    if (isBlockedAddress(address)) throw new UnsafeUrlError('This link points at a private address.');
    if (!addresses.includes(address)) addresses.push(address);
  }
  if (addresses.length === 0) throw new UnsafeUrlError('This link could not be resolved.');
  return addresses;
}

interface PinnedResponse {
  status: number;
  headers: Headers;
  body: Uint8Array;
  truncated: boolean;
}

function concatBytes(chunks: Uint8Array[], total: number): Uint8Array {
  if (chunks.length === 0) return new Uint8Array(0);
  if (chunks.length === 1) return chunks[0]!;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function readResponseBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length > maxBytes ? bytes.subarray(0, maxBytes) : bytes;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.length === 0) continue;
      const remaining = maxBytes - total;
      if (remaining <= 0) {
        await reader.cancel();
        break;
      }
      if (value.length > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      total += value.length;
      if (total >= maxBytes) {
        await reader.cancel();
        break;
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // The stream was already cancelled.
    }
  }
  return concatBytes(chunks, total);
}

interface NodeRequest {
  on(event: string, listener: (...args: any[]) => void): void;
  destroy(error?: Error): void;
  end(): void;
}

interface NodeResponse {
  statusCode?: number;
  headers: Record<string, string | string[] | undefined>;
  on(event: string, listener: (...args: any[]) => void): void;
  destroy(): void;
}

async function nodePinnedRequest(
  url: URL,
  address: string,
  headers: Record<string, string>,
  maxBytes: number,
  timeoutMs: number,
): Promise<PinnedResponse> {
  const isHttps = url.protocol === 'https:';
  const module = isHttps ? await import('node:https') : await import('node:http');
  const net = await import('node:net');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const port = url.port !== '' ? Number(url.port) : isHttps ? 443 : 80;
  const family = net.isIP(address) || (address.includes(':') ? 6 : 4);

  return await new Promise<PinnedResponse>((resolvePromise, rejectPromise) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (result?: PinnedResponse, error?: Error): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (error) rejectPromise(error);
      else resolvePromise(result!);
    };

    const options: Record<string, unknown> = {
      protocol: url.protocol,
      hostname: host,
      port,
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      headers: { ...headers, host: url.host, connection: 'close' },
      agent: false,
      lookup: (
        _hostname: string,
        lookupOptions: { all?: boolean } | undefined,
        callback: (...args: unknown[]) => void,
      ): void => {
        if (lookupOptions && lookupOptions.all) callback(null, [{ address, family }]);
        else callback(null, address, family);
      },
      servername: isHttps ? host : undefined,
      timeout: timeoutMs,
    };

    let request: NodeRequest;
    try {
      const requestFn = module.request as unknown as (
        requestOptions: Record<string, unknown>,
        callback: (response: NodeResponse) => void,
      ) => NodeRequest;
      request = requestFn(options, (response) => {
        const responseHeaders = new Headers();
        for (const [key, value] of Object.entries(response.headers)) {
          if (Array.isArray(value)) {
            for (const item of value) responseHeaders.append(key, String(item));
          } else if (value !== undefined) {
            responseHeaders.append(key, String(value));
          }
        }
        const status = typeof response.statusCode === 'number' ? response.statusCode : 0;
        const chunks: Uint8Array[] = [];
        let total = 0;
        let truncated = false;
        const complete = (): void => {
          finish({ status, headers: responseHeaders, body: concatBytes(chunks, total), truncated });
        };
        response.on('data', (chunk: unknown) => {
          if (settled) return;
          const bytes = typeof chunk === 'string' ? new TextEncoder().encode(chunk) : (chunk as Uint8Array);
          const remaining = maxBytes - total;
          if (remaining <= 0) {
            truncated = true;
            complete();
            response.destroy();
            return;
          }
          if (bytes.length > remaining) {
            chunks.push(bytes.subarray(0, remaining));
            total += remaining;
            truncated = true;
            complete();
            response.destroy();
            return;
          }
          chunks.push(bytes);
          total += bytes.length;
        });
        response.on('end', complete);
        response.on('error', (error: unknown) => finish(undefined, error as Error));
      });
    } catch (error) {
      rejectPromise(error as Error);
      return;
    }

    timer = setTimeout(() => request.destroy(new Error('The page took too long to answer.')), timeoutMs);
    request.on('timeout', () => request.destroy(new Error('The page took too long to answer.')));
    request.on('error', (error: unknown) => finish(undefined, error as Error));
    request.end();
  });
}

interface DenoConnection {
  read(buffer: Uint8Array): Promise<number | null>;
  write(buffer: Uint8Array): Promise<number>;
  close(): void;
}

interface DenoRuntime {
  connect(options: { hostname: string; port: number }): Promise<DenoConnection>;
  startTls(connection: DenoConnection, options: { hostname: string }): Promise<DenoConnection>;
}

function denoRuntime(): DenoRuntime | null {
  const candidate = (globalThis as { Deno?: { connect?: unknown; startTls?: unknown } }).Deno;
  if (candidate && typeof candidate.connect === 'function' && typeof candidate.startTls === 'function') {
    return candidate as unknown as DenoRuntime;
  }
  return null;
}

class ConnectionReader {
  private pending = new Uint8Array(0);
  private ended = false;

  constructor(private readonly connection: DenoConnection) {}

  private async fill(): Promise<boolean> {
    if (this.ended) return false;
    const chunk = new Uint8Array(16_384);
    const count = await this.connection.read(chunk);
    if (count === null) {
      this.ended = true;
      return false;
    }
    if (count > 0) {
      const next = new Uint8Array(this.pending.length + count);
      next.set(this.pending, 0);
      next.set(chunk.subarray(0, count), this.pending.length);
      this.pending = next;
    }
    return true;
  }

  async readLine(maxLength = 8_192): Promise<string> {
    for (;;) {
      for (let i = 0; i + 1 < this.pending.length; i += 1) {
        if (this.pending[i] === 13 && this.pending[i + 1] === 10) {
          const line = new TextDecoder().decode(this.pending.subarray(0, i));
          this.pending = this.pending.slice(i + 2);
          return line;
        }
      }
      if (this.pending.length > maxLength) throw new Error('The page sent oversized headers.');
      const more = await this.fill();
      if (!more) {
        if (this.pending.length === 0) return '';
        throw new Error('The page closed before sending a complete response.');
      }
    }
  }

  async readExact(length: number): Promise<Uint8Array> {
    while (this.pending.length < length) {
      const more = await this.fill();
      if (!more && this.pending.length < length) throw new Error('The page ended early.');
    }
    const piece = this.pending.slice(0, length);
    this.pending = this.pending.slice(length);
    return piece;
  }

  async readSome(maxBytes: number): Promise<Uint8Array | null> {
    if (this.pending.length === 0) {
      const more = await this.fill();
      if (!more && this.pending.length === 0) return null;
    }
    const take = Math.min(maxBytes, this.pending.length);
    const piece = this.pending.slice(0, take);
    this.pending = this.pending.slice(take);
    return piece;
  }

  async readUntilClosed(maxBytes: number): Promise<{ bytes: Uint8Array; truncated: boolean }> {
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const remaining = maxBytes - total;
      if (remaining <= 0) {
        if (this.pending.length > 0) {
          return { bytes: concatBytes(chunks, total), truncated: true };
        }
        const more = await this.fill();
        return { bytes: concatBytes(chunks, total), truncated: more && this.pending.length > 0 };
      }
      const piece = await this.readSome(remaining);
      if (piece === null) break;
      chunks.push(piece);
      total += piece.length;
      if (total >= maxBytes) {
        if (this.pending.length > 0) {
          return { bytes: concatBytes(chunks, total), truncated: true };
        }
        const more = await this.fill();
        return { bytes: concatBytes(chunks, total), truncated: more && this.pending.length > 0 };
      }
    }
    return { bytes: concatBytes(chunks, total), truncated: false };
  }
}

async function readChunkedBody(
  reader: ConnectionReader,
  maxBytes: number,
): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  for (;;) {
    const sizeLine = await reader.readLine();
    if (sizeLine === '') throw new Error('The page sent a bad chunked response.');
    const semicolon = sizeLine.indexOf(';');
    const sizeHex = (semicolon >= 0 ? sizeLine.slice(0, semicolon) : sizeLine).trim();
    if (!/^[0-9a-fA-F]+$/.test(sizeHex)) throw new Error('The page sent a bad chunk size.');
    const size = parseInt(sizeHex, 16);
    if (!Number.isFinite(size)) throw new Error('The page sent a bad chunk size.');
    if (size === 0) {
      for (let lines = 0; lines < 100; lines += 1) {
        const trailer = await reader.readLine();
        if (trailer === '') break;
      }
      return { bytes: concatBytes(chunks, total), truncated };
    }
    let remaining = size;
    while (remaining > 0) {
      if (total >= maxBytes) return { bytes: concatBytes(chunks, total), truncated: true };
      const piece = await reader.readSome(Math.min(remaining, maxBytes - total));
      if (piece === null) throw new Error('The page ended mid-chunk.');
      chunks.push(piece);
      total += piece.length;
      remaining -= piece.length;
    }
    const terminator = await reader.readExact(2);
    if (terminator[0] !== 13 || terminator[1] !== 10) {
      throw new Error('The page sent a bad chunk terminator.');
    }
  }
}

async function writeAll(connection: DenoConnection, bytes: Uint8Array): Promise<void> {
  let written = 0;
  while (written < bytes.length) {
    const count = await connection.write(bytes.subarray(written));
    if (count <= 0) throw new Error('The connection closed while sending the request.');
    written += count;
  }
}

async function denoPinnedRequest(
  url: URL,
  address: string,
  headers: Record<string, string>,
  maxBytes: number,
  timeoutMs: number,
): Promise<PinnedResponse> {
  const deno = denoRuntime();
  if (!deno) throw new Error('Networking is unavailable.');
  const isHttps = url.protocol === 'https:';
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const port = url.port !== '' ? Number(url.port) : isHttps ? 443 : 80;
  let connection = await deno.connect({
    hostname: address.replace(/^\[|\]$/g, ''),
    port,
  });
  let closed = false;
  let timedOut = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    try {
      connection.close();
    } catch {
      // Already closed.
    }
  };
  const timer = setTimeout(() => {
    timedOut = true;
    close();
  }, timeoutMs);

  try {
    if (isHttps) connection = await deno.startTls(connection, { hostname: host });
    const lines = [`GET ${url.pathname}${url.search} HTTP/1.1`, `Host: ${url.host}`, 'Connection: close'];
    for (const [name, value] of Object.entries(headers)) lines.push(`${name}: ${value}`);
    await writeAll(connection, new TextEncoder().encode(`${lines.join('\r\n')}\r\n\r\n`));

    const reader = new ConnectionReader(connection);
    const statusLine = await reader.readLine();
    const statusMatch = /^HTTP\/\d(?:\.\d)?\s+(\d{3})\b/.exec(statusLine);
    if (!statusMatch) throw new Error('The page sent an invalid response.');
    const status = Number(statusMatch[1]);
    const responseHeaders = new Headers();
    let headerBytes = statusLine.length;
    for (;;) {
      const line = await reader.readLine();
      headerBytes += line.length + 2;
      if (headerBytes > MAX_HEADER_BYTES) throw new Error('The page sent oversized headers.');
      if (line === '') break;
      const colon = line.indexOf(':');
      if (colon > 0) {
        responseHeaders.append(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
      }
    }
    if (status === 204 || status === 304 || (status >= 300 && status < 400)) {
      return { status, headers: responseHeaders, body: new Uint8Array(0), truncated: false };
    }

    const transfer = responseHeaders.get('transfer-encoding')?.toLowerCase() ?? '';
    let body: { bytes: Uint8Array; truncated: boolean };
    if (transfer.includes('chunked')) {
      body = await readChunkedBody(reader, maxBytes);
    } else {
      const lengthHeader = responseHeaders.get('content-length');
      if (lengthHeader !== null && /^\d+$/.test(lengthHeader.trim())) {
        const length = Number(lengthHeader.trim());
        const chunks: Uint8Array[] = [];
        let total = 0;
        const target = Math.min(length, maxBytes);
        while (total < target) {
          const piece = await reader.readSome(target - total);
          if (piece === null) break;
          chunks.push(piece);
          total += piece.length;
        }
        body = { bytes: concatBytes(chunks, total), truncated: length > maxBytes };
      } else {
        body = await reader.readUntilClosed(maxBytes);
      }
    }
    if (timedOut) throw new Error('The page took too long to answer.');
    return { status, headers: responseHeaders, body: body.bytes, truncated: body.truncated };
  } finally {
    clearTimeout(timer);
    close();
  }
}

async function pinnedRequest(
  url: URL,
  address: string,
  maxBytes: number,
  timeoutMs: number,
): Promise<PinnedResponse> {
  if (denoRuntime() !== null) {
    return await denoPinnedRequest(url, address, FETCH_HEADERS, maxBytes, timeoutMs);
  }
  return await nodePinnedRequest(url, address, FETCH_HEADERS, maxBytes, timeoutMs);
}

export interface FetchPageOptions {
  fetchImpl?: typeof fetch;
  resolveHost?: HostResolver;
}

/**
 * Fetches a recipe page and returns its readable text, or '' when the page cannot be read.
 * Throws UnsafeUrlError when the link points somewhere a recipe page should not (localhost,
 * private network, an odd scheme, too many redirects, a host that does not resolve).
 */
export async function fetchPageText(url: string, options: FetchPageOptions = {}): Promise<string> {
  const customFetch = options.fetchImpl;
  const resolveHost = options.resolveHost ?? defaultResolveHost;
  let current = checkImportUrl(url);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const addresses = await resolvePublicAddresses(current, resolveHost);

    let status: number;
    let headers: Headers;

    if (customFetch) {
      const response = await customFetch(current.toString(), {
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: FETCH_HEADERS,
      });
      status = response.status;
      headers = response.headers;
      if (status >= 300 && status < 400) {
        const location = headers.get('location');
        if (!location) return '';
        current = checkImportUrl(new URL(location, current).toString());
        continue;
      }
      if (status < 200 || status >= 300) return '';
      const body = await readResponseBytes(response, MAX_BYTES);
      return htmlToText(new TextDecoder().decode(body));
    }

    let result: PinnedResponse | null = null;
    let lastError: unknown = null;
    for (const address of addresses) {
      try {
        result = await pinnedRequest(current, address, MAX_BYTES, TIMEOUT_MS);
        break;
      } catch (error) {
        lastError = error;
      }
    }
    if (!result) throw lastError instanceof Error ? lastError : new Error('The page could not be read.');
    status = result.status;
    headers = result.headers;
    if (status >= 300 && status < 400) {
      const location = headers.get('location');
      if (!location) return '';
      current = checkImportUrl(new URL(location, current).toString());
      continue;
    }
    if (status < 200 || status >= 300) return '';
    return htmlToText(new TextDecoder().decode(result.body));
  }
  throw new UnsafeUrlError('Too many redirects.');
}
