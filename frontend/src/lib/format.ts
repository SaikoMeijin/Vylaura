/**
 * Display formatting.
 *
 * Money arrives from the API as a STRING ("1836.00") and stays one. Nothing
 * here parses it into a number for arithmetic - the server owns every
 * calculation, and a float round-trip loses paise. These functions only ever
 * split and group the digits that were already there.
 */

const INR = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const INR_WHOLE = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 0,
});

/**
 * "1836.00" -> "Rs 1,836.00", grouped Indian-style (1,23,456 not 123,456).
 *
 * Number() is used only to reach Intl's grouping. It never feeds a
 * calculation, and paise survive because the fraction digits are pinned.
 */
export function formatMoney(amount: string | null | undefined): string {
  if (amount == null || amount === "") return "₹0.00";
  return `₹${INR.format(Number(amount))}`;
}

/** Same, but drops the paise. For headline KPI figures only, never a bill line. */
export function formatMoneyWhole(amount: string | null | undefined): string {
  if (amount == null || amount === "") return "₹0";
  return `₹${INR_WHOLE.format(Number(amount))}`;
}

/**
 * The API returns UTC ISO strings. The salon runs on IST, so every date the
 * user sees is converted explicitly - relying on the browser's timezone would
 * show a different day to an owner travelling abroad.
 */
const IST = "Asia/Kolkata";

export function formatDate(iso: string | Date | null | undefined): string {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

export function formatTime(iso: string | Date | null | undefined): string {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: IST,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

export function formatDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return "-";
  return `${formatDate(iso)}, ${formatTime(iso)}`;
}

/** "9876543210" -> "98765 43210". Display only; never send this to the API. */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "-";
  return phone.length === 10 ? `${phone.slice(0, 5)} ${phone.slice(5)}` : phone;
}

/**
 * Stops a phone entry growing past a real Indian mobile number.
 *
 * The billing screen deliberately does NOT pre-validate the format, because
 * the server normalises "+91 98765 43210", "098765 43210" and "9876543210" to
 * the same customer and pre-validating would reject two of those. But without
 * any ceiling a fast typist can run the field to thirteen-plus digits, and the
 * mistake only surfaces as a failed lookup after they press Search.
 *
 * So this caps the SUBSCRIBER digits at ten rather than capping the raw string
 * length, and allows exactly the prefixes normalizePhone() on the server
 * strips - mirroring its length gates, including the one that leaves a genuine
 * ten-digit number beginning "91" alone.
 *
 * Non-digits are preserved as typed: spaces, a leading "+" and brackets all
 * survive, so a pasted "+91 98765 43210" is untouched.
 */
export function capPhoneInput(raw: string): string {
  const digits = raw.replace(/\D/g, "");

  // Ten subscriber digits, plus whatever prefix the server would strip.
  let budget = 10;
  if (digits.startsWith("091")) budget = 13;
  else if (digits.startsWith("91")) budget = 12;
  else if (digits.startsWith("0")) budget = 11;

  if (digits.length <= budget) return raw;

  // Rebuild from the original so formatting characters are not eaten, keeping
  // only the first `budget` digits.
  let kept = 0;
  let out = "";
  for (const char of raw) {
    if (/\d/.test(char)) {
      if (kept === budget) break;
      kept += 1;
    }
    out += char;
  }
  return out;
}

/**
 * How long somebody has been a client, in the units people actually use.
 *
 * Months up to two years, then years, because "27 months" is a number you have
 * to convert in your head and "2 years" is one you do not. Under a month reads
 * as new rather than "0 months", which looks like missing data.
 */
export function tenureLabel(iso: string | Date | null | undefined): string {
  if (!iso) return "";
  const started = new Date(iso);
  if (Number.isNaN(started.getTime())) return "";

  const now = new Date();
  let months =
    (now.getFullYear() - started.getFullYear()) * 12 +
    (now.getMonth() - started.getMonth());
  // Not a full month until the day of the month has come round again.
  if (now.getDate() < started.getDate()) months -= 1;

  if (months < 1) return "New this month";
  if (months < 24) return months === 1 ? "1 month" : `${months} months`;

  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (rest === 0) return `${years} years`;
  return `${years} yr ${rest} mo`;
}
