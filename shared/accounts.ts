// Kids sign in on their tablet with family code + username + PIN. Under the hood
// that maps onto a Firebase email/password account; no email is ever sent.

export const USERNAME_RE = /^[a-z0-9]{2,20}$/;
export const PIN_RE = /^[0-9]{4,8}$/;
export const FAMILY_CODE_RE = /^[A-Z2-9]{6}$/;

export function normalizeUsername(u: string): string {
  return u.trim().toLowerCase();
}

export function normalizeFamilyCode(c: string): string {
  return c.trim().toUpperCase();
}

export function kidEmail(username: string, familyCode: string): string {
  return `${normalizeUsername(username)}.${normalizeFamilyCode(familyCode).toLowerCase()}@kids.chores-allowance.app`;
}

/** Firebase needs 6+ character passwords; this lets kids use a 4-digit PIN. */
export function kidPassword(pin: string): string {
  return `kidpin:${pin.trim()}`;
}

// No 0/O/1/I to avoid confusion when typing.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function randomCode(length: number, rand: () => number = Math.random): string {
  let s = "";
  for (let i = 0; i < length; i++) s += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
  return s;
}
