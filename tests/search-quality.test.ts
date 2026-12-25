// Bugs found by checking live results for real searches: New Balance 550 and Coach Tabby 26 in
// the US, Adidas Samba OG in Dubai and a misspelled Nike Dunk Low.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_FILTERS, filterGroups } from '../lib/filters';
import { buildListings, groupListings, singleSize, storeCounts, summarize } from '../lib/normalize';
import type { ProviderItem } from '../lib/providers/types';
import { didYouMean, queryFromUrl } from '../lib/query';
import { cleanStoreName, isResaleMarket } from '../lib/stores';
import { suggest } from '../lib/suggestions';
import { niceAmount, railScale, stackDots } from '../lib/price-rail';
import type { ResultsState } from '../lib/results-state';
import { DEFAULT_RESULTS, readResultsState, writeResultsState } from '../lib/results-state';
import { matchScore } from '../lib/text';
import type { ResolvedLocation } from '../lib/types';

const tempe: ResolvedLocation = {
  country: 'US', postalCode: '85281', city: 'Tempe', region: 'Arizona', regionCode: 'AZ', source: 'manual', label: 'Tempe, AZ 85281', timeZone: 'America/Phoenix',
};
let id = 100000;
const item = (title: string, store: string, price: number, extra: Partial<ProviderItem> = {}): ProviderItem => ({
  source: 'google', title, store, price, notes: [], image: 'https://example.com/a.jpg', productId: String(++id), ...extra,
});
const search = (query: string, items: ProviderItem[]) => {
  const { listings } = buildListings(items, query, tempe);
  return { listings, groups: groupListings(listings), summary: summarize(listings) };
};

test('a store beats a cheaper resale site for the lowest price, and the resale price is kept separately', () => {
  const { summary } = search('new balance 550', [
    item("New Balance Men's 550", 'StockX', 40),
    item("New Balance Men's 550", 'Foot Locker', 110),
    item('New Balance 550 White', 'Finish Line', 120),
  ]);
  assert.equal(summary.cheapest?.store, 'Foot Locker');
  assert.equal(summary.resale?.store, 'StockX');
  assert.ok(isResaleMarket('stockx.com') && isResaleMarket('GOAT') && !isResaleMarket('Goatskin Leather Co'));
});

test('when only resale sites have it, one of them still wins', () => {
  const { summary } = search('new balance 550', [item('New Balance 550', 'StockX', 40), item('New Balance 550', 'GOAT', 60)]);
  assert.equal(summary.cheapest?.store, 'StockX');
  assert.equal(summary.resale, undefined);
});

test("kids' sizes and single-size listings can't be the lowest price for an adult search", () => {
  const items = [
    item("Nike Dunk Low TD/PS 'Panda'", 'Foot Locker', 60),
    item('Nike Dunk Low Panda US 8', 'Sneaker Shop', 80),
    item('Nike Dunk Low Panda', 'Nike', 115),
  ];
  const { summary, groups } = search('nike dunk low panda', items);
  assert.equal(summary.cheapest?.store, 'Nike');
  assert.equal(groups.at(-1)?.listings[0].fitNote, 'Kids’ size');
  assert.equal(search('kids nike dunk low panda', items).listings[0].fitNote, undefined);
  assert.equal(singleSize("New Balance 550 'Blanco' BB550NQB US 10"), 'US 10 only');
  assert.equal(singleSize('Coach Tabby Shoulder Bag 26'), undefined);
});

test('one store written three ways counts once', () => {
  const { listings } = search('coach tabby 26', [
    item('Coach Tabby Shoulder Bag 26', "Dillard's", 475),
    item('Coach Tabby 26 in Maple', "dillard's", 480),
    item('Coach Tabby 26 in Black', 'dillards.com', 490),
  ]);
  assert.deepEqual(storeCounts(listings), [{ name: "Dillard's", count: 3 }]);
  assert.equal(cleanStoreName('StockX - StockX Listing'), 'StockX');
  assert.equal(cleanStoreName('eBay - happypigeon'), 'eBay');
  assert.equal(cleanStoreName('Amazon.com - Seller'), 'Amazon.com (seller)');
});

test('the "was" price carries the same tax as the total, so it is never below it', () => {
  const { listings } = search('new balance 550', [item('New Balance 550', 'Novelship', 237, { originalPrice: 244 }), item('New Balance 550', 'Zappos', 80, { originalPrice: 100 })]);
  assert.ok((listings[0].wasTotal as number) > listings[0].total, 'was $244 next to a $253 total');
  const l = listings[1];
  assert.ok(l.tax.amount && l.total > l.price);
  assert.ok((l.wasTotal as number) > l.total);
  assert.equal(Math.round((1 - l.total / (l.wasTotal as number)) * 100), 20);
});

test('typos, shorthand and shoe types match; a different model number does not', () => {
  assert.equal(matchScore('new balence 550', 'New Balance 550'), 1);
  assert.equal(matchScore('nike dunk lo', 'Nike Dunk Low'), 1);
  assert.ok(matchScore('new balance 550', 'New Balance 9060') <= 0.6);
  assert.ok(matchScore('coach tabby shoulder bag 26', 'Coach Tabby Shoulder Bag 20') <= 0.6);
  const { listings } = search('black sneakers', [item("Nike Air Force 1 '07 Black", 'Nike', 115)]);
  assert.equal(listings[0].match, 1);
});

test('one store cannot fill the top of the results', () => {
  const { groups } = search('new balance 550', [
    ...Array.from({ length: 6 }, (_, i) => item(`New Balance 550 Color ${'abcdef'[i]}`, 'StockX', 70 + i)),
    item('New Balance 550 Sea Salt', 'Zappos', 110),
    item('New Balance 550 Green', 'Nordstrom', 110),
  ]);
  const top = groups.slice(0, 3).map((g) => g.listings[0].store);
  assert.ok(top.includes('Zappos') && top.includes('Nordstrom'), top.join());
});

test('"biggest discount" counts stores that state a percent without a "was" price', () => {
  const { groups } = search('coach tabby', [item('Coach Tabby A', 'Macys', 400, { originalPrice: 500 }), item('Coach Tabby B', 'Coach', 300, { discountPct: 50 })]);
  assert.equal(filterGroups(groups, DEFAULT_FILTERS, 'discount')[0].listings[0].store, 'Coach');
});

test('a pasted product link becomes a search', () => {
  assert.equal(queryFromUrl('https://www.nike.com/t/air-force-1-07-mens-shoes-jBrhbr/CW2288-111'), 'Nike air force 1 07 mens shoes jBrhbr');
  assert.equal(queryFromUrl('https://www.macys.com/shop/product/coach-tabby-shoulder-bag-26?ID=123'), 'coach tabby shoulder bag 26');
  assert.equal(queryFromUrl('https://www.amazon.com/New-Balance-Mens-550-Sneaker/dp/B09NLM4QZ1'), 'New Balance Mens 550 Sneaker');
  assert.equal(queryFromUrl('coach tabby 26'), null);
  assert.equal(queryFromUrl('https://example.com/p/12345'), null);
});

test('spelling fixes are offered only when the results back them up', () => {
  assert.equal(didYouMean('new balence 550', ['New Balance 550', 'New Balance 550 White']), 'new balance 550');
  assert.equal(didYouMean('linen midi dress', ['Linen Midi Dress', 'Linen Dress']), undefined);
  assert.equal(didYouMean('new balance 550', ['New Balance 550']), undefined);
});

test('suggestions forgive a typo and offer brands', () => {
  assert.equal(suggest('new balence', 'US')[0].text.startsWith('New Balance'), true);
  assert.ok(suggest('nik', 'US').some((s) => s.kind === 'brand' && s.text === 'Nike'));
  assert.ok(suggest('coach tab', 'US')[0].text.startsWith('Coach Tabby'));
  assert.deepEqual(suggest('zzzzqq', 'US'), []);
});

test('filters survive a trip through the web address', () => {
  const state: ResultsState = {
    sort: 'total', view: 'listings',
    filters: { ...DEFAULT_FILTERS, onSale: true, maxPrice: 250, stores: ["Macy's", 'H&M'], departments: ['women'], brands: ['Coach'] },
  };
  const p = writeResultsState(new URLSearchParams('q=coach+tabby&sort=old'), state);
  assert.equal(p.get('q'), 'coach tabby');
  assert.deepEqual(readResultsState(new URLSearchParams(p.toString())), state);
  assert.equal(writeResultsState(p, DEFAULT_RESULTS).toString(), 'q=coach+tabby');
  assert.deepEqual(readResultsState(new URLSearchParams('sort=junk&days=-4&dept=aliens')), DEFAULT_RESULTS);
});

test('price rail: dots never overlap until rows run out, and amounts round to friendly numbers', () => {
  const scale = railScale([40, 100, 5000]);
  assert.equal(scale.at(40), 0);
  assert.equal(scale.at(5000), 1);
  assert.ok(Math.abs(scale.amount(scale.at(100)) - 100) < 0.01);
  assert.equal(railScale([50, 50]).at(50), 0.5);
  const dots = stackDots(Array.from({ length: 7 }, (_, i) => ({ id: String(i), at: 0.5 })), 300, 104, 5);
  for (const a of dots) for (const b of dots) if (a.id !== b.id) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 10);
  assert.ok(dots.every((d) => d.y >= 5 && d.y <= 99));
  assert.equal(niceAmount(437.2, 'down'), 435);
  assert.equal(niceAmount(437.2, 'up'), 440);
});
