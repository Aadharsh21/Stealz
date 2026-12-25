'use client';

import { useCallback, useLayoutEffect, useRef } from 'react';

const MAX_MOVING = 24;

/**
 * Moves cards to their new places when results are sorted or filtered, so it's clear they're the
 * same cards. Call `snapshot()` right before the change. It reads where each card is on screen at
 * that moment, mid-move included, so a second change picks up from there without a jump.
 */
export function useFlip<T extends HTMLElement>(order: string) {
  const container = useRef<T>(null);
  const before = useRef<Map<string, DOMRect> | null>(null);

  const cards = () => [...(container.current?.querySelectorAll<HTMLElement>('[data-flip]') ?? [])];

  const snapshot = useCallback(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    before.current = new Map(cards().map((el) => [el.dataset.flip as string, el.getBoundingClientRect()]));
  }, []);

  useLayoutEffect(() => {
    const from = before.current;
    before.current = null;
    if (!from) return;
    const onScreen = (r: DOMRect) => r.bottom > -200 && r.top < window.innerHeight + 200;
    let moving = 0;
    for (const el of cards()) {
      if (moving >= MAX_MOVING) break;
      el.getAnimations().forEach((a) => a.id === 'flip' && a.cancel());
      const now = el.getBoundingClientRect();
      const was = from.get(el.dataset.flip as string);
      if (!onScreen(now)) continue;
      if (!was) {
        el.animate([{ opacity: 0 }, { opacity: 1 }], { id: 'flip', duration: 200, easing: 'ease-out' });
        moving += 1;
        continue;
      }
      const dx = was.left - now.left;
      const dy = was.top - now.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
        id: 'flip',
        duration: 340,
        easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
      });
      moving += 1;
    }
  }, [order]);

  return { container, snapshot };
}
