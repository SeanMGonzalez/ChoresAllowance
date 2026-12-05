import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { connectStorageEmulator, getStorage } from "firebase/storage";

const env = import.meta.env;

export const firebaseConfigured = Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID);

const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY || "missing",
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID || "demo-chores",
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
});

export const auth = getAuth(app);
// Offline cache so the tablet still shows chores on flaky Wi-Fi.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
export const storage = getStorage(app);
export const functions = getFunctions(app, "us-central1");

if (env.VITE_USE_EMULATORS === "true") {
  const host = location.hostname;
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectStorageEmulator(storage, host, 9199);
  connectFunctionsEmulator(functions, host, 5001);
}

function call<Req, Res>(name: string) {
  const fn = httpsCallable<Req, Res>(functions, name);
  return async (data: Req): Promise<Res> => (await fn(data)).data;
}

export const api = {
  createFamily: call<
    { familyName: string; parentName: string; timezone: string; period: string; weekStartsOn: number; currency: string },
    { familyId: string; familyCode: string }
  >("createFamily"),
  joinFamily: call<{ inviteCode: string; name?: string }, { familyId: string }>("joinFamily"),
  inviteParentByEmail: call<{ email: string; name?: string }, { code: string }>("inviteParentByEmail"),
  peekParentInvite: call<{ code: string }, { valid: boolean; familyName?: string; invitedBy?: string | null; email?: string | null }>("peekParentInvite"),
  cancelParentInvite: call<{ code: string }, { ok: boolean }>("cancelParentInvite"),
  createParentInvite: call<Record<string, never>, { code: string; expiresAt: number }>("createParentInvite"),
  createKid: call<
    { name: string; username?: string; pin?: string; allowance: number; age?: number; emoji: string; color: string },
    { memberId: string }
  >("createKid"),
  setKidPin: call<{ memberId: string; pin: string; username?: string }, { ok: boolean; username?: string }>("setKidPin"),
  setKidGoogleEmail: call<{ memberId: string; email: string }, { ok: boolean }>("setKidGoogleEmail"),
  claimKidAccount: call<Record<string, never>, { linked: boolean; role?: string }>("claimKidAccount"),
  createKidInvite: call<{ memberId: string }, { code: string; expiresAt: number }>("createKidInvite"),
  peekKidInvite: call<{ code: string }, { valid: boolean; kidName?: string; familyName?: string }>("peekKidInvite"),
  redeemKidInvite: call<{ code: string }, { ok: boolean }>("redeemKidInvite"),
  requestToJoin: call<{ name?: string; parentEmail: string }, { ok: boolean }>("requestToJoin"),
  approveJoinRequest: call<{ uid: string; memberId?: string }, { memberId: string }>("approveJoinRequest"),
  inviteKidByEmail: call<{ email: string }, { code: string }>("inviteKidByEmail"),
  cancelKidInvite: call<{ code: string }, { ok: boolean }>("cancelKidInvite"),
  declineJoinRequest: call<{ uid: string }, { ok: boolean }>("declineJoinRequest"),
  removeKid: call<{ memberId: string }, { ok: boolean }>("removeKid"),
  syncPeriod: call<Record<string, never>, { periodKey: string; created: number; removed: number; updated: number }>("syncPeriod"),
  /** Omit message to have the helper start the conversation (the 🤖 button). */
  askAboutChore: call<{ instanceId: string; message?: string; voice?: boolean }, { reply: string; messageId: string | null; audio: string | null }>("askAboutChore"),
  speakMessage: call<{ instanceId: string; messageId: string }, { audio: string | null }>("speakMessage"),
};

export function errorMessage(e: unknown): string {
  if (e && typeof e === "object" && "message" in e) {
    const msg = String((e as { message: string }).message);
    // Make Firebase auth errors friendlier.
    if (msg.includes("auth/invalid-credential") || msg.includes("auth/wrong-password") || msg.includes("auth/user-not-found")) {
      return "That name, code or PIN doesn't match. Try again!";
    }
    if (msg.includes("auth/too-many-requests")) return "Too many tries. Wait a few minutes and try again.";
    if (msg.includes("auth/popup-closed-by-user")) return "Sign-in was cancelled.";
    if (msg.includes("auth/operation-not-allowed")) {
      return "Email sign-in links aren't switched on for this app yet. A parent needs to turn on Firebase console → Authentication → Sign-in method → Email/Password → Email link (passwordless sign-in). Until then, sign in with Google.";
    }
    if (msg.includes("auth/invalid-email")) return "That doesn't look like an email address.";
    if (msg.includes("auth/quota-exceeded")) return "Too many sign-in emails today. Try again tomorrow, or sign in with Google.";
    return msg.replace(/^Firebase: /, "").replace(/\s*\[\d+\]$/, "");
  }
  return String(e);
}
