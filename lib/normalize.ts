// Turns raw provider items into offers and search listings, groups listings that are the
// same product, and picks the cheapest / fastest / best-value listing.

import type { Listing, Offer, ProductGroup, ProductRef, ResolvedLocation, SearchSummary } from './types';
import type { ProviderItem } from './providers/types';
import { COUNTRIES } from './countries';
import {
  dayFromTimestamp, estimateFromDays, interpretDetails, makeContext, makeShipping, parseShippingField,
} from './delivery';
import { finalizeOffer } from './offer';
import type { OfferContext } from './offer';
import { encodeRef } from './ref';
import { categorize, departmentOf } from './category';
import { markLuxuryFloors, markPriceOutliers, median } from './deal';
import { cleanLink } from './links';
import { cheapestOf, effectiveTotal, explainPick, fastestOf, headliners, rankOffers } from './scoring';
import { domainOf, isKnownRetailer, isNotAnItem, isResaleStore, looksCounterfeit, looksUsed, unifyStoreNames } from './stores';
import { exactTax } from './tax';
import { CLOSE_MATCH, detectBrand, jaccard, keyTokens, matchScore, productKey, truncate } from './text';

export function offerContext(loc: ResolvedLocation, now: Date = new Date()): OfferContext {
  const base = makeContext(loc.country, loc.timeZone, undefined, now);
  return { ...base, currency: COUNTRIES[loc.country].currency, regionCode: loc.regionCode, postalCode: loc.postalCode };
}

/** True when an item should be hidden because it isn't new. */
export function isUsedItem(item: ProviderItem): boolean {
  return looksUsed(item.title, item.condition) || isResaleStore(item.store);
}

export function itemToOffer(item: ProviderItem, base: OfferContext, timeZone: string): Offer {
  const ctx: OfferContext = { ...base, price: item.price };
  const details = interpretDetails(item.notes, ctx);
  let shipping = parseShippingField(item.shippingField, item.shippingExtracted, ctx) ?? details.shipping;
  if (item.shippingCost != null) shipping = makeShipping(ctx, item.shippingCost);
  let delivery = details.delivery;
  if (item.deliveryWindow) {
    const a = dayFromTimestamp(item.deliveryWindow.min, timeZone);
    const b = dayFromTimestamp(item.deliveryWindow.max, timeZone);
    const lo = a ?? b;
    const hi = b ?? a;
    if (lo != null && hi != null) delivery = estimateFromDays(lo, hi, ctx, 'Seller delivery estimate');
  }
  return finalizeOffer(
    {
      source: item.source,
      store: item.store,
      link: item.link,
      storeLogo: item.storeLogo,
      title: item.title,
      image: item.image,
      price: item.price,
      originalPrice: item.originalPrice,
      discountPct: item.discountPct,
      shipping,
      tax: item.taxAmount != null ? exactTax(item.taxAmount) : null,
      providerTotal: item.providerTotal,
      delivery,
      returns: details.returns,
      rating: item.rating,
      reviews: item.reviews,
      inStock: details.inStock,
      coupon: item.coupon,
      paymentNote: item.paymentNote,
      sellerNote: item.sellerNote,
      nearby: item.nearby,
      brand: detectBrand(item.title),
      tags: [...(item.tags ?? []), ...(item.sponsored ? ['Sponsored'] : [])],
    },
    ctx,
  );
}

export interface BuiltListings {
  listings: Listing[];
  hiddenUsed: number;
  /** Listings dropped for being copies or replicas. */
  hiddenFakes: number;
}

export function buildListings(items: ProviderItem[], query: string, loc: ResolvedLocation, now: Date = new Date()): BuiltListings {
  const base = offerContext(loc, now);
  const listings: Listing[] = [];
  const seen = new Set<string>();
  let hiddenUsed = 0;
  let hiddenFakes = 0;
  const wanted = categorize(query);
  const implied = wanted ? new Set(keyTokens(query).filter((t) => categorize(t)?.type === wanted.type)) : undefined;
  const wantsKids = departmentOf(query) === 'kids';
  for (const item of items) {
    if (!item.title || !(item.price > 0) || isNotAnItem(item.title)) continue;
    if (looksCounterfeit(item.store, item.title, domainOf(item.link))) {
      hiddenFakes += 1;
      continue;
    }
    if (isUsedItem(item)) {
      hiddenUsed += 1;
      continue;
    }
    const offer = itemToOffer(item, base, loc.timeZone);
    const dedupe = `${offer.store.toLowerCase()}|${keyTokens(offer.title).join(' ')}|${offer.price}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    const key = productKey(loc.country, item.title, item.productId);
    const category = categorize(item.title);
    const department = departmentOf(item.title);
    const ref: ProductRef = {
      v: 1,
      p: item.source,
      k: key,
      q: query,
      title: truncate(offer.title, 160),
      img: item.image,
      t: item.pageToken,
      pid: item.productId,
    };
    listings.push({
      ...offer,
      productKey: key,
      brand: detectBrand(item.title),
      match: matchScore(query, item.title, category?.type === wanted?.type ? implied : undefined),
      fitNote: department === 'kids' && !wantsKids ? 'Kids’ size' : undefined,
      sizeNote: singleSize(item.title),
      ref: encodeRef(ref),
      multipleSources: item.multipleSources,
      googleLink: cleanLink(item.googleLink),
      category: category?.type,
      categoryGroup: category?.group,
      department,
    });
  }
  return { listings: unifyStoreNames(listings), hiddenUsed, hiddenFakes };
}

/** "US 10 only" when a title names one shoe size, the way resellers list a single pair. */
export function singleSize(title: string): string | undefined {
  const m =
    title.match(/\b(US|UK|EUR?)\s?(\d{1,2}(?:\.5)?)(?:\s?[MWY])?\s*$/i) ??
    title.match(/^\s*(size)\s(\d{1,2}(?:\.5)?)\s?[mwy]?\b/i) ??
    title.match(/\b(size)\s(\d{1,2}(?:\.5)?)\s*$/i);
  if (!m) return undefined;
  const system = m[1].toLowerCase() === 'size' ? 'Size' : m[1].toUpperCase();
  return `${system} ${m[2]} only`;
}

/** Share of a title's letters that aren't in the Latin alphabet, so shoppers here can't read it. */
function foreignShare(title: string): number {
  const letters = title.match(/\p{L}/gu) ?? [];
  return letters.length === 0 ? 0 : letters.filter((c) => !/\p{Script=Latin}/u.test(c)).length / letters.length;
}

/** How many places a product moves down (or up) from where Google put it. */
function rankNudge(g: ProductGroup, typical: number | null): number {
  const every = (test: (l: Listing) => unknown) => g.listings.every((l) => Boolean(test(l)));
  let n = 0;
  if (g.listings.some((l) => l.isBrandStore)) n -= 20;
  else if (g.listings.some((l) => !l.isMarketplace && isKnownRetailer(l.store, l.storeDomain))) n -= 8;
  if (g.storeCount > 1) n -= 3;
  if (every((l) => l.isMarketplace)) n += 8;
  if (every((l) => l.sizeNote)) n += 8;
  if (every((l) => l.colorNote)) n += 12;
  if (every((l) => l.fitNote)) n += 30;
  if (!g.image) n += 6;
  if (foreignShare(g.title) > 0.2) n += 20;
  if (typical != null && g.bestTotal > typical * 1.8) n += 12;
  return n;
}

/**
 * Best match first: closeness to the search, then Google's own order adjusted for trust, with
 * stores taking turns so one of them can't fill the first screen.
 */
export function rankGroups(groups: ProductGroup[]): ProductGroup[] {
  const out: ProductGroup[] = [];
  const shown = new Map<string, number>();
  const close = groups.filter((g) => g.match >= CLOSE_MATCH).map((g) => g.bestTotal);
  const typical = close.length >= 5 ? median(close) : null;
  for (const level of [0, 1, 2]) {
    const left = groups.map((g, i) => ({ g, score: i + rankNudge(g, typical) })).filter(({ g }) => tier(g.match) === level);
    while (left.length > 0) {
      let pick = 0;
      let best = Infinity;
      left.forEach(({ g, score }, i) => {
        const s = score + 5 * (shown.get(g.listings[0].store) ?? 0);
        if (s < best) {
          best = s;
          pick = i;
        }
      });
      const [{ g }] = left.splice(pick, 1);
      shown.set(g.listings[0].store, (shown.get(g.listings[0].store) ?? 0) + 1);
      out.push(g);
    }
  }
  return out;
}

function tier(match: number): number {
  return match >= 0.99 ? 0 : match >= 0.75 ? 1 : 2;
}

/**
 * Groups listings that are the same product. Google listings share a product id; other
 * listings (eBay, ads) join a group when their titles are nearly identical.
 */
export function groupListings(listings: Listing[]): ProductGroup[] {
  interface Draft {
    key: string;
    order: number;
    tokens: string[];
    brand?: string;
    items: Listing[];
  }
  const drafts: Draft[] = [];
  const byKey = new Map<string, Draft>();
  listings.forEach((listing, index) => {
    let draft = byKey.get(listing.productKey);
    if (!draft && !listing.productKey.includes(':g:')) {
      const toks = keyTokens(listing.title);
      draft = drafts.find(
        (d) => (d.brand ?? '') === (listing.brand ?? '') && jaccard(d.tokens, toks) >= 0.8,
      );
    }
    if (!draft) {
      draft = { key: listing.productKey, order: index, tokens: keyTokens(listing.title), brand: listing.brand, items: [] };
      drafts.push(draft);
      byKey.set(listing.productKey, draft);
    }
    draft.items.push(listing);
  });

  const groups = drafts.map((d): ProductGroup => {
    const items = [...d.items].sort((a, b) => effectiveTotal(a) - effectiveTotal(b));
    const lead = [...d.items].sort((a, b) => b.match - a.match)[0];
    const withToken = d.items.find((l) => l.source === 'google' && l.ref) ?? d.items[0];
    const stores = new Set(items.map((l) => l.store.toLowerCase()));
    return {
      key: d.key,
      title: lead.title,
      brand: lead.brand,
      image: d.items.find((l) => l.image)?.image,
      listings: items,
      bestTotal: items[0].total,
      maxTotal: items[items.length - 1].total,
      storeCount: stores.size,
      fastest: fastestOf(items),
      match: lead.match,
      ref: withToken.ref,
      multipleSources: d.items.some((l) => l.multipleSources),
      onSale: d.items.some((l) => (l.originalPrice != null || l.discountPct != null) && !l.discountNote),
    };
  });
  return rankGroups(groups);
}

/**
 * Flags close matches priced far below the others. Skipped for broad searches (like "black
 * tote") where close matches are many different products at very different prices.
 */
export function flagSuspiciousListings(input: Listing[]): Listing[] {
  const listings = markLuxuryFloors(input);
  const close = listings.filter((l) => l.match >= CLOSE_MATCH);
  if (close.length < 5) return listings;
  const prices = close.map((l) => l.price).sort((a, b) => a - b);
  const q1 = prices[Math.floor(prices.length * 0.25)];
  const q3 = prices[Math.floor(prices.length * 0.75)];
  if (q1 <= 0 || q3 / q1 > 2.5) return listings;
  const flagged = new Map(markPriceOutliers(close).filter((l) => l.priceWarning).map((l) => [l.id, l]));
  return flagged.size ? listings.map((l) => flagged.get(l.id) ?? l) : listings;
}

/** Cheapest, fastest and best-value listing, preferring listings that closely match the search. */
export function summarize(listings: Listing[]): SearchSummary {
  const exact = listings.filter((l) => l.match >= CLOSE_MATCH);
  const scope: 'exact' | 'all' = exact.length >= 2 ? 'exact' : 'all';
  const pool = scope === 'exact' ? exact : listings;
  if (pool.length === 0) return { scope };
  const lead = headliners(pool);
  const cheapest = cheapestOf(lead);
  const fastest = fastestOf(lead);
  const bestValue = rankOffers(lead)[0]?.offer;
  const fromResale = cheapestOf(pool.filter((l) => l.isResale && !l.fitNote && !l.colorNote));
  const resale = fromResale && cheapest && !cheapest.isResale && effectiveTotal(fromResale) < effectiveTotal(cheapest) ? fromResale : undefined;
  return {
    cheapest,
    fastest,
    bestValue,
    bestValueReason: bestValue ? explainPick(bestValue, cheapest, fastest) : undefined,
    resale,
    scope,
  };
}

export function storeCounts(listings: Listing[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const l of listings) counts.set(l.store, (counts.get(l.store) ?? 0) + 1);
  return [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
