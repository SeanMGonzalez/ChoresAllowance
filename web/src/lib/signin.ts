// Remembers, across sign-in, what the person on this device said they are and any
// invite link they opened:
//   ?kid=CODE    a kid's sign-in link
//   ?join=CODE   a partner (parent) invite
// and finishes Firebase email-link ("magic link") sign-ins.

import { isSignInWithEmailLink, sendSignInLinkToEmail, signInWithEmailLink } from "firebase/auth";
import { auth } from "../firebase";

const INVITE_KEY = "chores.kidInvite";
const PARENT_INVITE_KEY = "chores.parentInvite";
const ROLE_KEY = "chores.signInAs";
const EMAIL_KEY = "chores.emailForSignIn";

const startUrl = window.location.href;
const url = new URL(startUrl);
const kidCode = url.searchParams.get("kid");
if (kidCode) {
  localStorage.setItem(INVITE_KEY, kidCode.trim().toUpperCase());
  localStorage.setItem(ROLE_KEY, "kid");
}
const joinCode = url.searchParams.get("join");
if (joinCode) {
  localStorage.setItem(PARENT_INVITE_KEY, joinCode.trim().toUpperCase());
  localStorage.setItem(ROLE_KEY, "parent");
}
const linkEmail = url.searchParams.get("email");

/**
 * Resolves once any magic-link sign-in in the address bar is finished (or failed),
 * with an error message to show if it failed. Then tidies the address bar.
 */
export const emailLinkSignIn: Promise<string | null> = (async () => {
  if (!isSignInWithEmailLink(auth, startUrl)) return null;
  const email = linkEmail ?? localStorage.getItem(EMAIL_KEY) ?? window.prompt("Which email address did the link go to?") ?? "";
  try {
    await signInWithEmailLink(auth, email.trim(), startUrl);
    localStorage.removeItem(EMAIL_KEY);
    return null;
  } catch {
    return "That sign-in link has expired or was already used. Sign in again below.";
  } finally {
    window.history.replaceState(null, "", url.pathname);
  }
})();
if (!isSignInWithEmailLink(auth, startUrl) && (kidCode || joinCode || linkEmail)) window.history.replaceState(null, "", url.pathname + url.hash);

/**
 * Has Firebase email a sign-in link to this address. Opening it signs them in, then
 * joins them: as a parent (joinCode) or as a kid (kidCode).
 */
export async function sendMagicLink(email: string, joinCode?: string, forThisDevice = true, kidCode?: string) {
  const params = new URLSearchParams({ email, ...(joinCode ? { join: joinCode } : {}), ...(kidCode ? { kid: kidCode } : {}) });
  await sendSignInLinkToEmail(auth, email, { url: `${window.location.origin}/?${params}`, handleCodeInApp: true });
  if (forThisDevice) localStorage.setItem(EMAIL_KEY, email); // in case it's opened on this same device
}

export const pendingKidInvite = () => localStorage.getItem(INVITE_KEY);
export const clearKidInvite = () => localStorage.removeItem(INVITE_KEY);
export const pendingParentInvite = () => localStorage.getItem(PARENT_INVITE_KEY);
export const clearParentInvite = () => localStorage.removeItem(PARENT_INVITE_KEY);

export type SignInAs = "kid" | "parent";
export const signInAs = () => localStorage.getItem(ROLE_KEY) as SignInAs | null;
export const setSignInAs = (r: SignInAs) => localStorage.setItem(ROLE_KEY, r);

export const kidInviteUrl = (code: string) => `${window.location.origin}/?kid=${code}`;
export const parentInviteUrl = (code: string) => `${window.location.origin}/?join=${code}`;
