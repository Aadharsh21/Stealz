// Search: fetch listings from the configured sources (with caching, rate limits and the
// live-search budget), then normalize, group and summarize them.

import type { ResolvedLocation, SearchResponse, UserLocation } from './types';
import { COUNTRIES } from './countries';
import { config, dataMode, ebayEnabled, googleEnabled } from './config';
import { cacheGet, cacheSet } from './cache';
import { AppError, secondsUntil } from './errors';
import { recordSnapshots, snapshotRows } from './history';
import { hitCounter, takeLiveCredit } from './limits';
import { locationKey, resolveLocation } from './location';
import { buildListings, flagSuspiciousListings, groupListings, storeCounts, summarize } from './normalize';
import { demoSearch } from './providers/demo';
import { applySearchVariant, demoVariant } from './providers/demo-variants';
import { searchEbay } from './providers/ebay';
import { searchGoogleShopping } from './providers/serpapi';
import type { ProviderItem } from './providers/types';
import { wantedColorText } from './colors';
import { markColorMismatches } from './deal';
import { isFlagged } from './scoring';
import { categorize, isOffTopic } from './category';
import { didYouMean, queryFromUrl } from './query';
import { normalize } from './text';
import { couponsFromItems } from './coupon-codes';
import { recordCoupons } from './coupons';
import { cleanStoreName } from './stores';

export interface RawSearch {
  items: ProviderItem[];
  sources: string[];
  notices: string[];
  demo: boolean;
  fetchedAt: string;
  cached: boolean;
}

export function cleanQuery(input: string): string {
  return (queryFromUrl(input) ?? input).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** Item price range for a search, in the shopper's currency. */
export interface PriceRange {
  min: number;
  max: number;
}

export function searchCacheKey(query: string, loc: UserLocation, onSale = false, price?: PriceRange): string {
  const range = price ? `:p${price.min}-${price.max}` : '';
  return `search:v2:${loc.country}:${locationKey(loc)}:${normalize(query)}${onSale ? ':sale' : ''}${range}`;
}

/** Per-visitor rate limit for anything that costs a live API call. */
export async function checkVisitorLimit(ip: string, kind: 'search' | 'product'): Promise<void> {
  const perHour = config().searchesPerIpPerHour;
  const limit = kind === 'search' ? perHour : perHour * 2;
  const result = await hitCounter(`ip:${kind}:${ip}`, limit, 3600);
  if (!result.ok) {
    throw new AppError("You're searching faster than we can check prices. Please wait a few minutes.", 429, 'rate_limited', secondsUntil(result.resetAt));
  }
}

/** Raw items for a search, from cache when possible. Set `cachedOnly` to skip live calls. */
export async function getSearchItems(
  query: string,
  loc: ResolvedLocation,
  ip: string,
  opts: { cachedOnly?: boolean; now?: Date; onSale?: boolean; price?: PriceRange } = {},
): Promise<RawSearch | null> {
  const mode = dataMode();
  if (mode === 'none') throw new AppError('No shopping data source is configured yet.', 500, 'server');
  if (mode === 'demo') {
    const r = applySearchVariant(demoSearch(query, loc, opts.now), await demoVariant(), loc.country);
    const { price } = opts;
    const items = r.items.filter(
      (i) => (!opts.onSale || i.originalPrice != null) && (!price || (i.price >= price.min && i.price <= price.max)),
    );
    return { items, sources: r.sources, notices: r.notices, demo: true, fetchedAt: new Date().toISOString(), cached: false };
  }

  const key = searchCacheKey(query, loc, opts.onSale, opts.price);
  const cached = await cacheGet<RawSearch>(key);
  if (cached) return { ...cached, cached: true };
  if (opts.cachedOnly) return null;

  await checkVisitorLimit(ip, 'search');
  const useGoogle = googleEnabled();
  const useEbay = ebayEnabled() && loc.country === 'US' && !opts.onSale;
  if (!useGoogle && !useEbay) {
    return { items: [], sources: [], notices: [`Live results for ${COUNTRIES[loc.country].inPhrase} aren't set up yet.`], demo: false, fetchedAt: new Date().toISOString(), cached: false };
  }
  if (useGoogle) await takeLiveCredit();

  const [google, ebay] = await Promise.allSettled([
    useGoogle ? searchGoogleShopping(query, loc, { onSale: opts.onSale, price: opts.price }) : Promise.resolve(null),
    useEbay ? searchEbay(query, loc) : Promise.resolve([] as ProviderItem[]),
  ]);

  const items: ProviderItem[] = [];
  const sources: string[] = [];
  const notices: string[] = [];
  if (google.status === 'fulfilled' && google.value) {
    items.push(...google.value.items);
    sources.push(...google.value.sources);
    notices.push(...google.value.notices);
  }
  if (ebay.status === 'fulfilled' && ebay.value.length > 0) {
    items.push(...ebay.value);
    sources.push('eBay');
  } else if (ebay.status === 'rejected') {
    console.error('[search] eBay failed', ebay.reason);
  }
  if (google.status === 'rejected') {
    if (items.length === 0) throw google.reason;
    console.error('[search] Google Shopping failed', google.reason);
    notices.push("Google Shopping results couldn't be loaded, so you're seeing eBay only.");
  }

  const result: RawSearch = { items, sources, notices, demo: false, fetchedAt: new Date().toISOString(), cached: false };
  if (items.length > 0) await cacheSet(key, result, config().cacheTtlHours * 3600);
  return result;
}

export interface SearchInput {
  query: string;
  location: UserLocation;
  tz?: string;
  ip: string;
  now?: Date;
  /** Only items stores have marked down (Google's "On sale" filter). */
  onSale?: boolean;
  /** Only items priced in this range (Google's price filter). */
  price?: PriceRange;
}

export interface SearchOutcome {
  response: SearchResponse;
  /** Work to run after the response is sent (saving price snapshots). */
  background?: () => Promise<void>;
}

export async function runSearch(input: SearchInput): Promise<SearchOutcome> {
  const query = cleanQuery(input.query);
  if (query.length < 2) throw new AppError('Type at least 2 characters to search.', 400, 'bad_request');
  const now = input.now ?? new Date();
  const loc = await resolveLocation(input.location, input.tz);
  const raw = (await getSearchItems(query, loc, input.ip, { now, onSale: input.onSale, price: input.price })) as RawSearch;
  const built = buildListings(raw.items, query, loc, now);
  // Originals only: listings that look fake (copy shops, fake-shop domains, prices no genuine
  // item sells for) are left out entirely, not just labelled.
  const checked = flagSuspiciousListings(built.listings);
  const genuine = checked.filter((l) => !isFlagged(l));
  // Like a store's search, a fashion search only shows fashion: no books, candles or perfume.
  const wanted = categorize(query)?.group;
  const onTopic = genuine.filter((l) => !isOffTopic(l.categoryGroup, wanted));
  const listings = markColorMismatches(onTopic, wantedColorText(query));
  const hiddenUsed = built.hiddenUsed;
  const hiddenFakes = built.hiddenFakes + (checked.length - genuine.length);
  const hiddenOffTopic = genuine.length - onTopic.length;
  const groups = groupListings(listings);
  const response: SearchResponse = {
    query,
    location: loc,
    currency: COUNTRIES[loc.country].currency,
    groups,
    listings,
    summary: summarize(listings),
    stores: storeCounts(listings),
    sources: raw.sources,
    demo: raw.demo,
    cached: raw.cached,
    fetchedAt: raw.fetchedAt,
    notices: raw.notices,
    didYouMean: didYouMean(query, raw.items.map((i) => i.title)),
    hiddenUsed,
    hiddenFakes,
    hiddenOffTopic,
  };
  const background =
    raw.cached || raw.demo
      ? undefined
      : async () => {
          const rows = groups.flatMap((g) => snapshotRows(g.key, g.listings, 'search'));
          await recordSnapshots(rows);
          const shown = new Set(listings.map((l) => normalize(l.store)));
          const codes = couponsFromItems(raw.items).filter((c) => shown.has(normalize(cleanStoreName(c.store))));
          await recordCoupons(loc.country, codes);
        };
  return { response, background };
}
