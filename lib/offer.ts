// Builds a normalized Offer from what a provider knows, filling in tax, totals and badges.

import type {
  CountryCode, CurrencyCode, DataSource, DeliveryEstimate, Offer, ReturnsInfo, ShippingInfo, TaxInfo,
} from './types';
import { COUNTRIES } from './countries';
import { makeShipping, unknownDelivery } from './delivery';
import type { ParseContext } from './delivery';
import { round2 } from './money';
import { cleanStoreName, domainOf, faviconFor, isBrandStore, isLowTrustStore, isMarketplace, isResaleMarket, isSuspiciousStore } from './stores';
import { taxFor } from './tax';
import { cleanTitle, hash32 } from './text';
import { cleanLink, searchLink } from './links';

export interface RawOffer {
  source: DataSource;
  store: string;
  link?: string;
  storeLogo?: string;
  title: string;
  image?: string;
  price: number;
  originalPrice?: number;
  /** Percent off as the store states it, used when there's no "was" price. */
  discountPct?: number;
  shipping?: ShippingInfo | null;
  /** Exact tax from the provider, when it has one. */
  tax?: TaxInfo | null;
  /** Provider's own total (price + shipping + tax), used to fill gaps. */
  providerTotal?: number;
  delivery?: DeliveryEstimate | null;
  returns?: ReturnsInfo;
  rating?: number;
  reviews?: number;
  inStock?: boolean;
  coupon?: string;
  paymentNote?: string;
  sellerNote?: string;
  nearby?: string;
  brand?: string;
  tags?: string[];
}

export interface OfferContext extends ParseContext {
  country: CountryCode;
  currency: CurrencyCode;
  regionCode?: string;
  postalCode?: string;
}

export function discountPercent(price: number, original?: number): number | null {
  if (!original || original <= price || price <= 0) return null;
  const pct = Math.round(((original - price) / original) * 100);
  return pct >= 3 && pct <= 95 ? pct : null;
}

export function finalizeOffer(raw: RawOffer, ctx: OfferContext): Offer {
  const title = cleanTitle(raw.title);
  const link = cleanLink(raw.link);
  const domain = domainOf(link);
  let shipping = raw.shipping ?? makeShipping(ctx, null);
  const tax = raw.tax ?? taxFor(ctx.country, raw.price, title, ctx.regionCode, ctx.postalCode);
  const addedTax = tax.mode === 'estimated' || tax.mode === 'exact' ? tax.amount ?? 0 : 0;

  // Provider totals only include tax the provider itself knows about. When we estimate the
  // tax, their total is price + shipping and our estimate goes on top.
  const taxInProviderTotal = tax.mode === 'exact' ? addedTax : 0;

  // If the provider gave a total but no shipping cost, the difference is the shipping.
  if (shipping.cost == null && raw.providerTotal != null) {
    const inferred = round2(raw.providerTotal - raw.price - taxInProviderTotal);
    if (inferred >= 0 && inferred < raw.price) shipping = makeShipping(ctx, inferred);
  }
  const computed = round2(raw.price + (shipping.cost ?? 0) + addedTax);
  const useProviderTotal =
    raw.providerTotal != null &&
    tax.mode !== 'estimated' &&
    raw.providerTotal >= raw.price &&
    Math.abs(raw.providerTotal - computed) <= Math.max(1, computed * 0.15);
  const total = useProviderTotal ? round2(raw.providerTotal as number) : computed;

  const tags = new Set(raw.tags ?? []);
  const pct = discountPercent(raw.price, raw.originalPrice);
  const stated = pct == null && raw.discountPct != null && raw.discountPct >= 3 && raw.discountPct <= 95 ? Math.round(raw.discountPct) : null;
  if (pct != null) tags.add(`${pct}% off`);
  else if (stated != null) tags.add(`${stated}% off`);
  if (raw.coupon) tags.add('Coupon');
  const resale = isResaleMarket(raw.store, domain);
  const marketplace = raw.source === 'ebay' || resale || isMarketplace(raw.store, domain);
  // Our estimated tax applies to the old price too, so "was" and "now" compare like for like.
  const taxShare = tax.mode === 'estimated' && raw.price > 0 ? addedTax / raw.price : 0;
  if (isLowTrustStore(raw.store, domain) || isSuspiciousStore(raw.store, domain, ctx.country)) tags.add('Unverified seller');

  return {
    id: hash32(`${raw.source}|${raw.store}|${title}|${raw.price}|${link ?? ''}`),
    source: raw.source,
    store: cleanStoreName(raw.store),
    storeDomain: domain,
    storeLogo: raw.storeLogo ?? faviconFor(domain),
    link: link ?? searchLink(title, cleanStoreName(raw.store)),
    linkIsSearch: !link,
    title,
    image: raw.image,
    price: round2(raw.price),
    originalPrice: pct != null ? round2(raw.originalPrice as number) : undefined,
    wasTotal: pct != null ? round2(total + ((raw.originalPrice as number) - raw.price) * (1 + taxShare)) : undefined,
    discountPct: pct ?? stated ?? undefined,
    currency: ctx.currency ?? COUNTRIES[ctx.country].currency,
    shipping,
    tax,
    total,
    totalIsComplete: shipping.cost != null,
    delivery: raw.delivery ?? unknownDelivery(),
    returns: raw.returns,
    rating: raw.rating && raw.rating > 0 && raw.rating <= 5 ? raw.rating : undefined,
    reviews: raw.reviews && raw.reviews > 0 ? raw.reviews : undefined,
    isBrandStore: isBrandStore(raw.store, raw.brand, domain),
    isMarketplace: marketplace,
    isResale: resale || undefined,
    inStock: raw.inStock,
    coupon: raw.coupon,
    paymentNote: raw.paymentNote,
    sellerNote: raw.sellerNote,
    nearby: raw.nearby,
    tags: [...tags],
  };
}
