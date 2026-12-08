/**
 * Searching the billing menu by NAME or by PRICE.
 *
 * The billing screen filters the catalogue it has already loaded, in the
 * browser, rather than asking the server on every keystroke - so the
 * price-matching the repositories do for the management screens does not
 * reach it, and this is the same rule implemented where the filtering
 * actually happens. The two must agree: typing 169 on the Services page and
 * on the billing screen has to return the same menu.
 *
 * ROUNDING IS THE POINT. Real menus carry prices like 168.60 and 169.49, and
 * nobody at a counter types the paise. A whole number matches everything that
 * ROUNDS to it. Typing the paise still works and then means exactly that.
 */

/** A bare number, optionally with up to two decimal places. */
const NUMERIC = /^\d{1,7}(\.\d{1,2})?$/;

/**
 * Whether a menu row matches the search box.
 *
 * `term` is expected already trimmed and lower-cased. A numeric term is
 * matched against the price as well as the name - ORed, never substituted, so
 * a service literally called "99" is still found by name.
 */
export function matchesNameOrPrice(
  name: string,
  price: string,
  term: string,
): boolean {
  if (!term) return true;
  if (name.toLowerCase().includes(term)) return true;
  if (!NUMERIC.test(term)) return false;

  const value = Number(price);
  if (!Number.isFinite(value)) return false;

  // With paise typed, the term means exactly that price. Compared in paise so
  // 169.1 and 169.10 are the same number and no float ever decides a match.
  if (term.includes(".")) {
    return Math.round(value * 100) === Math.round(Number(term) * 100);
  }

  return Math.round(value) === Number(term);
}
