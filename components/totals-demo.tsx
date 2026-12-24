'use client';

import { useEffect, useRef, useState } from 'react';
import { formatMoney } from '@/lib/money';
import { Segmented, Sticker } from './ui';

// A worked example, not real stores: the cheapest price tag ends up the most expensive once
// shipping and 8.1% sales tax (Tempe, Arizona) are added.
const TAX = 0.081;
const STORES = [
  { name: 'Store A', price: 46, shipping: 12.95 },
  { name: 'Store B', price: 49, shipping: 7.95 },
  { name: 'Store C', price: 52, shipping: 0 },
  { name: 'Store D', price: 55, shipping: 0 },
].map((s) => ({ ...s, tax: Math.round(s.price * TAX * 100) / 100, total: Math.round((s.price * (1 + TAX) + s.shipping) * 100) / 100 }));

const WIDEST = Math.max(...STORES.map((s) => s.total));
const pct = (n: number) => `${(n / WIDEST) * 100}%`;
type Mode = 'tag' | 'door';

/** Flip between the price tag and the price at your door, and watch the winner change. */
export function TotalsDemo() {
  const [mode, setMode] = useState<Mode>('tag');
  const root = useRef<HTMLDivElement>(null);
  const touched = useRef(false);

  // Plays once when it first scrolls into view, unless the visitor got there first.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout>;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        timer = setTimeout(() => !touched.current && setMode('door'), 1100);
      },
      { threshold: 0.7 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, []);

  const value = (s: (typeof STORES)[number]) => (mode === 'door' ? s.total : s.price);
  const ranked = [...STORES].sort((a, b) => value(a) - value(b)).map((s) => s.name);

  return (
    <div ref={root} className="rounded-panel bg-canvas p-5 sm:p-8">
      <Segmented
        label="Which price to rank by"
        value={mode}
        onChange={(m) => {
          touched.current = true;
          setMode(m);
        }}
        options={[
          { value: 'tag', label: 'Price tag' },
          { value: 'door', label: 'At your door' },
        ]}
      />
      <ol className="totals-demo relative mt-7" data-mode={mode} aria-live="polite">
        {STORES.map((s) => {
          const rank = ranked.indexOf(s.name);
          const best = rank === 0;
          return (
            <li key={s.name} className="totals-row" style={{ '--rank': rank } as React.CSSProperties}>
              <div className="flex h-7 items-center gap-2">
                <span className="text-subhead font-semibold">{s.name}</span>
                {best && <Sticker animate>Lowest</Sticker>}
                <span className="price ml-auto text-title3 leading-none">{formatMoney(value(s), 'USD')}</span>
              </div>
              <div className="relative mt-2 h-3" aria-hidden="true">
                <span className={`totals-bar ${best ? 'bg-sticker' : 'bg-ink'}`} style={{ width: pct(s.price) }} />
                <span className="totals-bar totals-extra bg-muted" style={{ left: pct(s.price), width: pct(s.shipping) }} />
                <span className="totals-bar totals-extra totals-late bg-line-strong" style={{ left: pct(s.price + s.shipping), width: pct(s.tax) }} />
              </div>
            </li>
          );
        })}
      </ol>
      <div className="mt-6 flex flex-wrap gap-x-4 gap-y-1 text-footnote text-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-ink" /> Price
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-muted" /> Shipping
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-line-strong" /> Sales tax
        </span>
        <span className="sm:ml-auto">Example, with Arizona sales tax</span>
      </div>
    </div>
  );
}
