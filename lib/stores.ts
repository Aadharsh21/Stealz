// What we know about stores: resale shops (excluded because we only show new items),
// marketplaces (third-party sellers, flagged so shoppers can judge authenticity) and
// brand-owned stores.

import type { CountryCode } from './types';
import { normalize } from './text';

const squash = (s: string) => normalize(s).replace(/\s+/g, '');

/** Stores that sell pre-owned or consigned items. Listings from them are hidden. */
const RESALE_STORES = [
  'therealreal', 'fashionphile', 'rebag', 'vestiaire', 'vestiairecollective', 'poshmark', 'thredup',
  'mercari', 'depop', 'grailed', 'tradesy', 'whatgoesaroundcomesaround', 'whatgoesaroundnyc',
  'luxurygaragesale', 'yoogiscloset', 'theluxurycloset', 'luxurycloset', 'reemscloset', 'luxepolis',
  'confidentialcouture', 'bagborroworsteal', 'annsfabulousfinds', 'labellov', 'collectorsquare',
  'designerexchange', 'cudoni', 'hardlyeverwornit', 'rebelle', 'vinted', 'shopgoodwill', 'swapcom',
  'secondhandcorner', 'luxuryexchange', 'thrift', 'consign', 'preloved', 'preowned', 'resale',
];

/** Places where independent sellers list items (authenticity varies). */
const MARKETPLACE_PATTERNS = [
  /\bebay\b/, /\s-\s?seller\b/, /\bmarketplace\b/, /\betsy\b/, /\bmeesho\b/, /\bsnapdeal\b/,
  /\baliexpress\b/, /\bdhgate\b/, /\btemu\b/, /\bwish\b/, /\bshein marketplace\b/, /\bwalmart seller\b/,
  /\bamazon\b.*\bseller\b/, /\bnoon\b.*\bseller\b/, /\bshop app\b/, /\btrendyol\b/,
];

/**
 * Resale marketplaces for unworn sneakers and streetwear. The pairs are new, but each price is
 * one person's ask for one size, with buyer fees added at checkout, so a real store's price
 * always wins "lowest" over theirs.
 */
const RESALE_MARKETS = [
  'stockx', 'flightclub', 'stadiumgoods', 'novelship', 'kickscrew', 'klekt', 'restocks', 'wethenew', 'kickgame',
  'crepdogcrew', 'culturecircle', 'whatnot', 'hypeboost', 'sneakit', 'thelabconceptclub', 'sneaxx',
];
/** Resale markets whose names are ordinary words, matched exactly. */
const RESALE_MARKETS_EXACT = ['goat', 'laced', 'alias'];

/** Sellers known for very cheap unbranded copies; listed so shoppers see a warning. */
const LOW_TRUST_PATTERNS = [/\baliexpress\b/, /\bdhgate\b/, /\btemu\b/, /\bwish\b/, /\bshein\b/];

const USED_TITLE =
  /\b(pre[- ]?owned|preowned|pre[- ]?loved|preloved|second[- ]?hand|refurbished|renewed|restored|re-?loved|loved|used|gently worn|worn once|consigned|ex[- ]display)\b/i;

/**
 * Stores we recognize. Deep discounts from these are usually real, so they get more leeway
 * before a price is called suspicious.
 */
const KNOWN_RETAILERS = [
  // US department stores, off-price and marketplaces
  'nordstrom', 'macys', 'bloomingdales', 'saks', 'neimanmarcus', 'bergdorfgoodman', 'dillards', 'vonmaur',
  'belk', 'kohls', 'jcpenney', 'zappos', '6pm', 'amazon', 'walmart', 'target', 'costco', 'tjmaxx',
  'marshalls', 'burlington', 'dsw', 'footlocker', 'finishline', 'jdsports', 'champssports', 'dickssportinggoods',
  'rei', 'shopbop', 'revolve', 'fwrd', 'ssense', 'farfetch', 'mytheresa', 'netaporter', 'mrporter', '24s',
  'luisaviaroma', 'modaoperandi', 'cettire', 'italist', 'editorialist', 'ebay', 'etsy',
  'asos', 'zara', 'hm', 'uniqlo', 'mango', 'gap', 'oldnavy', 'bananarepublic', 'jcrew', 'madewell', 'abercrombie',
  'americaneagle', 'urbanoutfitters', 'anthropologie', 'freepeople', 'lululemon', 'sunglasshut', 'lenscrafters',
  // Brands selling direct
  'coach', 'katespade', 'michaelkors', 'toryburch', 'furla', 'longchamp', 'guess', 'calvinklein', 'tommyhilfiger',
  'ralphlauren', 'levi', 'nike', 'adidas', 'newbalance', 'puma', 'converse', 'vans', 'reebok', 'asics', 'hoka',
  'thenorthface', 'patagonia', 'columbia', 'canadagoose', 'moncler', 'ugg', 'drmartens', 'timberland', 'birkenstock',
  'crocs', 'skechers', 'clarks', 'stevemadden', 'samedelman', 'charleskeith', 'charlesandkeith', 'rayban', 'oakley',
  'fossil', 'swarovski', 'pandora', 'tiffany', 'gucci', 'prada', 'louisvuitton', 'dior', 'burberry', 'balenciaga',
  'saintlaurent', 'ysl', 'bottegaveneta', 'fendi', 'givenchy', 'valentino', 'versace', 'mcm', 'marcjacobs',
  // UK
  'selfridges', 'harrods', 'johnlewis', 'libertylondon', 'flannels', 'endclothing', 'brownsfashion', 'houseoffraser',
  'marksandspencer', 'marksspencer', 'debenhams', 'fenwick', 'sportsdirect', 'footasylum', 'schuh', 'officeshoes',
  'kurtgeiger', 'russellandbromley', 'riverisland', 'reiss', 'allsaints', 'tedbaker', 'whistles', 'boden', 'hobbs',
  'karenmillen', 'mulberry', 'barbour', 'stoneisland', 'superdry', 'arket', 'tkmaxx', 'newlook', 'boohoo',
  'prettylittlething', 'littlewoods', 'argos', 'goldsmiths', 'ernestjones', 'beaverbrooks', 'watchshop',
  'mainlinemenswear', 'oipolloi', 'hipstore', 'radley', 'aspinal', 'paulsmith',
  // UAE
  'namshi', 'noon', 'ounass', '6thstreet', 'levelshoes', 'harveynichols', 'centrepoint', 'maxfashion', 'splash',
  'brandsforless', 'tryano', 'thatconceptstore', 'sharafdg', 'carrefour', 'luluhypermarket', 'trendyol', 'aivi',
  'sivvi', 'nisnass', 'styli', 'mumzworld', 'boutique1', 'galerieslafayette', 'rivafashion',
  // India
  'myntra', 'ajio', 'tatacliq', 'nykaa', 'flipkart', 'shoppersstop', 'lifestylestores', 'westside', 'pantaloons',
  'reliancetrends', 'bewakoof', 'thesouledstore', 'souledstore', 'fabindia', 'libas', 'biba', 'bata', 'metroshoes',
  'hidesign', 'caprese', 'lavie', 'baggit', 'titan', 'fastrack', 'tanishq', 'caratlane', 'lenskart', 'croma',
];

/** Store names too short or common to match as a prefix ("Next", "END.", "size?"), matched exactly. */
const KNOWN_EXACT = ['next', 'end', 'very', 'office', 'size', 'cos'];

/** Website names that clearly aren't shops, typical of hijacked domains reused by fake stores. */
const NON_RETAIL =
  /(foundation|consult|surgi|clinic|dental|pharma|creche|church|ministr|charity|institute|association|council|attorney|realty|insurance|plumb|roofing|construct|logistic|accounting)/;

/** Country domains a shopper in each country commonly buys from. */
const OK_COUNTRY_DOMAINS = ['uk', 'us', 'ca', 'au', 'io', 'co'];

/** Rental services, matched by exact name. */
const RENTAL_STORES = ['pickle', 'shoppickle', 'renttherunway', 'nuuly', 'armoire'];

/** Listings that aren't the item itself: authentication guides, packaging, paper bags. */
const NOT_AN_ITEM =
  /\b(e-?book|guide series|buying guide|how to (identify|spot|authenticate|tell)|authentication (service|guide|certificate)|paper (shopping )?bags?|gift bags?|carrier bags?|dust ?bag only|box only|empty box|vol\.\s?\d+)\b/i;

/** Shops that openly sell copies, judged by their name or web address. */
const REPLICA_STORE = /(mastercopy|firstcopy|1stcopy|replica|replika|superfake|dupe|mirrorquality|aaacopy|aaaquality|copy)/;

/** Listing titles that say the item is a copy. ("Inspired by" is left out: brands use it too.) */
const REPLICA_TITLE =
  /\b(master ?copy|first ?copy|1st ?copy|replicas?|super ?fake|mirror (quality|image|copy)|1:1 (quality|copy|replica)|a{3,}\+? (quality|grade|copy)|7a (quality|grade)|dupes?|knock ?offs?|counterfeits?|high copy|premium copy|copy bags?)\b/i;

/** True for counterfeits: replica shops and listings that call themselves copies or dupes. */
export function looksCounterfeit(store: string, title: string, domain?: string): boolean {
  if (REPLICA_STORE.test(squash(store)) || (domain && REPLICA_STORE.test(squash(domain)))) return true;
  return REPLICA_TITLE.test(title);
}

export function isNotAnItem(title: string): boolean {
  return NOT_AN_ITEM.test(title);
}

export function isResaleStore(store: string, domain?: string): boolean {
  const s = squash(store);
  if (RENTAL_STORES.includes(s)) return true;
  const d = domain ? squash(domain) : '';
  return RESALE_STORES.some((r) => s.includes(r) || (d && d.includes(r)));
}

export function isMarketplace(store: string, domain?: string): boolean {
  const s = ` ${normalize(store)} `;
  const d = domain ? ` ${normalize(domain)} ` : '';
  return MARKETPLACE_PATTERNS.some((re) => re.test(s) || (d ? re.test(d) : false));
}

/** True for sites where people resell unworn pairs at their own asking price (StockX, GOAT). */
export function isResaleMarket(store: string, domain?: string): boolean {
  const names = [storeKey(store), domain ? storeKey(domain) : ''].filter(Boolean);
  return names.some((n) => RESALE_MARKETS_EXACT.includes(n) || RESALE_MARKETS.some((r) => n.startsWith(r)));
}

export function isLowTrustStore(store: string, domain?: string): boolean {
  const s = ` ${normalize(store)} `;
  const d = domain ? ` ${normalize(domain)} ` : '';
  return LOW_TRUST_PATTERNS.some((re) => re.test(s) || (d ? re.test(d) : false));
}

export function isKnownRetailer(store: string, domain?: string): boolean {
  const names = [squash(store), domain ? squash(domain.replace(/^www\./, '').split('.')[0] ?? '') : ''].filter(Boolean);
  return names.some((n) => KNOWN_EXACT.includes(n) || KNOWN_RETAILERS.some((k) => n === k || (k.length >= 4 && n.startsWith(k))));
}

/**
 * True when a store looks like a fake shop: a non-retail website name (charities, clinics,
 * consultancies), a .org address, or a foreign country domain the shopper wouldn't expect.
 */
export function isSuspiciousStore(store: string, domain: string | undefined, country: CountryCode): boolean {
  if (isKnownRetailer(store, domain)) return false;
  for (const raw of [store, domain]) {
    if (!raw) continue;
    const name = raw.toLowerCase().trim();
    if (NON_RETAIL.test(name.replace(/[^a-z]/g, ''))) return true;
    const tld = name.match(/\.([a-z]{2,})$/)?.[1];
    if (!tld) continue;
    if (['org', 'edu', 'gov', 'ngo'].includes(tld)) return true;
    if (tld.length === 2 && tld !== country.toLowerCase() && !OK_COUNTRY_DOMAINS.includes(tld)) return true;
  }
  return false;
}

/** True when a title or condition field says the item isn't new. */
export function looksUsed(title: string, condition?: string | null): boolean {
  if (condition && !/^\s*new\b/i.test(condition)) return true;
  return USED_TITLE.test(title);
}

/** True when the store is the brand's own shop (e.g. Coach selling Coach). */
export function isBrandStore(store: string, brand?: string, domain?: string): boolean {
  if (!brand) return false;
  const b = squash(brand);
  if (b.length < 3) return false;
  const s = squash(store);
  if (s === b || s.startsWith(b)) return true;
  if (domain) {
    const host = squash(domain.replace(/^www\./, '').split('.')[0] ?? '');
    if (host === b || host.startsWith(b)) return true;
  }
  return false;
}

export function domainOf(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    if (host.endsWith('google.com') || host.endsWith('serpapi.com')) return undefined;
    return host;
  } catch {
    return undefined;
  }
}

export function faviconFor(domain?: string): string | undefined {
  return domain ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64` : undefined;
}

/** Names stores use for themselves, for listings that give a web address or lowercase name. */
const STORE_NAMES = [
  'StockX', 'GOAT', 'Flight Club', 'Stadium Goods', 'Novelship', 'KICKS CREW', "Dillard's", "Macy's", "Bloomingdale's",
  'Nordstrom', 'Nordstrom Rack', 'Neiman Marcus', 'Bergdorf Goodman', 'Saks Fifth Avenue', 'Belk', "Kohl's", 'JCPenney',
  'Zappos', 'Shopbop', 'Revolve', 'FWRD', 'SSENSE', 'Farfetch', 'Mytheresa', 'NET-A-PORTER', 'MR PORTER', 'Cettire',
  'Italist', 'Editorialist', 'ASOS', 'Zara', 'H&M', 'Uniqlo', 'Mango', 'Foot Locker', 'Finish Line', 'JD Sports', 'eBay', 'Etsy',
  'Walmart', 'Target', 'Selfridges', 'Harrods', 'John Lewis', 'Flannels', 'Namshi', 'Ounass', '6thStreet', 'Level Shoes',
  'Myntra', 'AJIO', 'Tata CLiQ', 'Nykaa', 'Flipkart',
];
const STORE_NAME_BY_KEY = new Map(STORE_NAMES.map((n) => [squash(n), n]));

/** One key per store however it's written: "Dillard's", "dillards.com" and "www.dillards.com". */
export function storeKey(store: string): string {
  const s = store
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\s+-\s+(global|official.*|.* listing)$/i, '')
    .replace(/^([a-z0-9-]{2,})\.(com|net|co|co\.uk|com\.au|in|ae|us|uk|shop|store)$/i, '$1');
  return squash(s);
}

/** Gives every listing from one store the same name, using the tidiest spelling found. */
export function unifyStoreNames<T extends { store: string }>(items: T[]): T[] {
  const spellings = new Map<string, Map<string, number>>();
  for (const { store } of items) {
    const names = spellings.get(storeKey(store)) ?? new Map<string, number>();
    names.set(store, (names.get(store) ?? 0) + 1);
    spellings.set(storeKey(store), names);
  }
  const untidy = (n: string) => Number(/\.[a-z]{2,}$/i.test(n)) + Number(n === n.toLowerCase()) + Number(/\s-\s/.test(n));
  const chosen = new Map<string, string>();
  for (const [key, names] of spellings) {
    chosen.set(key, [...names.entries()].sort((a, b) => untidy(a[0]) - untidy(b[0]) || b[1] - a[1])[0][0]);
  }
  return items.map((i) => {
    const name = chosen.get(storeKey(i.store)) ?? i.store;
    return name === i.store ? i : { ...i, store: name };
  });
}

/** "Amazon.com - Seller" -> "Amazon.com (seller)", "stockx.com" -> "StockX", trims long names. */
export function cleanStoreName(store: string): string {
  const s = store.replace(/\s+/g, ' ').trim();
  if (/^ebay - \S/i.test(s) && !/seller$/i.test(s)) return 'eBay';
  if (/\.|\s-\s/.test(s) || s === s.toLowerCase()) {
    const known = STORE_NAME_BY_KEY.get(storeKey(s));
    if (known) return known;
  }
  if (/^shop\s*-\s*shop app$/i.test(s)) return 'Shop app';
  const seller = s.match(/^(.*?)\s*-\s*Seller$/i);
  if (seller) return `${seller[1]} (seller)`;
  return s.length > 40 ? `${s.slice(0, 39)}…` : s;
}
