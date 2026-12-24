'use client';

import { useId, useState } from 'react';
import type { CurrencyCode } from '@/lib/types';
import type { Department } from '@/lib/category';
import type { Facets, FacetValue, ResultFilters } from '@/lib/filters';
import { DEFAULT_FILTERS, DEPARTMENT_LABELS, activeFilterCount } from '@/lib/filters';
import { currencySymbol } from '@/lib/money';

/** A settings-style row with an iOS switch. The whole row is the tap target. */
function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-callout">
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="switch-track" aria-hidden="true" />
    </label>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-footnote font-semibold text-muted">{title}</legend>
      {children}
    </fieldset>
  );
}

const SHOWN = 5;

/** Tick boxes with counts. Long lists start short, with anything ticked always in view. */
function CheckList<T extends string>({
  title,
  noun,
  options,
  selected,
  onChange,
  label = (v) => v,
}: {
  title: string;
  noun: string;
  options: FacetValue<T>[];
  selected: T[];
  onChange: (v: T[]) => void;
  label?: (v: T) => string;
}) {
  const [all, setAll] = useState(false);
  if (options.length < 2 && selected.length === 0) return null;
  const long = options.length > SHOWN + 1;
  const visible = all || !long ? options : options.filter((o, i) => i < SHOWN || selected.includes(o.value));
  return (
    <Group title={title}>
      {visible.map((o) => {
        const checked = selected.includes(o.value);
        return (
          <label key={o.value} className="flex min-h-10 cursor-pointer items-center gap-3 text-callout">
            <input
              type="checkbox"
              checked={checked}
              onChange={() => onChange(checked ? selected.filter((x) => x !== o.value) : [...selected, o.value])}
              className="checkbox"
            />
            <span className="min-w-0 flex-1 truncate" title={label(o.value)}>
              {label(o.value)}
            </span>
            <span className="tnum text-footnote text-muted">{o.count}</span>
          </label>
        );
      })}
      {long && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          aria-expanded={all}
          className="press mt-1 rounded-full py-1.5 text-subhead font-semibold text-accent-ink hover:underline"
        >
          {all ? 'Show fewer' : `Show all ${options.length} ${noun}`}
        </button>
      )}
    </Group>
  );
}

/** Keeps what's typed as typed ("12." on the way to "12.50") and reports the amount it reads as. */
function PriceField({ symbol, label, placeholder, value, onChange }: { symbol: string; label: string; placeholder: string; value: number | null; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if ((Number(text) || null) !== value) setText(value == null ? '' : String(value));
  }
  return (
    <label className="field flex-1">
      <span className="text-muted">{symbol}</span>
      <input
        inputMode="decimal"
        placeholder={placeholder}
        aria-label={label}
        value={text}
        onChange={(e) => {
          const next = e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
          setText(next);
          onChange(Number(next) || null);
        }}
      />
    </label>
  );
}

const DAY_OPTIONS: { label: string; value: number | null }[] = [
  { label: 'Any time', value: null },
  { label: 'By tomorrow', value: 1 },
  { label: 'Within 3 days', value: 3 },
  { label: 'Within a week', value: 7 },
];

export function ResultsFilters({
  filters,
  onChange,
  stores,
  facets,
  currency,
  hasDates,
  hasFreeShipping,
  hasMarketplaces,
  showTitle = true,
}: {
  filters: ResultFilters;
  onChange: (f: ResultFilters) => void;
  stores: { name: string; count: number }[];
  facets: Facets;
  currency: CurrencyCode;
  /** Only offer filters these results can answer. */
  hasDates: boolean;
  hasFreeShipping: boolean;
  hasMarketplaces: boolean;
  showTitle?: boolean;
}) {
  const set = (patch: Partial<ResultFilters>) => onChange({ ...filters, ...patch });
  const count = activeFilterCount(filters);
  const symbol = currencySymbol(currency);
  // The sidebar and the phone sheet both render filters; each needs its own radio group.
  const group = useId();
  return (
    <div className="space-y-7">
      {showTitle && (
        <div className="flex min-h-9 items-center justify-between">
          <h2 className="text-headline">Filters</h2>
          {count > 0 && (
            <button type="button" onClick={() => onChange(DEFAULT_FILTERS)} className="press rounded-full px-2 py-1 text-subhead font-semibold text-accent-ink hover:bg-fill">
              Clear all
            </button>
          )}
        </div>
      )}

      <Group title="Show only">
        <Toggle label="On sale" checked={filters.onSale} onChange={(v) => set({ onSale: v })} />
        {(hasMarketplaces || filters.hideMarketplaces) && (
          <Toggle label="Stores, not resellers" checked={filters.hideMarketplaces} onChange={(v) => set({ hideMarketplaces: v })} />
        )}
        {(hasFreeShipping || filters.freeShipping) && <Toggle label="Free shipping" checked={filters.freeShipping} onChange={(v) => set({ freeShipping: v })} />}
        <Toggle label="Exact matches" checked={filters.exactOnly} onChange={(v) => set({ exactOnly: v })} />
      </Group>

      <CheckList title="Category" noun="categories" options={facets.categories} selected={filters.categories} onChange={(categories) => set({ categories })} />
      <CheckList<Department>
        title="Department"
        noun="departments"
        options={facets.departments}
        selected={filters.departments}
        onChange={(departments) => set({ departments })}
        label={(d) => DEPARTMENT_LABELS[d]}
      />

      <Group title="Price">
        <div className="mt-1 flex items-center gap-2">
          <PriceField symbol={symbol} label="Lowest price" placeholder="Min" value={filters.minPrice} onChange={(minPrice) => set({ minPrice })} />
          <span className="text-footnote text-muted">to</span>
          <PriceField symbol={symbol} label="Highest price" placeholder="Max" value={filters.maxPrice} onChange={(maxPrice) => set({ maxPrice })} />
        </div>
      </Group>

      {(hasDates || filters.maxDays != null) && (
        <Group title="Delivery">
          {DAY_OPTIONS.map((o) => (
            <label key={o.label} className="flex min-h-10 cursor-pointer items-center gap-3 text-callout">
              <input type="radio" name={`${group}-maxDays`} checked={filters.maxDays === o.value} onChange={() => set({ maxDays: o.value })} className="radio" />
              {o.label}
            </label>
          ))}
        </Group>
      )}

      <CheckList title="Brand" noun="brands" options={facets.brands} selected={filters.brands} onChange={(brands) => set({ brands })} />
      <CheckList
        title="Store"
        noun="stores"
        options={stores.map((s) => ({ value: s.name, count: s.count }))}
        selected={filters.stores}
        onChange={(next) => set({ stores: next })}
      />
    </div>
  );
}
