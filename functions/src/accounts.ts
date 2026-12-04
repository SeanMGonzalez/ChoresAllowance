import { FieldValue } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  kidEmail,
  kidPassword,
  normalizeUsername,
  PIN_RE,
  randomCode,
  USERNAME_RE,
} from "../../shared/accounts.js";
import { todayIn } from "../../shared/dates.js";
import type { Family, Member, UserDoc, Weekday } from "../../shared/types.js";
import { syncFamilyPeriod } from "./sync.js";
import { auth, db, optNum, requireAuth, requireParent, str } from "./util.js";

const PARENT_COLORS = ["#4f46e5", "#0891b2"];

async function assertNoFamily(uid: string, email?: unknown) {
  const snap = await db.doc(`users/${uid}`).get();
  if (snap.exists) throw new HttpsError("already-exists", "You already belong to a family.");
  // A kid's linked Google account must not be able to set itself up as a parent.
  if (typeof email === "string" && email) {
    const link = await db.doc(`kidGoogleEmails/${email.toLowerCase()}`).get();
    if (link.exists) throw new HttpsError("failed-precondition", "This Google account is set up as a kid's account.");
  }
}

function validTimezone(tz: string): string {
  try {
    todayIn(tz);
    return tz;
  } catch {
    throw new HttpsError("invalid-argument", "Unknown timezone.");
  }
}

/** First parent creates the family. */
export const createFamily = onCall(async (req) => {
  const uid = requireAuth(req);
  await assertNoFamily(uid, req.auth?.token.email);
  const d = req.data ?? {};
  const familyName = str(d.familyName, "Family name", { max: 60 });
  const parentName = str(d.parentName, "Your name", { max: 40 });
  const timezone = validTimezone(str(d.timezone, "Timezone", { max: 60 }));
  const period = d.period === "month" ? "month" : "week";
  const weekStartsOn = (Number.isInteger(d.weekStartsOn) && d.weekStartsOn >= 0 && d.weekStartsOn <= 6 ? d.weekStartsOn : 1) as Weekday;
  const currency = typeof d.currency === "string" && /^[A-Z]{3}$/.test(d.currency) ? d.currency : "USD";

  const famRef = db.collection("families").doc();
  const memberRef = famRef.collection("members").doc();

  const familyCode = await db.runTransaction(async (tx) => {
    let code = "";
    for (let i = 0; i < 10; i++) {
      code = randomCode(6);
      const c = await tx.get(db.doc(`familyCodes/${code}`));
      if (!c.exists) break;
      code = "";
    }
    if (!code) throw new HttpsError("internal", "Could not create a family code, try again.");

    const family: Family = { name: familyName, familyCode: code, timezone, period, weekStartsOn, currency, targetPoints: 100 };
    const member: Omit<Member, "id"> = { name: parentName, role: "parent", uid, emoji: "🧑", color: PARENT_COLORS[0] };
    const user: UserDoc = { familyId: famRef.id, memberId: memberRef.id, role: "parent" };
    tx.set(db.doc(`familyCodes/${code}`), { familyId: famRef.id });
    tx.set(famRef, { ...family, createdAt: FieldValue.serverTimestamp() });
    tx.set(memberRef, member);
    tx.set(db.doc(`users/${uid}`), user);
    return code;
  });

  return { familyId: famRef.id, familyCode };
});

/** A parent creates a one-time code their partner uses to join. */
export const createParentInvite = onCall(async (req) => {
  const caller = await requireParent(req);
  const code = randomCode(8);
  const expiresAt = Date.now() + 48 * 3600 * 1000;
  await db.doc(`parentInvites/${code}`).set({ familyId: caller.familyId, expiresAt, createdBy: caller.memberId });
  return { code, expiresAt };
});

export const joinFamily = onCall(async (req) => {
  const uid = requireAuth(req);
  await assertNoFamily(uid, req.auth?.token.email);
  const code = str(req.data?.inviteCode, "Invite code", { min: 8, max: 8 }).toUpperCase();
  const name = str(req.data?.name, "Your name", { max: 40 });

  return db.runTransaction(async (tx) => {
    const invRef = db.doc(`parentInvites/${code}`);
    const inv = await tx.get(invRef);
    const data = inv.data();
    if (!inv.exists || !data || data.usedBy || data.expiresAt < Date.now()) {
      throw new HttpsError("not-found", "That invite code is invalid or expired. Ask for a new one.");
    }
    const familyId = data.familyId as string;
    const memberRef = db.collection(`families/${familyId}/members`).doc();
    const member: Omit<Member, "id"> = { name, role: "parent", uid, emoji: "🧑", color: PARENT_COLORS[1] };
    tx.set(memberRef, member);
    tx.set(db.doc(`users/${uid}`), { familyId, memberId: memberRef.id, role: "parent" } satisfies UserDoc);
    tx.update(invRef, { usedBy: uid, usedAt: Date.now() });
    return { familyId };
  });
});

export const createKid = onCall(async (req) => {
  const caller = await requireParent(req);
  const d = req.data ?? {};
  const name = str(d.name, "Name", { max: 40 });
  const username = normalizeUsername(str(d.username, "Username", { min: 2, max: 20 }));
  if (!USERNAME_RE.test(username)) throw new HttpsError("invalid-argument", "Username can only use letters and numbers.");
  const pin = str(d.pin, "PIN", { min: 4, max: 8 });
  if (!PIN_RE.test(pin)) throw new HttpsError("invalid-argument", "PIN must be 4-8 digits.");
  const allowance = optNum(d.allowance, "Allowance", 0, 10_000) ?? 0;
  const age = optNum(d.age, "Age", 2, 21);
  const emoji = typeof d.emoji === "string" && d.emoji.length <= 8 ? d.emoji : "🦖";
  const color = typeof d.color === "string" && /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : "#16a34a";

  const famSnap = await db.doc(`families/${caller.familyId}`).get();
  const family = famSnap.data() as Family;

  let user;
  try {
    user = await auth.createUser({ email: kidEmail(username, family.familyCode), password: kidPassword(pin), displayName: name });
  } catch (e: unknown) {
    if ((e as { code?: string }).code === "auth/email-already-exists") {
      throw new HttpsError("already-exists", "That username is already taken in your family.");
    }
    throw e;
  }

  const memberRef = db.collection(`families/${caller.familyId}/members`).doc();
  const member: Omit<Member, "id"> = { name, role: "kid", uid: user.uid, username, allowance, emoji, color, ...(age ? { age } : {}) };
  const batch = db.batch();
  batch.set(memberRef, member);
  batch.set(db.doc(`users/${user.uid}`), { familyId: caller.familyId, memberId: memberRef.id, role: "kid" } satisfies UserDoc);
  await batch.commit();
  return { memberId: memberRef.id };
});

async function getKid(familyId: string, memberId: unknown) {
  if (typeof memberId !== "string" || !memberId) throw new HttpsError("invalid-argument", "memberId is required.");
  const ref = db.doc(`families/${familyId}/members/${memberId}`);
  const snap = await ref.get();
  const kid = snap.data() as Member | undefined;
  if (!kid || kid.role !== "kid") throw new HttpsError("not-found", "Kid not found.");
  return { ref, kid };
}

export const setKidPin = onCall(async (req) => {
  const caller = await requireParent(req);
  const { kid } = await getKid(caller.familyId, req.data?.memberId);
  const pin = str(req.data?.pin, "PIN", { min: 4, max: 8 });
  if (!PIN_RE.test(pin)) throw new HttpsError("invalid-argument", "PIN must be 4-8 digits.");
  if (kid.uid) await auth.updateUser(kid.uid, { password: kidPassword(pin) });
  return { ok: true };
});

/** Removes a kid's login and future chores. Past periods stay for the record. */
export const removeKid = onCall(async (req) => {
  const caller = await requireParent(req);
  const { ref, kid } = await getKid(caller.familyId, req.data?.memberId);
  if (kid.uid) {
    await auth.deleteUser(kid.uid).catch(() => undefined);
    await db.doc(`users/${kid.uid}`).delete();
  }
  // Their own Google account stays theirs; we just unlink it from this family.
  if (kid.googleUid) await db.doc(`users/${kid.googleUid}`).delete();
  if (kid.googleEmail) await db.doc(`kidGoogleEmails/${kid.googleEmail}`).delete();
  await ref.delete();

  // Unassign from chores.
  const chores = await db.collection(`families/${caller.familyId}/chores`).where("assignedTo", "array-contains", ref.id).get();
  const batch = db.batch();
  chores.docs.forEach((c) => batch.update(c.ref, { assignedTo: FieldValue.arrayRemove(ref.id) }));
  await batch.commit();
  await syncFamilyPeriod(caller.familyId);
  return { ok: true };
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Parent links (or unlinks, with an empty email) a kid's own Google account, so the
 * kid can tap "Sign in with Google" on their tablet instead of typing a PIN.
 * kidGoogleEmails/{email} -> { familyId, memberId } is the lookup used at sign-in.
 */
export const setKidGoogleEmail = onCall(async (req) => {
  const caller = await requireParent(req);
  const { ref, kid } = await getKid(caller.familyId, req.data?.memberId);
  const raw = typeof req.data?.email === "string" ? req.data.email.trim().toLowerCase() : "";
  if (raw && !EMAIL_RE.test(raw)) throw new HttpsError("invalid-argument", "That doesn't look like an email address.");
  if (raw === (kid.googleEmail ?? "")) return { ok: true };

  await db.runTransaction(async (tx) => {
    if (raw) {
      const existing = await tx.get(db.doc(`kidGoogleEmails/${raw}`));
      if (existing.exists) throw new HttpsError("already-exists", "That Google account is already linked to a kid.");
      const parentUser = await auth.getUserByEmail(raw).catch(() => null);
      if (parentUser) {
        const u = await tx.get(db.doc(`users/${parentUser.uid}`));
        if (u.exists && u.data()?.role === "parent") throw new HttpsError("failed-precondition", "That Google account belongs to a parent.");
      }
    }
    if (kid.googleEmail) tx.delete(db.doc(`kidGoogleEmails/${kid.googleEmail}`));
    if (kid.googleUid) tx.delete(db.doc(`users/${kid.googleUid}`));
    if (raw) tx.set(db.doc(`kidGoogleEmails/${raw}`), { familyId: caller.familyId, memberId: ref.id });
    tx.update(ref, { googleEmail: raw ? raw : FieldValue.delete(), googleUid: FieldValue.delete() });
  });
  return { ok: true };
});

/**
 * Called by the app right after a Google sign-in for someone who isn't in a family
 * yet. If a parent linked this Google email to a kid, connect them.
 */
export const claimKidAccount = onCall(async (req) => {
  const uid = requireAuth(req);
  const token = req.auth!.token;
  const email = typeof token.email === "string" ? token.email.toLowerCase() : "";
  if (!email || token.email_verified !== true) return { linked: false };

  const existing = await db.doc(`users/${uid}`).get();
  if (existing.exists) return { linked: existing.data()?.role === "kid" };

  const link = await db.doc(`kidGoogleEmails/${email}`).get();
  if (!link.exists) return { linked: false };
  const { familyId, memberId } = link.data() as { familyId: string; memberId: string };
  const memberRef = db.doc(`families/${familyId}/members/${memberId}`);
  const member = await memberRef.get();
  if (!member.exists) return { linked: false };

  const batch = db.batch();
  batch.set(db.doc(`users/${uid}`), { familyId, memberId, role: "kid" } satisfies UserDoc);
  batch.update(memberRef, { googleUid: uid });
  await batch.commit();
  return { linked: true };
});
