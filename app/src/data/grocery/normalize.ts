// Normalisation and deterministic formatting helpers shared by the catalogue, search,
// personalisation and quantity parser. Kept dependency-free so it runs in Hermes and Node.

const ACCENT_MAP: Record<string, string> = {
  à: 'a', á: 'a', â: 'a', ã: 'a', ä: 'a', å: 'a', ā: 'a', ă: 'a', ą: 'a', æ: 'ae',
  ç: 'c', ć: 'c', č: 'c', Ĉ: 'c', ď: 'd', đ: 'd', è: 'e', é: 'e', ê: 'e', ë: 'e',
  ē: 'e', ĕ: 'e', ė: 'e', ę: 'e', ě: 'e', ğ: 'g', ĝ: 'g', ģ: 'g', ĥ: 'h', ħ: 'h',
  ì: 'i', í: 'i', î: 'i', ï: 'i', ĩ: 'i', ī: 'i', ĭ: 'i', į: 'i', ı: 'i', ĵ: 'j',
  ķ: 'k', ĺ: 'l', ļ: 'l', ľ: 'l', ł: 'l', ñ: 'n', ń: 'n', ņ: 'n', ň: 'n', ò: 'o',
  ó: 'o', ô: 'o', õ: 'o', ö: 'o', ø: 'o', ō: 'o', ŏ: 'o', ő: 'o', œ: 'oe', ŕ: 'r',
  ŗ: 'r', ř: 'r', ś: 's', ŝ: 's', ş: 's', š: 's', ß: 'ss', ţ: 't', ť: 't', ŧ: 't',
  ù: 'u', ú: 'u', û: 'u', ü: 'u', ũ: 'u', ū: 'u', ŭ: 'u', ů: 'u', ű: 'u', ų: 'u',
  ŵ: 'w', ý: 'y', ÿ: 'y', ź: 'z', ż: 'z', ž: 'z',
};

/** Lowercase, strip diacritics and punctuation, collapse whitespace. */
export function normalizeTerm(raw: string): string {
  let value = (raw ?? '').toString().toLowerCase().normalize('NFKD');
  let out = '';
  for (const ch of value) {
    const mapped = ACCENT_MAP[ch];
    if (mapped) {
      out += mapped;
    } else if (ch >= '\u0300' && ch <= '\u036f') {
      continue;
    } else {
      out += ch;
    }
  }
  value = out;
  // Treat ampersands, slashes and hyphens as separators (so "veg-and-herbs" searches work).
  value = value.replace(/[&/\\,+]/g, ' ').replace(/[^a-z0-9' ]+/g, ' ').replace(/'/g, '');
  return value.replace(/\s+/g, ' ').trim();
}

export function tokenizeNormalized(normalized: string): string[] {
  if (!normalized) return [];
  return normalized.split(' ').filter((token) => token.length > 0);
}

/** Simple English plural used only as an additional index form, never as a separate item. */
export function pluralizeTerm(term: string): string {
  const value = term.trim();
  if (!value) return value;
  const lower = value.toLowerCase();
  if (lower.endsWith('s') && !lower.endsWith('ss') && !lower.endsWith('us') && !lower.endsWith('is')) {
    return value;
  }
  if (/(s|x|z|ch|sh)$/.test(lower)) return `${value}es`;
  if (/[^aeiou]y$/.test(lower)) return `${value.slice(0, -1)}ies`;
  if (lower.endsWith('fe')) return `${value.slice(0, -2)}ves`;
  if (lower.endsWith('f') && !lower.endsWith('ff')) return `${value.slice(0, -1)}ves`;
  if (lower.endsWith('o') && !/[aeiou]o$/.test(lower)) return `${value}es`;
  return `${value}s`;
}

export function singularizeTerm(term: string): string {
  const value = term.trim();
  const lower = value.toLowerCase();
  if (lower.endsWith('ies') && lower.length > 4) return `${value.slice(0, -3)}y`;
  if (/(ches|shes|sses|xes|zes)$/.test(lower) && lower.length > 4) return value.slice(0, -2);
  if (lower.endsWith('oes') && lower.length > 4) return value.slice(0, -2);
  if (lower.endsWith('ves') && lower.length > 4) return `${value.slice(0, -3)}f`;
  if (lower.endsWith('s') && !lower.endsWith('ss') && !lower.endsWith('us') && !lower.endsWith('is') && lower.length > 2) {
    return value.slice(0, -1);
  }
  return value;
}

export function slugifyTerm(term: string): string {
  return normalizeTerm(term).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Stable non-cryptographic hash for deterministic id suffixes (collision handling only). */
export function stableHash(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/** Damerau-Levenshtein (optimal string alignment) distance with an early exit bound. */
export function editDistance(left: string, right: string, maxDistance: number): number {
  const a = left;
  const b = right;
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDistance) return maxDistance + 1;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let prevPrev = new Array<number>(b.length + 1).fill(0);
  let prev = new Array<number>(b.length + 1).fill(0);
  let current = new Array<number>(b.length + 1).fill(0);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    current[0] = i;
    let rowMin = current[0]!;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(
        prev[j]! + 1,
        current[j - 1]! + 1,
        prev[j - 1]! + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, prevPrev[j - 2]! + 1);
      }
      current[j] = value;
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > maxDistance) return maxDistance + 1;
    const swap = prevPrev;
    prevPrev = prev;
    prev = current;
    current = swap;
  }
  return prev[b.length]!;
}

/** Words ignored when matching multi-word queries, never used alone. */
export const STOP_WORDS = new Set([
  'a', 'an', 'the', 'of', 'and', 'or', 'for', 'with', 'some', 'fresh', 'pack',
]);

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '';
  const rounded = Math.round(value * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded).replace(/0+$/, '').replace(/\.$/, '');
}
