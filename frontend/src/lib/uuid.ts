/**
 * A v4 UUID, in every browser context this app runs in.
 *
 * `crypto.randomUUID` exists ONLY in a secure context - HTTPS, or localhost.
 * Production is HTTPS and a developer's own machine is localhost, so it is
 * there for both. It is NOT there when the app is opened over a plain http
 * hostname or LAN address, which is exactly what testing on a real phone
 * means, and the billing screen crashed outright on `crypto.randomUUID is not
 * a function` the moment a basket got its first line.
 *
 * The fallback is `crypto.getRandomValues`, which has no secure-context
 * requirement, with the version and variant bits set by hand. Same 122 bits of
 * randomness as the native call.
 *
 * Math.random is deliberately NOT a fallback. These values are idempotency
 * keys: a collision bills a customer's basket against someone else's request,
 * and Math.random is neither uniform enough nor independent across tabs to be
 * trusted with that.
 */
export function uuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  /* Version 4, and the RFC 4122 variant. */
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}
