// Reading what a shopper typed: pasted product links become searches, and likely typos get a
// "did you mean". Pure logic and no API calls, so it runs in the browser and on the server.

import { BRANDS, GENERIC, detectBrand, editDistance, normalize, stem, tokens } from './text';
import { vocabulary } from './suggestions';

/** Path parts that never name the product. */
const PATH_NOISE = /^(p|s|dp|gp|product|products|item|items|shop|store|en|us|uk|ae|in|en-[a-z]{2}|collections?|men|women|kids|sale|all|pr|ref=.*)$/i;

/**
 * Turns a pasted product link into a search: ".../coach-tabby-shoulder-bag-26/p/123" becomes
 * "coach tabby shoulder bag 26". Null when the text isn't a link or the link names nothing.
 */
export function queryFromUrl(input: string): string | null {
  const text = input.trim();
  if (!/^(https?:\/\/|www\.)\S+$/i.test(text)) return null;
  let url: URL;
  try {
    url = new URL(/^https?:/i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  let best = '';
  let bestWords = 0;
  for (const raw of url.pathname.split('/')) {
    let part = raw;
    try {
      part = decodeURIComponent(raw);
    } catch {
      // keep it encoded
    }
    if (!part || PATH_NOISE.test(part)) continue;
    const words = part
      .replace(/\.(html?|aspx?|php)$/i, '')
      .split(/[-_+\s]+/)
      // Drop catalog ids: long numbers and letter-number codes like "B09NLM4QZ1".
      .filter((w) => w && !/^\d{5,}$/.test(w) && !/^(?=.*\d)(?=.*[a-z])[a-z0-9]{8,}$/i.test(w));
    const named = words.filter((w) => /[a-z]{2,}/i.test(w)).length;
    if (named > bestWords) {
      best = words.join(' ');
      bestWords = named;
    }
  }
  if (bestWords < 2) return null;
  // nike.com/t/air-force-1-07 leaves the brand to the web address.
  const host = url.hostname.replace(/^www\./, '').split('.')[0];
  const brand = BRANDS.find((b) => normalize(b).replace(/ /g, '') === normalize(host).replace(/ /g, ''));
  const query = brand && !detectBrand(best) ? `${brand} ${best}` : best;
  return query.slice(0, 120).trim();
}

let known: Set<string> | null = null;
function knownWords(): Set<string> {
  known ??= new Set([...BRANDS, ...vocabulary(), ...GENERIC].flatMap((t) => normalize(t).split(' ')).filter((w) => w.length >= 4 && !/\d/.test(w)));
  return known;
}

/** The closest word we know to one we don't, or null when nothing is clearly closest. */
function correctWord(word: string): string | null {
  const words = knownWords();
  if (word.length < 5 || /\d/.test(word) || words.has(word) || words.has(stem(word))) return null;
  const max = word.length >= 8 ? 2 : 1;
  let best: string | null = null;
  let distance = max + 1;
  let tied = false;
  for (const w of words) {
    if (w[0] !== word[0]) continue;
    const d = editDistance(word, w, max);
    if (d < distance) {
      best = w;
      distance = d;
      tied = false;
    } else if (d === distance && best !== w) tied = true;
  }
  return distance <= max && !tied ? best : null;
}

/**
 * A corrected search when a word looks misspelled and the results agree: the listings use the
 * corrected word and not the typed one. Real words we don't know are left alone that way.
 */
export function didYouMean(query: string, titles: string[]): string | undefined {
  const inTitles = titles.map((t) => new Set(tokens(t)));
  const uses = (word: string) => inTitles.filter((set) => set.has(stem(word))).length;
  let changed = false;
  const words = query.split(/\s+/).map((raw) => {
    const word = normalize(raw);
    const fix = correctWord(word);
    if (!fix || uses(word) > 0 || uses(fix) < 2) return raw;
    changed = true;
    return fix;
  });
  return changed ? words.join(' ') : undefined;
}
