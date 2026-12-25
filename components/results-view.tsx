'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { SearchResponse } from '@/lib/types';
import { ApiClientError, getJson, locationParams, timeAgo } from '@/lib/client';
import { COUNTRIES } from '@/lib/countries';
import type { ResultFilters, SortKey } from '@/lib/filters';
import {
  DEFAULT_FILTERS, DEPARTMENT_LABELS, SORT_LABELS, activeFilterCount, buildFacets, cheapestListing, filterGroups, filterListings, listingPasses,
} from '@/lib/filters';
import { formatMoney } from '@/lib/money';
import type { ResultsState } from '@/lib/results-state';
import { readResultsState, recallResults, rememberAddress, rememberResults, writeResultsState } from '@/lib/results-state';
import { addRecentSearch } from '@/lib/storage';
import { popularSearches } from '@/lib/suggestions';
import { BestPrice, OtherAnswers } from './best-price';
import { AlertIcon, GridIcon, InfoIcon, ListIcon, SlidersIcon, TagIcon, XIcon } from './icons';
import { useLocation } from './location-provider';
import { MoreStores } from './more-stores';
import { PriceRail } from './price-rail';
import { ListingRow, ProductCard } from './product-card';
import { ResultsFilters } from './results-filters';
import { Sheet } from './sheet';
import { Notice, Segmented, Skeleton, buttonClass, chipClass } from './ui';
import { useFlip } from './use-flip';

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string; code: string }
  | { status: 'ready'; key: string; data: SearchResponse };

const FIRST_SHOWN = 24;

/** Says exactly what the totals cover, which depends on what the stores told us. */
function totalsPhrase(data: SearchResponse): string {
  const { country, regionCode } = data.location;
  const known = data.listings.filter((l) => l.totalIsComplete).length;
  const fee = country === 'US' ? 'shipping' : 'delivery';
  const tax = country === 'US' ? (regionCode ? 'estimated sales tax' : null) : country === 'IN' ? 'GST' : 'VAT';
  const covers = tax ? `Prices include ${tax}` : 'Prices leave out sales tax until you set your ZIP code';
  if (known === data.listings.length) return `${covers}${tax ? ` and ${fee}` : ''}.`;
  if (known === 0) return `${covers}. Stores add ${fee} at checkout.`;
  return `${covers}, plus ${fee} where stores list it.`;
}

function ResultsSkeleton({ place }: { place?: string }) {
  return (
    <div aria-busy="true">
      <p className="mt-2 text-callout text-ink-soft" role="status">
        Checking stores{place ? ` for ${place}` : ''}. This takes a few seconds.
      </p>
      <div className="mt-7 grid grid-cols-1 gap-3 lg:grid-cols-[21rem_minmax(0,1fr)]">
        <Skeleton className="h-64 rounded-card" />
        <Skeleton className="h-64 rounded-card" />
      </div>
      <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[236px_minmax(0,1fr)]">
        <div className="hidden space-y-4 lg:block">
          {Array.from({ length: 9 }, (_, i) => (
            <Skeleton key={i} className="h-6" />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i}>
              <Skeleton className="aspect-square rounded-tile" />
              <Skeleton className="mt-3 h-6 w-1/2" />
              <Skeleton className="mt-2 h-4 w-4/5" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** What's filtered right now, each with an X to undo just that one. */
function ActiveFilters({ filters: f, currency, onChange }: { filters: ResultFilters; currency: SearchResponse['currency']; onChange: (f: ResultFilters) => void }) {
  const money = (n: number) => formatMoney(n, currency, { compact: true });
  const chips: { key: string; label: string; without: Partial<ResultFilters> }[] = [];
  if (f.onSale) chips.push({ key: 'sale', label: 'On sale', without: { onSale: false } });
  if (f.hideMarketplaces) chips.push({ key: 'market', label: 'Stores, not resellers', without: { hideMarketplaces: false } });
  if (f.freeShipping) chips.push({ key: 'free', label: 'Free shipping', without: { freeShipping: false } });
  if (f.exactOnly) chips.push({ key: 'exact', label: 'Exact matches', without: { exactOnly: false } });
  if (f.maxDays != null) chips.push({ key: 'days', label: f.maxDays === 1 ? 'By tomorrow' : `Within ${f.maxDays} days`, without: { maxDays: null } });
  if (f.minPrice != null || f.maxPrice != null) {
    const label =
      f.minPrice != null && f.maxPrice != null ? `${money(f.minPrice)} to ${money(f.maxPrice)}` : f.maxPrice != null ? `Up to ${money(f.maxPrice)}` : `${money(f.minPrice as number)} and up`;
    chips.push({ key: 'price', label, without: { minPrice: null, maxPrice: null } });
  }
  for (const c of f.categories) chips.push({ key: `c-${c}`, label: c, without: { categories: f.categories.filter((x) => x !== c) } });
  for (const d of f.departments) chips.push({ key: `d-${d}`, label: DEPARTMENT_LABELS[d], without: { departments: f.departments.filter((x) => x !== d) } });
  for (const b of f.brands) chips.push({ key: `b-${b}`, label: b, without: { brands: f.brands.filter((x) => x !== b) } });
  for (const s of f.stores) chips.push({ key: `s-${s}`, label: s, without: { stores: f.stores.filter((x) => x !== s) } });
  if (chips.length === 0) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Active filters">
      {chips.map((c) => (
        <button key={c.key} type="button" onClick={() => onChange({ ...f, ...c.without })} aria-label={`Remove filter: ${c.label}`} className={`${buttonClass('tinted', 'sm')} max-w-full pr-3`}>
          <span className="truncate">{c.label}</span>
          <XIcon size={13} strokeWidth={2.6} />
        </button>
      ))}
      {chips.length > 1 && (
        <button type="button" onClick={() => onChange(DEFAULT_FILTERS)} className={buttonClass('ghost', 'sm')}>
          Clear all
        </button>
      )}
    </div>
  );
}

/** True once the element has scrolled up out of view. */
function useScrolledPast<T extends Element>(on: boolean) {
  const ref = useRef<T>(null);
  const [past, setPast] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    // Everything below the screen counts as in view, so a fast flick past it still registers.
    const observer = new IntersectionObserver(([e]) => setPast(!e.isIntersecting), { rootMargin: '0px 0px 100000px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [on]);
  return { ref, past };
}

export function ResultsView() {
  const params = useSearchParams();
  const query = (params.get('q') ?? '').trim();
  const { location, ready, openPicker } = useLocation();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);

  // Filters live in the web address. Local state keeps controls instant; the address follows,
  // and Back or a new link flows the other way.
  const address = params.toString();
  const written = useRef(address);
  const [results, setResults] = useState<ResultsState>(() => readResultsState(new URLSearchParams(address)));
  useEffect(() => {
    rememberAddress(address);
    if (address === written.current) return;
    written.current = address;
    setResults(readResultsState(new URLSearchParams(address)));
  }, [address]);
  const { filters, sort, view } = results;

  const locationKey = location ? `${location.country}|${location.postalCode ?? ''}|${location.city ?? ''}|${location.regionCode ?? ''}` : '';
  const searchKey = `${locationKey}|${query.toLowerCase()}`;
  // Seen this search a moment ago? Show it at once, so Back lands where you left off.
  const recalled = ready && location && query ? recallResults(searchKey) : null;
  const data = state.status === 'ready' && state.key === searchKey ? state.data : recalled;
  const loading = !data && state.status !== 'error';

  useEffect(() => {
    if (!query || !ready || !location) return;
    addRecentSearch(query);
    setShowAll(false);
    if (recallResults(searchKey)) return;
    const controller = new AbortController();
    setState({ status: 'loading' });
    const p = locationParams(location);
    p.set('q', query);
    getJson<SearchResponse>(`/api/search?${p}`, controller.signal)
      .then((d) => {
        rememberResults(searchKey, d);
        setState({ status: 'ready', key: searchKey, data: d });
      })
      .catch((err: Error) => {
        if (err.name === 'AbortError') return;
        const e = err instanceof ApiClientError ? err : new ApiClientError(err.message, 0, 'server');
        setState({ status: 'error', message: e.message, code: e.code });
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey, ready, attempt]);

  useEffect(() => {
    document.title = query ? `${query} prices | Stealz` : 'Search | Stealz';
  }, [query]);

  const groups = useMemo(() => (data ? filterGroups(data.groups, filters, sort) : []), [data, filters, sort]);
  const listings = useMemo(() => (data ? filterListings(data.listings, filters, sort) : []), [data, filters, sort]);
  const facets = useMemo(() => (data ? buildFacets(data.groups, data.currency) : null), [data]);
  const cheapest = useMemo(() => cheapestListing(groups, data?.summary.scope), [groups, data?.summary.scope]);
  // The rail shows every price; its own range is the one filter it doesn't apply to its dots.
  const railIds = useMemo(
    () => new Set((data?.listings ?? []).filter((l) => listingPasses(l, { ...filters, minPrice: null, maxPrice: null })).map((l) => l.id)),
    [data, filters],
  );
  const known = useMemo(
    () => ({
      dates: data?.listings.some((l) => l.delivery.maxDays != null) ?? false,
      free: data?.listings.some((l) => l.shipping.free) ?? false,
      market: data?.listings.some((l) => l.isMarketplace) ?? false,
    }),
    [data],
  );
  const filterCount = activeFilterCount(filters);
  const saleCount = useMemo(() => (data ? data.groups.filter((g) => g.onSale).length : 0), [data]);

  const visibleGroups = showAll ? groups : groups.slice(0, FIRST_SHOWN);
  const visibleListings = showAll ? listings : listings.slice(0, FIRST_SHOWN);
  const shown = view === 'products' ? groups.length : listings.length;
  const order = view === 'products' ? visibleGroups.map((g) => g.key).join() : visibleListings.map((l) => l.id).join();
  const { container, snapshot } = useFlip<HTMLDivElement>(order);
  const { ref: toolbar, past: toolbarPast } = useScrolledPast<HTMLDivElement>(Boolean(data));

  const update = (patch: Partial<ResultsState>) => {
    if (!patch.view) snapshot();
    const next = { ...results, ...patch };
    setResults(next);
    const p = writeResultsState(new URLSearchParams(window.location.search), next);
    written.current = p.toString();
    window.history.replaceState(null, '', `?${p}`);
    rememberAddress(p.toString());
  };
  const setFilters = (f: ResultFilters) => update({ filters: f });

  if (!query) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <h1 className="text-title2">What are you shopping for?</h1>
        <p className="mt-2 text-callout text-ink-soft">Search a brand or item above, or start with one of these.</p>
        <div className="mt-5 flex flex-wrap gap-2">
          {popularSearches(location?.country ?? 'US').map((q) => (
            <Link key={q} href={`/search?q=${encodeURIComponent(q)}`} className={chipClass(false)}>
              {q}
            </Link>
          ))}
        </div>
      </div>
    );
  }

  const hiddenParts = data
    ? [
        data.hiddenUsed > 0 ? `${data.hiddenUsed} used or pre-owned` : '',
        data.hiddenFakes > 0 ? `${data.hiddenFakes} likely fake` : '',
        data.hiddenOffTopic ? `${data.hiddenOffTopic} unrelated` : '',
      ].filter(Boolean)
    : [];
  const hiddenNote = hiddenParts.length
    ? `${hiddenParts.length > 1 ? `${hiddenParts.slice(0, -1).join(', ')} and ${hiddenParts[hiddenParts.length - 1]}` : hiddenParts[0]} listings left out.`
    : '';

  const filterPanel = (showTitle: boolean) =>
    data &&
    facets && (
      <ResultsFilters
        filters={filters}
        onChange={setFilters}
        stores={data.stores}
        facets={facets}
        currency={data.currency}
        hasDates={known.dates}
        hasFreeShipping={known.free}
        hasMarketplaces={known.market}
        showTitle={showTitle}
      />
    );

  return (
    <div className="mx-auto max-w-6xl px-4 pb-10 pt-6 sm:px-6 sm:pt-8">
      <h1 className="break-words text-title2">Prices for &ldquo;{query}&rdquo;</h1>
      {loading && <ResultsSkeleton place={location?.label} />}

      {!data && state.status === 'error' && (
        <div className="mt-6 max-w-2xl">
          <Notice tone={state.code === 'rate_limited' || state.code === 'budget' ? 'warn' : 'error'} icon={<AlertIcon />}>
            <p>{state.message}</p>
            <button type="button" onClick={() => setAttempt((a) => a + 1)} className={`${buttonClass('secondary', 'sm')} mt-3`}>
              Try again
            </button>
          </Notice>
        </div>
      )}

      {data && (
        <>
          {data.didYouMean && (
            <p className="mt-2 text-callout">
              Did you mean{' '}
              <Link href={`/search?q=${encodeURIComponent(data.didYouMean)}`} className="font-semibold text-accent-ink underline decoration-1 underline-offset-[0.2em]">
                {data.didYouMean}
              </Link>
              ?
            </p>
          )}
          <p className="mt-2 max-w-[68ch] text-callout text-ink-soft">
            {data.listings.length} new {data.listings.length === 1 ? 'listing' : 'listings'} from {data.stores.length}{' '}
            {data.stores.length === 1 ? 'store' : 'stores'} for{' '}
            <button type="button" onClick={openPicker} className="font-semibold text-ink underline decoration-line-strong decoration-1 underline-offset-[0.2em] [overflow-wrap:anywhere] hover:decoration-current">
              {data.location.label}
            </button>
            . {data.listings.length > 0 && totalsPhrase(data)}
          </p>
          {(!data.demo || hiddenNote) && (
            <p className="mt-1 text-footnote text-muted">
              {!data.demo && `Checked ${timeAgo(data.fetchedAt)} on ${data.sources.join(' and ') || COUNTRIES[data.location.country].name}. `}
              {hiddenNote}
            </p>
          )}

          {data.demo && (
            <div className="mt-5">
              <Notice icon={<InfoIcon />}>
                You&apos;re looking at sample data. Live prices from real stores appear once the site&apos;s SerpApi key is
                added.
              </Notice>
            </div>
          )}
          {data.notices.map((n) => (
            <div key={n} className="mt-3">
              <Notice tone="warn" icon={<InfoIcon />}>
                {n}
              </Notice>
            </div>
          ))}

          {data.listings.length === 0 ? (
            <div className="mt-10 max-w-xl">
              <h2 className="text-title3">No new listings found</h2>
              <p className="mt-2 text-callout text-ink-soft">
                Try fewer words, check the spelling, or search the brand and model, like &ldquo;Coach Tabby 26&rdquo;.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {popularSearches(data.location.country).map((q) => (
                  <Link key={q} href={`/search?q=${encodeURIComponent(q)}`} className={chipClass(false)}>
                    {q}
                  </Link>
                ))}
              </div>
              <div className="mt-12">
                <MoreStores country={data.location.country} query={data.query} />
              </div>
            </div>
          ) : (
            <>
              <div className="mt-7 grid grid-cols-1 gap-3 lg:grid-cols-[21rem_minmax(0,1fr)]">
                {data.summary.cheapest && <BestPrice listing={data.summary.cheapest} />}
                {data.listings.length > 2 && (
                  <PriceRail
                    listings={data.listings}
                    matchingIds={railIds}
                    bestId={data.summary.cheapest?.id}
                    exactOnly={data.summary.scope === 'exact'}
                    currency={data.currency}
                    min={filters.minPrice}
                    max={filters.maxPrice}
                    onRange={(minPrice, maxPrice) => setFilters({ ...filters, minPrice, maxPrice })}
                  />
                )}
              </div>
              <div className="mt-3">
                <OtherAnswers summary={data.summary} />
              </div>
              {data.summary.scope === 'all' && (
                <p className="mt-2 text-footnote text-muted">Nothing matched your search exactly, so these are similar items.</p>
              )}

              <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[236px_minmax(0,1fr)]">
                <aside className="hidden lg:block" aria-label="Filters">
                  <div className="sticky top-16 -ml-2 -mt-4 max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain py-4 pl-2 pr-3 scrollbar-none">{filterPanel(true)}</div>
                </aside>

                <section aria-label="Results" className="min-w-0">
                  <div ref={toolbar} className="flex flex-wrap items-center gap-x-2 gap-y-3">
                    <div className="shelf -mx-4 flex min-w-0 max-w-[calc(100%+2rem)] flex-1 items-center gap-2 overflow-x-auto px-4 py-1 scrollbar-none sm:mx-0 sm:max-w-full sm:flex-none sm:overflow-visible sm:px-0">
                      <button type="button" onClick={() => setFiltersOpen(true)} className={`${buttonClass('secondary', 'sm')} lg:hidden`}>
                        <SlidersIcon size={16} /> Filters{filterCount > 0 ? ` (${filterCount})` : ''}
                      </button>
                      <label className="flex items-center gap-2">
                        <span className="sr-only">Sort by</span>
                        <select value={sort} onChange={(e) => update({ sort: e.target.value as SortKey })} className="select">
                          {(Object.keys(SORT_LABELS) as SortKey[])
                            .filter((k) => k !== 'fastest' || known.dates || sort === 'fastest')
                            .map((k) => (
                              <option key={k} value={k}>
                                {SORT_LABELS[k]}
                              </option>
                            ))}
                        </select>
                      </label>
                      {saleCount > 0 && (
                        <button type="button" onClick={() => setFilters({ ...filters, onSale: !filters.onSale })} aria-pressed={filters.onSale} className={chipClass(filters.onSale)}>
                          <TagIcon size={15} /> On sale ({saleCount})
                        </button>
                      )}
                    </div>
                    <Segmented
                      label="View"
                      className="w-full sm:ml-auto sm:w-auto"
                      value={view}
                      onChange={(v) => update({ view: v })}
                      options={[
                        { value: 'products', label: <><GridIcon size={15} /> Products</> },
                        { value: 'listings', label: <><ListIcon size={15} /> All listings</> },
                      ]}
                    />
                  </div>
                  <ActiveFilters filters={filters} currency={data.currency} onChange={setFilters} />

                  <div ref={container}>
                    {shown === 0 ? (
                      <div className="mt-10 rounded-card bg-canvas p-6">
                        <p className="text-headline">Nothing matches these filters.</p>
                        <p className="mt-1 text-subhead text-muted">Remove one above, or start over.</p>
                        <button type="button" onClick={() => setFilters(DEFAULT_FILTERS)} className={`${buttonClass('primary', 'sm')} mt-4`}>
                          Clear filters
                        </button>
                      </div>
                    ) : view === 'products' ? (
                      <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 xl:grid-cols-4">
                        {visibleGroups.map((g) => (
                          <ProductCard key={g.key} group={g} isCheapest={cheapest != null && g.listings[0].id === cheapest.id} />
                        ))}
                      </div>
                    ) : (
                      <ul className="divide-hairline hairline-t mt-4">
                        {visibleListings.map((l) => (
                          <ListingRow key={l.id} listing={l} isCheapest={cheapest?.id === l.id} />
                        ))}
                      </ul>
                    )}
                  </div>
                  {!showAll && shown > FIRST_SHOWN && (
                    <div className="mt-10 text-center">
                      <button type="button" onClick={() => setShowAll(true)} className={buttonClass('secondary')}>
                        Show {shown - FIRST_SHOWN} more
                      </button>
                    </div>
                  )}
                  <div className="hairline-t mt-14 pt-8">
                    <MoreStores country={data.location.country} query={data.query} />
                  </div>
                </section>
              </div>

              {/* Phones: filters stay a thumb away once the toolbar has scrolled off. */}
              <div
                className={`pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center pb-[calc(1rem+env(safe-area-inset-bottom))] transition-[transform,opacity] duration-200 ease-out lg:hidden ${
                  toolbarPast && !filtersOpen ? '' : 'translate-y-4 opacity-0'
                }`}
                inert={!toolbarPast || filtersOpen}
              >
                <button type="button" onClick={() => setFiltersOpen(true)} className={`${buttonClass('primary')} pointer-events-auto shadow-float`}>
                  <SlidersIcon size={17} /> Filters{filterCount > 0 ? ` (${filterCount})` : ''}
                </button>
              </div>

              <Sheet open={filtersOpen} onClose={() => setFiltersOpen(false)} labelledBy="filters-sheet-title" className="lg:hidden">
                <div data-sheet-handle className="flex items-center justify-between gap-3 px-5 pb-2 pt-2 sm:pt-5">
                  <h2 id="filters-sheet-title" className="text-title3">
                    Filters
                  </h2>
                  <div className="flex items-center gap-1">
                    {filterCount > 0 && (
                      <button type="button" onClick={() => setFilters(DEFAULT_FILTERS)} className="press rounded-full px-3 py-2 text-subhead font-semibold text-accent-ink hover:bg-fill">
                        Clear all
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setFiltersOpen(false)}
                      className="press grid h-8 w-8 place-items-center rounded-full bg-fill text-ink-soft hover:bg-fill-strong"
                      aria-label="Close filters"
                    >
                      <XIcon size={15} strokeWidth={2.4} />
                    </button>
                  </div>
                </div>
                <div className="px-5 pb-4">
                  {filterPanel(false)}
                </div>
                <div className="material-thick sticky bottom-0 px-5 pb-4 pt-3">
                  <button type="button" onClick={() => setFiltersOpen(false)} className={`${buttonClass('primary', 'lg')} w-full`}>
                    Show {shown} {shown === 1 ? 'result' : 'results'}
                  </button>
                </div>
              </Sheet>
            </>
          )}
        </>
      )}
    </div>
  );
}
