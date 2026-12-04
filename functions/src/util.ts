import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import type { UserDoc } from "../../shared/types.js";

initializeApp();

export const db = getFirestore();
export const auth = getAuth();
export const storage = getStorage();

export interface Caller extends UserDoc {
  uid: string;
}

export function requireAuth(req: CallableRequest): string {
  if (!req.auth) throw new HttpsError("unauthenticated", "Please sign in first.");
  return req.auth.uid;
}

export async function getCaller(req: CallableRequest): Promise<Caller> {
  const uid = requireAuth(req);
  const snap = await db.doc(`users/${uid}`).get();
  if (!snap.exists) throw new HttpsError("failed-precondition", "You're not part of a family yet.");
  return { uid, ...(snap.data() as UserDoc) };
}

export async function requireParent(req: CallableRequest): Promise<Caller> {
  const caller = await getCaller(req);
  if (caller.role !== "parent") throw new HttpsError("permission-denied", "Only parents can do that.");
  return caller;
}

export function str(v: unknown, field: string, { min = 1, max = 200 } = {}): string {
  if (typeof v !== "string") throw new HttpsError("invalid-argument", `${field} is required.`);
  const s = v.trim();
  if (s.length < min || s.length > max) {
    throw new HttpsError("invalid-argument", `${field} must be ${min}-${max} characters.`);
  }
  return s;
}

export function optNum(v: unknown, field: string, min: number, max: number): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new HttpsError("invalid-argument", `${field} must be between ${min} and ${max}.`);
  }
  return n;
}
