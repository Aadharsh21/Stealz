'use client';

import Link from 'next/link';
import type { Listing, SearchSummary } from '@/lib/types';
import { formatMoney } from '@/lib/money';
import { productHref } from '@/lib/ref';
import { ChevronRightIcon, ShieldIcon, TagIcon, TruckIcon } from './icons';
import { ProductImage, shippingNote } from './product-card';
import { Money, StoreLogo, WasPrice } from './ui';

/** The answer to the search: the lowest price from a real store, with a photo to recognize it by. */
export function BestPrice({ listing }: { listing: Listing }) {
  const l = listing;
  return (
    <Link href={productHref(l.ref)} className="press-soft group flex min-w-0 flex-col rounded-card bg-sticker/[0.12] p-5 ring-1 ring-inset ring-sticker/60">
      <span className="flex items-center gap-1.5 text-footnote font-semibold text-accent-ink">
        <TagIcon size={15} strokeWidth={2} /> {l.totalIsComplete ? 'Lowest total' : 'Lowest price'}
      </span>
      <span className="mt-4 flex flex-1 items-center gap-4">
        <ProductImage src={l.image} alt="" className="h-24 w-24 shrink-0 sm:h-28 sm:w-28" />
        <span className="min-w-0">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <Money amount={l.total} currency={l.currency} className="price text-[clamp(1.625rem,7vw,2.25rem)] leading-none lg:text-[2rem]" />
            {l.wasTotal != null && !l.discountNote && <WasPrice amount={l.wasTotal} currency={l.currency} className="text-footnote" />}
          </span>
          <span className="mt-2.5 flex min-w-0 items-center gap-2">
            <StoreLogo src={l.storeLogo} name={l.store} size={20} />
            <span className="truncate text-subhead font-semibold">{l.store}</span>
          </span>
          <span className="mt-1 block text-footnote text-ink-soft">{shippingNote(l)}</span>
        </span>
      </span>
      <span className="mt-4 line-clamp-1 text-footnote text-muted">{l.title}</span>
      <span className="mt-1 inline-flex items-center gap-0.5 text-subhead font-semibold text-accent-ink">
        Compare stores
        <ChevronRightIcon size={16} strokeWidth={2.2} className="transition-transform duration-200 ease-out group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

/** Other ways to win: sooner, better overall, or a cheaper pair from a resale site. */
export function OtherAnswers({ summary }: { summary: SearchSummary }) {
  const { cheapest, fastest, bestValue, resale } = summary;
  if (!cheapest) return null;
  const rows: { key: string; icon: React.ReactNode; listing: Listing; text: string; detail?: string }[] = [];
  if (fastest && fastest.id !== cheapest.id) {
    rows.push({ key: 'fast', icon: <TruckIcon size={17} />, listing: fastest, text: `${fastest.delivery.label} from ${fastest.store}`, detail: 'Fastest delivery' });
  }
  if (bestValue && bestValue.id !== cheapest.id && bestValue.id !== fastest?.id) {
    rows.push({ key: 'best', icon: <ShieldIcon size={17} />, listing: bestValue, text: bestValue.store, detail: 'Best overall' });
  }
  if (resale) {
    rows.push({ key: 'resale', icon: <TagIcon size={17} />, listing: resale, text: `${resale.store}, before buyer fees`, detail: 'Cheapest on resale sites' });
  }
  if (rows.length === 0) return null;
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-flow-col sm:auto-cols-fr">
      {rows.map((r) => (
        <li key={r.key}>
          <Link href={productHref(r.listing.ref)} className="press-soft flex min-h-16 items-center gap-3 rounded-tile bg-canvas px-4 py-3 hover:bg-smoke/70">
            <span className="shrink-0 text-muted">{r.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-footnote text-muted">{r.detail}</span>
              <span className="block truncate text-subhead font-semibold">{r.text}</span>
            </span>
            <span className="price shrink-0 text-headline">{formatMoney(r.listing.total, r.listing.currency)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
