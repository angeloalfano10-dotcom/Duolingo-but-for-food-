// Deterministic local grocery search engine.
//
// Performance design:
// - Lazy, one-time index construction (never rebuilds on a keystroke).
// - A sorted vocabulary with binary-search prefix lookup (compact prefix index).
// - Token -> item postings for exact/prefix/word matching, including aliases and plurals.
// - Length-bucketed vocabulary scan with bounded Damerau-Levenshtein verification for typos.
// - A small bounded cache of base-ranked results per query; personalisation is applied on top
//   of those candidates without re-running matching.
// No network calls, no AI calls and no dependency on React Native APIs.

import { getCatalogueIndex } from './catalogue.ts';
import {
  STOP_WORDS,
  editDistance,
  normalizeTerm,
  pluralizeTerm,
  singularizeTerm,
  tokenizeNormalized,
} from './normalize.ts';
import type {
  GroceryItem,
  GrocerySearchOptions,
  GrocerySuggestion,
  MatchKind,
} from './types.ts';
import { parseGroceryQuantity } from './quantity.ts';

interface Posting {
  itemIndex: number;
  canonical: boolean;
}

interface SearchIndex {
  items: readonly GroceryItem[];
  vocabulary: string[];
  postings: Map<string, Posting[]>;
  tokensByLength: Map<number, string[]>;
  exactCanonical: Map<string, number>;
  exactAlias: Map<string, number>;
  itemTokenSets: Array<{ canonical: Set<string>; all: Set<string> }>;
  itemCanonicalTokens: string[][];
  builtAt: number;
}

let cachedIndex: SearchIndex | null = null;
let indexBuildMs = 0;

const MAX_QUERY_LENGTH = 80;
const MAX_PREFIX_TOKENS_PER_TERM = 300;
const MAX_PARTIAL_TOKENS_PER_TERM = 80;
const MAX_FUZZY_CANDIDATES_PER_TERM = 160;
const MAX_CANDIDATES = 80;
const CACHE_LIMIT = 64;

interface QueryCacheEntry {
  queryKey: string;
  candidates: BaseCandidate[];
}

interface BaseCandidate {
  itemIndex: number;
  baseScore: number;
  match: MatchKind;
  highlights: Array<[number, number]>;
}

const queryCache = new Map<string, QueryCacheEntry>();

function lowerBound(sorted: readonly string[], target: string): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sorted[mid]! < target) low = mid + 1;
    else high = mid;
  }
  return low;
}

function buildSearchIndex(): SearchIndex {
  const started = Date.now();
  const index = getCatalogueIndex();
  const items = index.items;
  const postings = new Map<string, Posting[]>();
  const exactCanonical = new Map<string, number>();
  const exactAlias = new Map<string, number>();
  const itemCanonicalTokens: string[][] = [];
  const itemTokenSets: SearchIndex['itemTokenSets'] = [];

  const addPosting = (token: string, itemIndex: number, canonical: boolean) => {
    if (!token) return;
    let list = postings.get(token);
    if (!list) {
      list = [];
      postings.set(token, list);
    }
    list.push({ itemIndex, canonical });
  };

  for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
    const item = items[itemIndex]!;
    exactCanonical.set(item.normalized, itemIndex);
    const canonicalTokens = tokenizeNormalized(item.normalized);
    itemCanonicalTokens[itemIndex] = canonicalTokens;
    const tokenFlags = new Map<string, boolean>();
    for (const token of canonicalTokens) tokenFlags.set(token, true);

    const aliasTerms = new Set<string>([item.singular, item.plural, ...item.aliases]);
    for (const term of aliasTerms) {
      const normalizedAlias = normalizeTerm(term);
      if (!normalizedAlias) continue;
      if (!exactAlias.has(normalizedAlias) && !exactCanonical.has(normalizedAlias)) {
        exactAlias.set(normalizedAlias, itemIndex);
      }
      for (const token of tokenizeNormalized(normalizedAlias)) {
        if (!tokenFlags.has(token)) tokenFlags.set(token, false);
      }
    }
    for (const [token, canonical] of tokenFlags) addPosting(token, itemIndex, canonical);
    itemTokenSets[itemIndex] = {
      canonical: new Set(canonicalTokens),
      all: new Set(tokenFlags.keys()),
    };
  }

  const vocabulary = [...postings.keys()].sort();
  const tokensByLength = new Map<number, string[]>();
  for (const token of vocabulary) {
    const list = tokensByLength.get(token.length) ?? [];
    list.push(token);
    tokensByLength.set(token.length, list);
  }

  indexBuildMs = Date.now() - started;
  return {
    items,
    vocabulary,
    postings,
    tokensByLength,
    exactCanonical,
    exactAlias,
    itemTokenSets,
    itemCanonicalTokens,
    builtAt: started,
  };
}

export function getGrocerySearchIndex(): SearchIndex {
  if (!cachedIndex) cachedIndex = buildSearchIndex();
  return cachedIndex;
}

export interface GrocerySearchStats {
  items: number;
  vocabulary: number;
  postings: number;
  buildMs: number;
  cachedQueries: number;
}

export function getGrocerySearchStats(): GrocerySearchStats {
  const index = cachedIndex;
  const postingCount = index
    ? [...index.postings.values()].reduce((total, list) => total + list.length, 0)
    : 0;
  return {
    items: index?.items.length ?? 0,
    vocabulary: index?.vocabulary.length ?? 0,
    postings: postingCount,
    buildMs: indexBuildMs,
    cachedQueries: queryCache.size,
  };
}

/** Forces a fresh lazy initialisation and returns how long it took (milliseconds). */
export function warmGrocerySearchIndex(): number {
  const started = Date.now();
  cachedIndex = buildSearchIndex();
  queryCache.clear();
  return Date.now() - started;
}

export function clearGrocerySearchCache(): void {
  queryCache.clear();
}

function fuzzyThreshold(length: number): number {
  if (length < 4) return 0;
  if (length === 4) return 1;
  return 2;
}

interface TokenMatch {
  token: string;
  quality: number;
  kind: 'exact' | 'prefix' | 'partial' | 'fuzzy';
  distance: number;
}

function prefixTokens(vocabulary: readonly string[], term: string): string[] {
  const start = lowerBound(vocabulary, term);
  const found: string[] = [];
  for (let index = start; index < vocabulary.length; index += 1) {
    const token = vocabulary[index]!;
    if (!token.startsWith(term)) break;
    found.push(token);
    if (found.length >= MAX_PREFIX_TOKENS_PER_TERM) break;
  }
  return found;
}

function fuzzyTokens(index: SearchIndex, term: string): TokenMatch[] {
  const threshold = fuzzyThreshold(term.length);
  if (threshold === 0) return [];
  const found: TokenMatch[] = [];
  const tried = new Set<string>();
  for (let delta = -threshold; delta <= threshold; delta += 1) {
    const length = term.length + delta;
    if (length <= 0) continue;
    const bucket = index.tokensByLength.get(length);
    if (!bucket) continue;
    for (const token of bucket) {
      if (tried.has(token)) continue;
      tried.add(token);
      if (found.length >= MAX_FUZZY_CANDIDATES_PER_TERM) break;
      const distance = editDistance(term, token, threshold);
      if (distance <= threshold) {
        // Fuzzy matches all sit in the weakest tier; popularity and specificity decide among
        // them so a two-edit staple (chikn -> chicken) is not buried under an obscure one-edit
        // token (chikn -> chin).
        const quality = 0.53;
        found.push({ token, quality, kind: 'fuzzy', distance });
      }
    }
    if (found.length >= MAX_FUZZY_CANDIDATES_PER_TERM) break;
  }
  return found;
}

function partialTokens(index: SearchIndex, term: string): TokenMatch[] {
  if (term.length < 4) return [];
  const found: TokenMatch[] = [];
  for (const token of index.vocabulary) {
    if (token.length <= term.length) continue;
    if (!token.includes(term)) continue;
    if (token.startsWith(term)) continue;
    found.push({ token, quality: 0.52, kind: 'partial', distance: 0 });
    if (found.length >= MAX_PARTIAL_TOKENS_PER_TERM) break;
  }
  return found;
}

function matchTokensForTerm(index: SearchIndex, term: string): TokenMatch[] {
  const matches = new Map<string, TokenMatch>();
  const exactVariants = new Set<string>([term]);
  const singular = singularizeTerm(term);
  if (singular && singular !== term) exactVariants.add(singular);
  const plural = pluralizeTerm(term);
  if (plural !== term) exactVariants.add(plural);
  for (const variant of exactVariants) {
    if (index.postings.has(variant) && !matches.has(variant)) {
      const quality = variant === term
        ? (term.length <= 3 ? 0.9 : 1)
        : (term.length <= 3 ? 0.88 : 0.97);
      matches.set(variant, {
        token: variant,
        quality,
        kind: 'exact',
        distance: 0,
      });
    }
  }
  for (const token of prefixTokens(index.vocabulary, term)) {
    if (!matches.has(token)) {
      const ratio = term.length / token.length;
      // For very short prefixes every plausible completion has similar evidence; popularity
      // and specificity (fewer extra words) should decide between "tomato" and "toma".
      const quality = term.length <= 3 ? 0.9 : 0.86 + Math.min(0.08, ratio * 0.08);
      matches.set(token, { token, quality, kind: 'prefix', distance: 0 });
    }
  }
  // Partial-word matches (for example "berg" -> aubergine) run alongside prefix matches but
  // carry a lower score so they never displace a word that actually starts with the query.
  for (const match of partialTokens(index, term)) {
    if (!matches.has(match.token)) matches.set(match.token, match);
  }
  // Fuzzy matching is a fallback when no exact/prefix/partial match exists, keeping common
  // queries fast and avoiding noisy typo matches alongside strong matches.
  if (matches.size === 0) {
    for (const match of fuzzyTokens(index, term)) {
      if (!matches.has(match.token)) matches.set(match.token, match);
    }
  }
  return [...matches.values()];
}

function highlightRanges(item: GroceryItem, queryTerms: readonly string[]): Array<[number, number]> {
  if (queryTerms.length === 0) return [];
  const ranges: Array<[number, number]> = [];
  const name = item.name;
  const wordPattern = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = wordPattern.exec(name)) !== null) {
    const word = match[0];
    const normalizedWord = normalizeTerm(word);
    if (!normalizedWord) continue;
    for (const term of queryTerms) {
      if (!term) continue;
      if (normalizedWord === term || normalizedWord.startsWith(term)) {
        ranges.push([match.index, match.index + word.length]);
        break;
      }
      if (term.length >= 4 && normalizedWord.length >= 4) {
        const threshold = fuzzyThreshold(term.length);
        if (threshold > 0 && editDistance(term, normalizedWord, threshold) <= threshold) {
          ranges.push([match.index, match.index + word.length]);
          break;
        }
      }
    }
  }
  return ranges;
}

function wordOrderBonus(
  itemTokens: readonly string[],
  queryTerms: readonly string[],
  matchedTokens: readonly string[][],
): { bonus: number; inOrder: boolean } {
  if (queryTerms.length < 2) return { bonus: 0, inOrder: true };
  // Check whether each query term's matched item token appears in the same order as the query.
  let cursor = 0;
  let inOrder = true;
  let contiguous = true;
  let lastIndex = -1;
  for (const tokensForTerm of matchedTokens) {
    let foundIndex = -1;
    for (const token of tokensForTerm) {
      const index = itemTokens.indexOf(token, cursor);
      if (index >= 0) {
        foundIndex = index;
        break;
      }
    }
    if (foundIndex === -1) {
      // Word-order variation: try from the start without advancing past previously matched.
      let any = -1;
      for (const token of tokensForTerm) {
        const index = itemTokens.indexOf(token);
        if (index >= 0) { any = index; break; }
      }
      if (any >= 0) {
        inOrder = false;
        contiguous = false;
        lastIndex = any;
      }
      continue;
    }
    if (lastIndex >= 0 && foundIndex !== lastIndex + 1) contiguous = false;
    lastIndex = foundIndex;
    cursor = foundIndex + 1;
  }
  return { bonus: contiguous ? 55 : inOrder ? 30 : -15, inOrder };
}

function candidateForWholeMatch(
  index: SearchIndex,
  normalizedQuery: string,
  queryTerms: readonly string[],
): BaseCandidate[] {
  const candidates: BaseCandidate[] = [];
  const canonicalIndex = index.exactCanonical.get(normalizedQuery);
  if (canonicalIndex !== undefined) {
    const item = index.items[canonicalIndex]!;
    candidates.push({
      itemIndex: canonicalIndex,
      baseScore: 1200 + item.popularity * 0.12,
      match: 'exact',
      highlights: highlightRanges(item, queryTerms),
    });
  }
  const aliasIndex = index.exactAlias.get(normalizedQuery);
  if (aliasIndex !== undefined && aliasIndex !== canonicalIndex) {
    const item = index.items[aliasIndex]!;
    candidates.push({
      itemIndex: aliasIndex,
      baseScore: 1120 + item.popularity * 0.12,
      match: 'alias',
      highlights: highlightRanges(item, queryTerms),
    });
  }
  // Plural/singular whole query (e.g. "tomatoes" vs canonical "Tomato").
  if (candidates.length === 0) {
    const stripped = normalizedQuery.endsWith('s') && normalizedQuery.length > 3
      ? normalizedQuery.slice(0, -1)
      : null;
    if (stripped) {
      const singularIndex = index.exactCanonical.get(stripped) ?? index.exactAlias.get(stripped);
      if (singularIndex !== undefined) {
        const item = index.items[singularIndex]!;
        candidates.push({
          itemIndex: singularIndex,
          baseScore: 1100 + item.popularity * 0.12,
          match: 'exact',
          highlights: highlightRanges(item, queryTerms),
        });
      }
    }
  }
  return candidates;
}

function computeBaseCandidates(index: SearchIndex, rawQuery: string): BaseCandidate[] {
  const parsed = parseGroceryQuantity(rawQuery);
  const queryText = parsed.query.slice(0, MAX_QUERY_LENGTH);
  const normalizedQuery = normalizeTerm(queryText);
  if (!normalizedQuery) return [];

  let terms = tokenizeNormalized(normalizedQuery);
  const nonStop = terms.filter((term) => !STOP_WORDS.has(term));
  if (nonStop.length > 0) terms = nonStop;
  // Product-name numbers ("2% milk", "7-up") are not quantity terms; drop numeric words that
  // do not exist in the vocabulary when there is a real word to match.
  if (terms.some((term) => !/^\d+$/.test(term))) {
    const filtered = terms.filter((term) => !/^\d+$/.test(term) || index.postings.has(term));
    if (filtered.length > 0) terms = filtered;
  }
  if (terms.length > 6) terms = terms.slice(0, 6);

  const cacheKey = `${normalizedQuery}|${terms.join(' ')}`;
  const cached = queryCache.get(cacheKey);
  if (cached) return cached.candidates;

  const wholeMatches = candidateForWholeMatch(index, normalizedQuery, terms);
  const candidateScores = new Map<number, BaseCandidate>();
  const addCandidate = (candidate: BaseCandidate) => {
    const existing = candidateScores.get(candidate.itemIndex);
    if (!existing || candidate.baseScore > existing.baseScore) {
      candidateScores.set(candidate.itemIndex, candidate);
    }
  };
  for (const candidate of wholeMatches) addCandidate(candidate);

  // Token matching for every query term.
  const tokenMatchesByTerm: TokenMatch[][] = terms.map((term) => matchTokensForTerm(index, term));
  if (tokenMatchesByTerm.some((matches) => matches.length === 0)) {
    // No match for at least one term: whole matches may still stand, otherwise empty.
    const result = [...candidateScores.values()]
      .sort((a, b) => b.baseScore - a.baseScore || a.itemIndex - b.itemIndex)
      .slice(0, MAX_CANDIDATES);
    storeCache(cacheKey, result);
    return result;
  }

  // Gather item -> per-term best match using postings.
  const itemMatches = new Map<number, Array<TokenMatch | null>>();
  const itemCanonicalMatched = new Map<number, boolean>();
  for (let termIndex = 0; termIndex < terms.length; termIndex += 1) {
    const matches = tokenMatchesByTerm[termIndex]!;
    // Sort best matches first so the first posting hit for an item is its strongest.
    matches.sort((a, b) => b.quality - a.quality || a.token.localeCompare(b.token));
    for (const match of matches) {
      const postings = index.postings.get(match.token);
      if (!postings) continue;
      for (const posting of postings) {
        let vector = itemMatches.get(posting.itemIndex);
        if (!vector) {
          vector = new Array<TokenMatch | null>(terms.length).fill(null);
          itemMatches.set(posting.itemIndex, vector);
        }
        const current = vector[termIndex];
        if (!current || match.quality > current.quality) vector[termIndex] = match;
        if (posting.canonical) itemCanonicalMatched.set(posting.itemIndex, true);
      }
    }
  }

  for (const [itemIndex, vector] of itemMatches) {
    if (vector.some((entry) => entry === null)) continue; // require all query words to match
    const matches = vector as TokenMatch[];
    const averageQuality = matches.reduce((sum, entry) => sum + entry.quality, 0) / matches.length;
    const worstQuality = Math.min(...matches.map((entry) => entry.quality));
    const anyFuzzy = matches.some((entry) => entry.kind === 'fuzzy');
    const anyPartial = matches.some((entry) => entry.kind === 'partial');
    const anyPrefix = matches.some((entry) => entry.kind === 'prefix');
    const allExact = matches.every((entry) => entry.kind === 'exact');

    let baseScore = 430 + averageQuality * 470 + worstQuality * 60;
    let matchKind: MatchKind = 'multi';
    if (allExact) {
      matchKind = 'exact';
      baseScore = Math.max(baseScore, 900);
    } else if (anyFuzzy && !anyPartial) {
      matchKind = 'fuzzy';
    } else if (anyPartial) {
      matchKind = 'partial';
    } else if (anyPrefix) {
      matchKind = terms.length > 1 ? 'multi' : 'prefix';
    } else {
      matchKind = terms.length > 1 ? 'multi' : 'prefix';
    }

    const item = index.items[itemIndex]!;
    const canonicalTokens = index.itemCanonicalTokens[itemIndex] ?? [];
    const matchedTokens = matches.map((entry) => [entry.token]);
    const order = wordOrderBonus(canonicalTokens, terms, matchedTokens);
    baseScore += order.bonus;
    if (!itemCanonicalMatched.get(itemIndex)) baseScore -= 35;
    // Penalise very long catalog names for the same query match; short direct names win.
    baseScore -= Math.min(30, Math.max(0, canonicalTokens.length - terms.length) * 4);
    baseScore += item.popularity * 0.12;

    addCandidate({
      itemIndex,
      baseScore: Math.round(baseScore * 100) / 100,
      match: matchKind,
      highlights: highlightRanges(item, terms),
    });
  }

  const result = [...candidateScores.values()]
    .sort((a, b) => b.baseScore - a.baseScore || a.itemIndex - b.itemIndex)
    .slice(0, MAX_CANDIDATES);
  storeCache(cacheKey, result);
  return result;
}

function storeCache(key: string, candidates: BaseCandidate[]): void {
  if (queryCache.size >= CACHE_LIMIT) {
    const oldest = queryCache.keys().next().value;
    if (typeof oldest === 'string') queryCache.delete(oldest);
  }
  queryCache.set(key, { queryKey: key, candidates });
}

const MAX_PERSONALISATION_BONUS = 28;

/** Searches the bundled catalogue locally. Never performs I/O. */
export function searchGrocery(query: string, options: GrocerySearchOptions = {}): GrocerySuggestion[] {
  if (typeof query !== 'string') return [];
  const index = getGrocerySearchIndex();
  const parsed = parseGroceryQuantity(query.slice(0, MAX_QUERY_LENGTH + 20));
  const baseCandidates = computeBaseCandidates(index, query);
  if (baseCandidates.length === 0) return [];

  const limit = Math.max(1, Math.min(50, options.limit ?? 8));
  const boosts = options.boosts;
  const scored = baseCandidates.map((candidate) => {
    const item = index.items[candidate.itemIndex]!;
    const boost = boosts?.get(item.id);
    const personalisation = typeof boost === 'number'
      ? Math.max(0, Math.min(1, boost)) * MAX_PERSONALISATION_BONUS
      : 0;
    return {
      candidate,
      item,
      score: candidate.baseScore + personalisation,
    };
  });
  scored.sort((a, b) => (
    b.score - a.score
    || b.candidate.baseScore - a.candidate.baseScore
    || b.item.popularity - a.item.popularity
    || a.item.normalized.localeCompare(b.item.normalized)
    || a.item.id.localeCompare(b.item.id)
  ));

  return scored.slice(0, limit).map(({ candidate, item, score }) => ({
    item,
    score: Math.round(score * 100) / 100,
    match: candidate.match,
    highlights: candidate.highlights,
    quantity: parsed.hasQuantity ? parsed.quantity : null,
    unit: parsed.unit,
    quantityDisplay: parsed.hasQuantity ? parsed.display : '',
  }));
}
