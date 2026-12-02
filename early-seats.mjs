/* Seat-based early bird on the session page (assets/ma.js). The public-sessions function answers
   GET ?id=<session id> with { session: { price, pair_price, early_seats, early_seats_left, seats_left, ... } }
   (CRM docs/early-seats.md). The static page shows the listed price; these helpers turn the answer into what
   the page shows, and every one of them answers null / the listed price for anything it cannot confirm. */

const num = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/* The confirmed state, or null when the answer cannot be trusted (the page keeps its listed prices).
   price / pair_price are what is charged now; left is the early seats left (0 when none or unknown). */
export function earlyFrom(j) {
  const s = j && j.session;
  if (!s || !num(s.price) || s.price <= 0) return null;
  const left = Number.isInteger(s.early_seats_left) && s.early_seats_left > 0 ? s.early_seats_left : 0;
  return {
    price: s.price,
    pair: num(s.pair_price) && s.pair_price > 0 ? s.pair_price : null,
    left,
    seatsLeft: Number.isInteger(s.seats_left) ? s.seats_left : null,
  };
}

/* "Only 3 early bird seats left" / "1 early bird seat left"; '' (hidden) for 0, null or anything else. */
export function earlySeatsText(n) {
  if (!Number.isInteger(n) || n < 1) return '';
  return n === 1 ? '1 early bird seat left' : `Only ${n} early bird seats left`;
}

/* What the booking form totals. tiers = { early, earlyPair, price, pair } (RM, from the page's own data) and
   left = early seats left. The first `left` people pay the early tier, the rest the listed tier; on a pair
   ticket every two people in a tier pay that tier's pair price and a leftover person its single price
   (create-checkout does the same, so the total matches Stripe). Single seats are per person. */
export function formTotal(ticket, qty, left, tiers) {
  const q = Math.max(1, Math.floor(qty) || 1);
  const isPair = ticket === 'pair';
  const people = isPair ? q * 2 : q;
  const e = Math.min(Math.max(0, left || 0), people);
  if (!isPair) return e * tiers.early + (people - e) * tiers.price;
  const tier = (n, one, two) => Math.floor(n / 2) * two + (n % 2) * one;
  return tier(e, tiers.early, tiers.earlyPair) + tier(people - e, tiers.price, tiers.pair);
}

/* Event.offers while seats are left: the early Offer (no priceValidUntil, it ends by seats), then the listed
   price as a second Offer. Otherwise a single Offer at the price charged now. Availability follows seats_left. */
export function offersFor(state, listedPrice, url) {
  const avail = state.seatsLeft === 0 ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock';
  const offer = (name, price) => ({ '@type': 'Offer', name, price, priceCurrency: 'MYR', url, availability: avail });
  if (state.left > 0 && listedPrice > state.price) return [offer('Early bird', state.price), offer('Regular price', listedPrice)];
  return { '@type': 'Offer', price: state.price, priceCurrency: 'MYR', url, availability: avail };
}

const rm = (n) => 'RM' + n.toLocaleString('en-MY');

/* The price line. Seats left: the early price with "First N people", the listed price crossed out. A split pair
   (one early seat left, so the pair is one early + one listed seat) says so. No early seats left: the price
   charged now. `list` = { price, pair, pairWord, first } from the page's static line. */
export function priceLineHtml(state, list) {
  const pairWord = list.pairWord || 'pair';
  const has = state.pair !== null;
  if (state.left > 0 && list.price > state.price) {
    let pair = '';
    if (has) {
      const note = state.left === 1 ? ' (1 early bird seat + 1 regular)' : ' early bird';
      const was = state.pair < list.pair ? ` · <s>${rm(list.pair)}</s> regular` : '';
      pair = ` <small>per person · ${pairWord} ${rm(state.pair)}${note}${was}</small>`;
    }
    return `${rm(state.price)} early bird · ${list.first} · <s>${rm(list.price)}</s> regular${pair}`;
  }
  const save = has && 2 * state.price > state.pair ? ` (save ${rm(2 * state.price - state.pair)})` : '';
  const pair = has ? ` <small>per person · ${pairWord} ${rm(state.pair)}${save}</small>` : '';
  return `${rm(state.price)}${pair}`;
}
