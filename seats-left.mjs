/* "Last few seats" on price_step sessions (assets/ma.js). The public-sessions function answers
   GET ?id=<session id> with { session: { seats_left, ... } }. Returns the seats left when it is a
   whole number from 1 to 5, else null: a missing field, 0, more than 5 or a bad answer all hide the line. */
export const FEW_SEATS = 5;

export function seatsLeftFrom(j) {
  const n = j && j.session ? j.session.seats_left : undefined;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= FEW_SEATS ? n : null;
}

export function seatsFewText(n) {
  return n === null ? '' : `Last few seats · only ${n} left`;
}
