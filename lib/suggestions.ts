// Search suggestions shown while typing. Local and free: no API credits are used.

import type { CountryCode } from './types';
import { BRANDS, editDistance, normalize } from './text';

const COMMON = [
  'Coach Tabby Shoulder Bag 26', 'Coach Willow Tote', 'Coach Tabby Shoulder Bag 20', 'Michael Kors Jet Set Tote',
  'Michael Kors Parker Watch', 'Kate Spade Knott Satchel', 'Tory Burch Kira Shoulder Bag', 'Marc Jacobs The Tote Bag',
  'Marc Jacobs Snapshot Camera Bag', 'Longchamp Le Pliage Large Tote', 'Prada Re-Edition 2005', 'Gucci Marmont Shoulder Bag',
  'Saint Laurent Loulou Bag', 'Charles & Keith Koa Shoulder Bag', "Levi's 501 Original Fit Jeans", "Levi's 511 Slim Jeans",
  "Levi's Trucker Jacket", "Nike Air Force 1 '07", 'Nike Dunk Low', 'Nike Air Max 90', 'Adidas Samba OG', 'Adidas Gazelle',
  'New Balance 550', 'New Balance 9060', 'Converse Chuck 70 High', 'Vans Old Skool', 'Puma Speedcat', 'Asics Gel-Kayano 14',
  'On Cloud 6', 'Hoka Clifton 9', 'Dr. Martens 1460 Boots', 'UGG Tasman Slippers', 'UGG Classic Mini Boots', 'Birkenstock Boston Clogs',
  'Ray-Ban Wayfarer Sunglasses', 'Ray-Ban Aviator Classic', 'Oakley Holbrook', 'Prada Symbole Sunglasses', 'Fossil Grant Chronograph Watch',
  'Casio G-Shock GA2100', 'Seiko 5 Sports Watch', 'Tissot PRX Powermatic 80', 'Lululemon Align Leggings', 'Lululemon Scuba Hoodie',
  'The North Face Nuptse Jacket', 'Patagonia Down Sweater', 'Carhartt Detroit Jacket', 'Carhartt Watch Hat Beanie', 'Ralph Lauren Oxford Shirt',
  'Tommy Hilfiger Polo Shirt', 'Lacoste Polo Shirt', 'Calvin Klein Boxer Briefs', 'Zara Satin Midi Dress', 'Uniqlo Supima Cotton T-Shirt',
  'Pandora Moments Bracelet', 'Swarovski Millenia Necklace', 'Herschel Little America Backpack', 'Fjallraven Kanken Backpack',
];

const BY_COUNTRY: Record<CountryCode, string[]> = {
  US: ['Coach Tabby Shoulder Bag 26', "Levi's 501 Original Fit Jeans", 'Ray-Ban Wayfarer Sunglasses', 'New Balance 550', 'The North Face Nuptse Jacket', 'Lululemon Align Leggings'],
  GB: ['Mulberry Bayswater Bag', 'Barbour Beaufort Wax Jacket', 'Adidas Samba OG', 'Dr. Martens 1460 Boots', 'Longchamp Le Pliage Large Tote', 'The North Face Nuptse Jacket'],
  AE: ['Charles & Keith Koa Shoulder Bag', 'Michael Kors Parker Watch', 'Adidas Samba OG', 'Coach Willow Tote', 'Ray-Ban Aviator Classic', 'Swarovski Millenia Necklace'],
  IN: ["Levi's 511 Slim Jeans", 'Fossil Grant Chronograph Watch', 'Nike Dunk Low', 'Hidesign Leather Tote', 'Titan Raga Watch', 'Ray-Ban Aviator Classic'],
};

const EXTRA: Record<CountryCode, string[]> = {
  US: ['Steve Madden Platform Sneakers', 'Sam Edelman Hazel Pumps'],
  GB: ['Mulberry Lily Bag', 'Barbour Bedale Wax Jacket', 'Stone Island Crewneck Sweatshirt', 'Ted Baker Icon Tote', 'AllSaints Leather Biker Jacket', 'Clarks Wallabee Shoes', 'Kurt Geiger Kensington Bag'],
  AE: ['Level Shoes Sneakers', 'Michael Kors Jet Set Crossbody', 'Coach Tabby Shoulder Bag 20'],
  IN: ['Hidesign Leather Tote', 'Titan Raga Watch', 'Fastrack Sunglasses', 'Allen Solly Formal Shirt', 'Lavie Handbag', 'Caprese Satchel', 'Manyavar Kurta', 'Puma RS-X'],
};

export const CATEGORIES = ['Handbags', 'Sneakers', 'Watches', 'Sunglasses', 'Jeans', 'Jackets', 'Wallets', 'Jewelry'] as const;

export function popularSearches(country: CountryCode): string[] {
  return BY_COUNTRY[country];
}

/** Every suggestion phrase, used to tell a real word from a typo. */
export function vocabulary(): string[] {
  return [...COMMON, ...Object.values(BY_COUNTRY).flat(), ...Object.values(EXTRA).flat(), ...CATEGORIES];
}

export interface Suggestion {
  text: string;
  kind: 'item' | 'brand';
}

/** How well one typed word fits a word in a suggestion: 2 starts it, 1 is a typo of it, 0 no. */
function wordFit(typed: string, word: string): number {
  if (word.startsWith(typed)) return 2;
  if (typed.length < 4 || /\d/.test(typed)) return 0;
  // Compare against the same number of letters, so typos count before the word is finished.
  return editDistance(typed, word.slice(0, typed.length), 1) <= 1 || editDistance(typed, word, 1) <= 1 ? 1 : 0;
}

/**
 * Products and brands where every typed word starts a word in the suggestion. Small typos still
 * match, below exact ones.
 */
export function suggest(input: string, country: CountryCode, limit = 7): Suggestion[] {
  const words = normalize(input).split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const items = [...new Set([...BY_COUNTRY[country], ...EXTRA[country], ...COMMON])];
  const pool: Suggestion[] = [
    ...items.map((text) => ({ text, kind: 'item' as const })),
    ...BRANDS.map((text) => ({ text, kind: 'brand' as const })),
  ];
  const scored: { s: Suggestion; score: number }[] = [];
  for (const s of pool) {
    const parts = normalize(s.text).split(' ');
    let score = 0;
    let ok = true;
    for (const w of words) {
      let fit = 0;
      let at = -1;
      parts.forEach((p, i) => {
        const f = wordFit(w, p);
        if (f > fit) {
          fit = f;
          at = i;
        }
      });
      if (fit === 0) {
        ok = false;
        break;
      }
      score += (at === 0 ? 3 : 1) * fit;
    }
    if (!ok) continue;
    // A brand only helps while the shopper is still naming it.
    if (s.kind === 'brand') score += words.length === 1 && score >= 6 ? 3 : -2;
    if (BY_COUNTRY[country].includes(s.text)) score += 2;
    scored.push({ s, score });
  }
  scored.sort((a, b) => b.score - a.score || a.s.text.length - b.s.text.length);
  // At most two brands, so products stay in view.
  let brands = 0;
  return scored
    .filter(({ s }) => s.kind === 'item' || ++brands <= 2)
    .slice(0, limit)
    .map(({ s }) => s);
}
