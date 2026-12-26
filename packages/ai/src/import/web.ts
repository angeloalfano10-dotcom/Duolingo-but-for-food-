// Getting readable text out of a recipe web page, for the importer's link path.
// The parser in parser.ts does the recipe understanding; this only turns HTML into lines.
// Fetching is guarded against SSRF: http(s) only, no private or loopback addresses (checked
// after DNS resolution), a few redirects at most, a size cap and a timeout.

const BLOCK_END = /<\/(p|div|li|h[1-6]|tr|section|article|ul|ol|table|header|footer|main)>/gi;
const MAX_BYTES = 2_000_000;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15_000;

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(BLOCK_END, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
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
  [0xc0a80000, 0xc0a8ffff], // 192.168.0.0/16 private
  [0xc0000200, 0xc00002ff], // 192.0.2.0/24 documentation
  [0xc6336400, 0xc63364ff], // 198.51.100.0/24 documentation
  [0xcb007100, 0xcb0071ff], // 203.0.113.0/24 documentation
  [0xe0000000, 0xefffffff], // 224.0.0.0/4 multicast
  [0xf0000000, 0xffffffff], // 240.0.0.0/4 reserved
];

function isBlockedV6(address: string): boolean {
  const lower = address.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) {
    const v4 = v4ToInt(mapped[1]!);
    return v4 === null || isBlockedV4(v4);
  }
  const first = lower.split(':')[0] ?? '';
  const hextet = parseInt(first === '' ? '0' : first, 16);
  if (!Number.isFinite(hextet)) return true;
  if ((hextet & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((hextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((hextet & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

function isBlockedV4(value: number): boolean {
  return BLOCKED_V4.some(([start, end]) => value >= start && value <= end);
}

/** True for addresses a recipe link must never reach: loopback, private, link-local, broadcast. */
export function isBlockedAddress(address: string): boolean {
  const trimmed = address.trim().replace(/^\[|\]$/g, '');
  const v4 = v4ToInt(trimmed);
  if (v4 !== null) return isBlockedV4(v4);
  if (trimmed.includes(':')) return isBlockedV6(trimmed);
  return false;
}

const BLOCKED_HOSTNAMES = /^(localhost|.*\.localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/i;

/** Validates a recipe link before any request goes out. Throws UnsafeUrlError. */
export function checkImportUrl(raw: string): URL {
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

async function ensurePublicHost(url: URL, resolveHost: HostResolver): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (v4ToInt(host) !== null || host.includes(':')) {
    if (isBlockedAddress(host)) throw new UnsafeUrlError('Private addresses cannot be imported.');
    return;
  }
  let addresses: string[];
  try {
    addresses = await resolveHost(host);
  } catch {
    return; // Let the fetch itself report that the host does not resolve.
  }
  for (const address of addresses) {
    if (isBlockedAddress(address)) throw new UnsafeUrlError('This link points at a private address.');
  }
}

export interface FetchPageOptions {
  fetchImpl?: typeof fetch;
  resolveHost?: HostResolver;
}

/**
 * Fetches a recipe page and returns its readable text, or '' when the page cannot be read.
 * Throws UnsafeUrlError when the link points somewhere a recipe page should not (localhost,
 * private network, an odd scheme, too many redirects).
 */
export async function fetchPageText(url: string, options: FetchPageOptions = {}): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const resolveHost = options.resolveHost ?? defaultResolveHost;
  let current = checkImportUrl(url);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await ensurePublicHost(current, resolveHost);
    const response = await fetchImpl(current.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        'user-agent': 'ButterthumbImporter/1.0 (+https://butterthumb.app)',
        accept: 'text/html,application/xhtml+xml',
      },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) return '';
      current = checkImportUrl(new URL(location, current).toString());
      continue;
    }
    if (!response.ok) return '';
    const html = await response.text();
    return htmlToText(html.slice(0, MAX_BYTES));
  }
  throw new UnsafeUrlError('Too many redirects.');
}
