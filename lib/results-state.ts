// Filters, sorting and view for a results page, kept in the web address so Back, refresh and
// shared links all return to the same results. Also a small in-memory cache of recent searches.

import type { Department } from './category';
import type { ResultFilters, SortKey } from './filters';
import { DEFAULT_FILTERS, SORT_LABELS } from './filters';
import type { SearchResponse } from './types';

export type ResultsLayout = 'products' | 'listings';

export interface ResultsState {
  filters: ResultFilters;
  sort: SortKey;
  view: ResultsLayout;
}

export const DEFAULT_RESULTS: ResultsState = { filters: DEFAULT_FILTERS, sort: 'relevance', view: 'products' };

const DEPARTMENTS: Department[] = ['women', 'men', 'kids', 'unisex'];
const KEYS = ['sort', 'view', 'sale', 'free', 'exact', 'stores', 'days', 'min', 'max', 'store', 'cat', 'dept', 'brand'] as const;

const amount = (v: string | null): number | null => {
  const n = v ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function readResultsState(params: URLSearchParams): ResultsState {
  const sort = params.get('sort') as SortKey | null;
  return {
    sort: sort && sort in SORT_LABELS ? sort : 'relevance',
    view: params.get('view') === 'listings' ? 'listings' : 'products',
    filters: {
      onSale: params.get('sale') === '1',
      freeShipping: params.get('free') === '1',
      exactOnly: params.get('exact') === '1',
      hideMarketplaces: params.get('stores') === 'only',
      maxDays: amount(params.get('days')),
      minPrice: amount(params.get('min')),
      maxPrice: amount(params.get('max')),
      stores: params.getAll('store'),
      categories: params.getAll('cat'),
      departments: params.getAll('dept').filter((d): d is Department => DEPARTMENTS.includes(d as Department)),
      brands: params.getAll('brand'),
    },
  };
}

/** The current address with this state written in; defaults are left out to keep links short. */
export function writeResultsState(current: URLSearchParams, { filters: f, sort, view }: ResultsState): URLSearchParams {
  const p = new URLSearchParams(current);
  for (const k of KEYS) p.delete(k);
  if (sort !== 'relevance') p.set('sort', sort);
  if (view !== 'products') p.set('view', view);
  if (f.onSale) p.set('sale', '1');
  if (f.freeShipping) p.set('free', '1');
  if (f.exactOnly) p.set('exact', '1');
  if (f.hideMarketplaces) p.set('stores', 'only');
  if (f.maxDays != null) p.set('days', String(f.maxDays));
  if (f.minPrice != null) p.set('min', String(f.minPrice));
  if (f.maxPrice != null) p.set('max', String(f.maxPrice));
  for (const s of f.stores) p.append('store', s);
  for (const c of f.categories) p.append('cat', c);
  for (const d of f.departments) p.append('dept', d);
  for (const b of f.brands) p.append('brand', b);
  return p;
}

// The last results address, so a product page can link back to it with its filters intact.
let lastResults = '';

export function rememberAddress(search: string): void {
  lastResults = search;
}

/** Where "Results for ..." goes: the results you came from, or a plain search. */
export function resultsHref(query: string): string {
  const same = new URLSearchParams(lastResults).get('q')?.trim().toLowerCase() === query.trim().toLowerCase();
  return same ? `/search?${lastResults}` : `/search?q=${encodeURIComponent(query)}`;
}

// Going back to results should be instant, so the last few searches stay in memory.
const FRESH_MS = 10 * 60_000;
const KEEP = 12;
const recent = new Map<string, { data: SearchResponse; at: number }>();

export function rememberResults(key: string, data: SearchResponse, now = Date.now()): void {
  recent.delete(key);
  recent.set(key, { data, at: now });
  while (recent.size > KEEP) recent.delete(recent.keys().next().value as string);
}

export function recallResults(key: string, now = Date.now()): SearchResponse | null {
  const hit = recent.get(key);
  return hit && now - hit.at < FRESH_MS ? hit.data : null;
}
