'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { CurrencyCode, Listing } from '@/lib/types';
import { formatMoney } from '@/lib/money';
import { fitDots, niceAmount, railScale } from '@/lib/price-rail';
import { productHref } from '@/lib/ref';
import { CLOSE_MATCH } from '@/lib/text';
import { ProductImage } from './product-card';

type Side = 'min' | 'max';

/**
 * Every price for this search on one line. Slide across the dots to see whose price each one is;
 * drag either end to leave out what's too cheap or too expensive.
 */
export function PriceRail({
  listings,
  matchingIds,
  bestId,
  exactOnly,
  currency,
  min,
  max,
  onRange,
}: {
  listings: Listing[];
  /** Listings the other filters let through; the rest are dimmed. */
  matchingIds: ReadonlySet<string>;
  bestId?: string;
  /** True when the lowest price only counts close matches, so near misses are drawn lighter. */
  exactOnly: boolean;
  currency: CurrencyCode;
  min: number | null;
  max: number | null;
  onRange: (min: number | null, max: number | null) => void;
}) {
  const router = useRouter();
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ side: Side; at: number } | null>(null);

  useEffect(() => {
    const el = plot.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // A short search doesn't need room for tall stacks.
  const plotHeight = listings.length > 30 ? 120 : 76;
  const scale = useMemo(() => railScale(listings.map((l) => l.total)), [listings]);
  const byId = useMemo(() => new Map(listings.map((l) => [l.id, l])), [listings]);
  const { dots, radius } = useMemo(() => fitDots(listings.map((l) => ({ id: l.id, at: scale.at(l.total) })), Math.max(width, 40), plotHeight), [listings, scale, width, plotHeight]);
  // Sizes for one person, other colors and near misses can cost less than the lowest price.
  const isSimilar = (l: Listing) => exactOnly && (l.match < CLOSE_MATCH || Boolean(l.fitNote || l.colorNote || l.sizeNote));

  const money = (n: number) => formatMoney(n, currency, { compact: true });
  const lo = drag?.side === 'min' ? drag.at : min == null ? 0 : scale.at(min);
  const hi = drag?.side === 'max' ? drag.at : max == null ? 1 : scale.at(max);
  const loAmount = lo <= 0 ? scale.min : drag?.side === 'min' ? niceAmount(scale.amount(lo), 'down') : (min ?? scale.min);
  const hiAmount = hi >= 1 ? scale.max : drag?.side === 'max' ? niceAmount(scale.amount(hi), 'up') : (max ?? scale.max);
  const inRange = (l: Listing) => (lo <= 0 || l.total >= loAmount) && (hi >= 1 || l.total <= hiAmount);
  const shown = listings.filter((l) => matchingIds.has(l.id) && inRange(l)).length;
  const active = activeId ? byId.get(activeId) : undefined;

  function nearest(e: React.PointerEvent): string | null {
    const box = plot.current?.getBoundingClientRect();
    if (!box) return null;
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    let best: string | null = null;
    let distance = Infinity;
    for (const d of dots) {
      // Sideways distance matters most: you're reading along the price line.
      const far = Math.abs(d.x - x) + Math.abs(d.y - y) * 0.35;
      if (far < distance) {
        distance = far;
        best = d.id;
      }
    }
    return distance < 60 ? best : null;
  }

  const commit = (side: Side, at: number) => {
    if (side === 'min') onRange(at <= 0.005 ? null : niceAmount(scale.amount(at), 'down'), max);
    else onRange(min, at >= 0.995 ? null : niceAmount(scale.amount(at), 'up'));
  };

  function handleProps(side: Side) {
    const value = side === 'min' ? loAmount : hiAmount;
    const atX = (clientX: number, grab: number) => {
      const box = plot.current?.getBoundingClientRect();
      if (!box) return side === 'min' ? lo : hi;
      const at = (clientX - grab - box.left - radius) / Math.max(1, box.width - radius * 2);
      return side === 'min' ? Math.min(Math.max(0, at), hi - 0.02) : Math.max(Math.min(1, at), lo + 0.02);
    };
    return {
      role: 'slider',
      tabIndex: 0,
      'aria-label': side === 'min' ? 'Lowest price to show' : 'Highest price to show',
      'aria-valuemin': Math.round(scale.min),
      'aria-valuemax': Math.round(scale.max),
      'aria-valuenow': Math.round(value),
      'aria-valuetext': money(value),
      onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const box = e.currentTarget.getBoundingClientRect();
        // Keep the handle where it was grabbed, not snapped to its middle.
        e.currentTarget.dataset.grab = String(e.clientX - (box.left + box.width / 2));
        setActiveId(null);
        setDrag({ side, at: side === 'min' ? lo : hi });
      },
      onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
        if (drag?.side === side) setDrag({ side, at: atX(e.clientX, Number(e.currentTarget.dataset.grab) || 0) });
      },
      onPointerUp: () => {
        if (drag?.side === side) commit(side, drag.at);
        setDrag(null);
      },
      onPointerCancel: () => setDrag(null),
      onKeyDown: (e: React.KeyboardEvent) => {
        const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 0.03 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.03 : 0;
        const edge = e.key === 'Home' ? 0 : e.key === 'End' ? 1 : null;
        if (!step && edge == null) return;
        e.preventDefault();
        const next = edge ?? (side === 'min' ? lo : hi) + step;
        commit(side, side === 'min' ? Math.min(Math.max(0, next), hi - 0.02) : Math.max(Math.min(1, next), lo + 0.02));
      },
    };
  }

  const place = (at: number) => `calc(${radius}px + (100% - ${radius * 2}px) * ${at})`;

  return (
    <section aria-label="All prices" className="flex min-w-0 flex-col rounded-card bg-canvas p-5">
      <div className="flex min-h-12 items-center justify-between gap-4">
        {active ? (
          <div className="flex min-w-0 items-center gap-3">
            <ProductImage src={active.image} alt="" radius="rounded-lg" className="h-12 w-12 shrink-0" />
            <div className="min-w-0">
              <p className="flex items-baseline gap-2">
                <span className="price text-title3 leading-none">{formatMoney(active.total, currency)}</span>
                <span className="truncate text-subhead text-ink-soft">{active.store}</span>
              </p>
              <p className="mt-1 truncate text-footnote text-muted">{active.title}</p>
            </div>
          </div>
        ) : (
          <div>
            <h2 className="text-headline">Every price</h2>
            <p className="mt-0.5 text-footnote text-muted">
              <span className="[@media(hover:none)]:hidden">Move across the dots to see each store. Drag the ends to set your range.</span>
              <span className="hidden [@media(hover:none)]:inline">Slide a finger across the dots. Drag the ends to set your range.</span>
            </p>
          </div>
        )}
        <p className="tnum shrink-0 text-right text-footnote text-muted" aria-live="polite">
          <span className="font-semibold text-ink">{shown}</span> of {listings.length}
        </p>
      </div>

      <div
        ref={plot}
        className="relative mt-5 cursor-pointer select-none"
        style={{ height: plotHeight, touchAction: 'pan-y' }}
        onPointerMove={(e) => !drag && setActiveId(nearest(e))}
        onPointerDown={(e) => {
          if (e.pointerType !== 'mouse') e.currentTarget.setPointerCapture(e.pointerId);
          setActiveId(nearest(e));
        }}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setActiveId(null)}
        onClick={(e) => {
          // A finger is still exploring; a mouse click means "open this one".
          const mouse = (e.nativeEvent as PointerEvent).pointerType === 'mouse';
          if (mouse && active) router.push(productHref(active.ref));
        }}
        aria-hidden="true"
      >
        {width > 0 &&
          dots.map((d, i) => {
            const l = byId.get(d.id) as Listing;
            const on = matchingIds.has(d.id) && inRange(l);
            const best = d.id === bestId;
            const isActive = d.id === activeId;
            return (
              <span
                key={d.id}
                className="rail-dot"
                data-state={best ? 'best' : l.isResale ? 'resale' : isSimilar(l) ? 'similar' : 'store'}
                data-on={on || undefined}
                data-active={isActive || undefined}
                style={
                  {
                    width: radius * 2,
                    height: radius * 2,
                    left: d.x - radius,
                    top: d.y - radius,
                    '--i': Math.round((i / dots.length) * 10),
                  } as React.CSSProperties
                }
              />
            );
          })}
      </div>

      <div className="relative mt-2 h-11">
        <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-fill-strong" aria-hidden="true" />
        <span className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-ink" style={{ left: place(lo), right: `calc(100% - ${place(hi)})` }} aria-hidden="true" />
        {(['min', 'max'] as const).map((side) => (
          <div key={side} {...handleProps(side)} data-dragging={drag?.side === side || undefined} className="rail-handle" style={{ left: place(side === 'min' ? lo : hi) }}>
            <span />
          </div>
        ))}
      </div>
      {/* Each amount sits under its handle; when they get close, they read as one range. */}
      <div className="tnum relative h-5 whitespace-nowrap text-footnote font-semibold text-ink-soft">
        {hi - lo < 0.24 ? (
          <span className="absolute -translate-x-1/2" style={{ left: `clamp(4.5rem, ${((lo + hi) / 2) * 100}%, 100% - 4.5rem)` }}>
            {money(loAmount)} to {money(hiAmount)}
          </span>
        ) : (
          <>
            <span className="absolute" style={{ left: `${lo * 100}%`, transform: `translateX(-${Math.min(50, lo * 500)}%)` }}>
              {money(loAmount)}
            </span>
            <span className="absolute" style={{ left: `${hi * 100}%`, transform: `translateX(-${Math.max(50, 100 - (1 - hi) * 500)}%)` }}>
              {money(hiAmount)}
            </span>
          </>
        )}
      </div>

      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-footnote text-muted" aria-hidden="true">
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-sticker" /> Lowest
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-ink" /> Store
        </li>
        {listings.some((l) => !l.isResale && isSimilar(l)) && (
          <li className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-muted opacity-50" /> Similar item
          </li>
        )}
        {listings.some((l) => l.isResale) && (
          <li className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full border-[1.5px] border-muted" /> Resale site
          </li>
        )}
      </ul>
    </section>
  );
}
