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
import { ensureKidsHaveChores } from "./starter.js";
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

/** Joins a parent invite: this account becomes a parent in the inviting family. */
async function joinAsParent(uid: string, token: { [key: string]: unknown }, code: string, chosenName?: string) {
  const email = typeof token.email === "string" ? token.email.toLowerCase() : "";
  return db.runTransaction(async (tx) => {
    const invRef = db.doc(`parentInvites/${code}`);
    const inv = await tx.get(invRef);
    const data = inv.data();
    if (!inv.exists || !data || data.usedBy || data.expiresAt < Date.now()) {
      throw new HttpsError("not-found", "That invite is no longer valid. Ask your partner to send a new one.");
    }
    const userRef = db.doc(`users/${uid}`);
    const user = (await tx.get(userRef)).data() as UserDoc | undefined;
    const familyId = data.familyId as string;
    if (user) {
      if (user.familyId === familyId && user.role === "parent") return { familyId }; // already in
      throw new HttpsError("already-exists", "You already belong to a family.");
    }
    const emailRef = data.email ? db.doc(`parentEmailInvites/${data.email}`) : null;
    const emailInvite = emailRef ? (await tx.get(emailRef)).data() : undefined;
    const name = (chosenName?.trim() || (data.name as string | undefined) || googleFirstName(token, email || "parent")).slice(0, 40);
    const memberRef = db.collection(`families/${familyId}/members`).doc();
    const member: Omit<Member, "id"> = { name, role: "parent", uid, emoji: "🧑", color: PARENT_COLORS[1] };
    tx.set(memberRef, member);
    tx.set(userRef, { familyId, memberId: memberRef.id, role: "parent" } satisfies UserDoc);
    tx.update(invRef, { usedBy: uid, usedAt: Date.now() });
    if (emailRef && emailInvite?.code === code) tx.delete(emailRef);
    return { familyId };
  });
}

export const joinFamily = onCall(async (req) => {
  const uid = requireAuth(req);
  await assertNoFamily(uid, req.auth?.token.email);
  const code = str(req.data?.inviteCode, "Invite code", { min: 8, max: 8 }).toUpperCase();
  const name = typeof req.data?.name === "string" ? req.data.name.slice(0, 40) : undefined;
  return joinAsParent(uid, req.auth!.token, code, name);
});

/**
 * A parent invites their partner by email. The app then has Firebase email them a
 * sign-in link; clicking it signs them in and makes them a parent here. Signing in
 * any other way with that email (e.g. Google) also joins them.
 */
export const inviteParentByEmail = onCall(async (req) => {
  const caller = await requireParent(req);
  const email = typeof req.data?.email === "string" ? req.data.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email)) throw new HttpsError("invalid-argument", "That doesn't look like an email address.");
  const name = typeof req.data?.name === "string" && req.data.name.trim() ? req.data.name.trim().slice(0, 40) : undefined;
  if ((await db.doc(`kidGoogleEmails/${email}`).get()).exists) throw new HttpsError("failed-precondition", "That email is set up for a kid.");
  const person = await auth.getUserByEmail(email).catch(() => null);
  if (person && (await db.doc(`users/${person.uid}`).get()).exists) throw new HttpsError("already-exists", "That person is already in a family.");

  const emailRef = db.doc(`parentEmailInvites/${email}`);
  const old = (await emailRef.get()).data();
  const code = randomCode(8);
  const batch = db.batch();
  if (old?.code) batch.delete(db.doc(`parentInvites/${old.code}`)); // a new invite replaces the old one
  batch.set(db.doc(`parentInvites/${code}`), {
    familyId: caller.familyId, email, ...(name ? { name } : {}), expiresAt: Date.now() + 14 * 24 * 3600 * 1000, createdBy: caller.memberId, createdAt: Date.now(),
  });
  batch.set(emailRef, { familyId: caller.familyId, code });
  await batch.commit();
  return { code };
});

/** Before signing in: which family the partner invite is for. */
export const peekParentInvite = onCall(async (req) => {
  const code = typeof req.data?.code === "string" ? req.data.code.trim().toUpperCase() : "";
  if (!/^[A-Z2-9]{8}$/.test(code)) return { valid: false };
  const inv = (await db.doc(`parentInvites/${code}`).get()).data();
  if (!inv || inv.usedBy || inv.expiresAt < Date.now()) return { valid: false };
  const [fam, by] = await Promise.all([
    db.doc(`families/${inv.familyId}`).get(),
    inv.createdBy ? db.doc(`families/${inv.familyId}/members/${inv.createdBy}`).get() : Promise.resolve(null),
  ]);
  if (!fam.exists) return { valid: false };
  return { valid: true, familyName: fam.data()?.name as string, invitedBy: (by?.data()?.name as string | undefined) ?? null, email: (inv.email as string | undefined) ?? null };
});

export const cancelParentInvite = onCall(async (req) => {
  const caller = await requireParent(req);
  const code = typeof req.data?.code === "string" ? req.data.code.trim().toUpperCase() : "";
  const inv = (await db.doc(`parentInvites/${code}`).get()).data();
  if (!inv || inv.familyId !== caller.familyId) return { ok: true };
  const batch = db.batch();
  batch.delete(db.doc(`parentInvites/${code}`));
  if (inv.email) {
    const e = (await db.doc(`parentEmailInvites/${inv.email}`).get()).data();
    if (e?.code === code) batch.delete(db.doc(`parentEmailInvites/${inv.email}`));
  }
  await batch.commit();
  return { ok: true };
});

/** Makes the backup name + PIN login for a kid. Returns the Firebase account's uid. */
async function createPinLogin(familyCode: string, username: string, pin: string, name: string): Promise<string> {
  if (!USERNAME_RE.test(username)) throw new HttpsError("invalid-argument", "Username can only use letters and numbers (2-20).");
  if (!PIN_RE.test(pin)) throw new HttpsError("invalid-argument", "PIN must be 4-8 digits.");
  try {
    const user = await auth.createUser({ email: kidEmail(username, familyCode), password: kidPassword(pin), displayName: name });
    return user.uid;
  } catch (e: unknown) {
    if ((e as { code?: string }).code === "auth/email-already-exists") {
      throw new HttpsError("already-exists", "That username is already taken in your family.");
    }
    throw e;
  }
}

function kidLooks(d: Record<string, unknown>) {
  return {
    emoji: typeof d.emoji === "string" && d.emoji.length <= 8 ? d.emoji : "🦖",
    color: typeof d.color === "string" && /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : "#16a34a",
  };
}

/** Adds a kid. Name + allowance is enough; a name + PIN login is optional (Google sign-in is the usual way). */
export const createKid = onCall(async (req) => {
  const caller = await requireParent(req);
  const d = req.data ?? {};
  const name = str(d.name, "Name", { max: 40 });
  const pin = typeof d.pin === "string" ? d.pin.trim() : "";
  const allowance = optNum(d.allowance, "Allowance", 0, 10_000) ?? 0;
  const age = optNum(d.age, "Age", 2, 21);

  let username: string | undefined;
  let uid: string | undefined;
  if (pin) {
    const famSnap = await db.doc(`families/${caller.familyId}`).get();
    username = normalizeUsername(typeof d.username === "string" && d.username.trim() ? d.username : name).replace(/[^a-z0-9]/g, "");
    uid = await createPinLogin((famSnap.data() as Family).familyCode, username, pin, name);
  }

  const memberRef = db.collection(`families/${caller.familyId}/members`).doc();
  const member: Omit<Member, "id"> = {
    name, role: "kid", allowance, ...kidLooks(d),
    ...(uid ? { uid, username } : {}),
    ...(age ? { age } : {}),
  };
  const batch = db.batch();
  batch.set(memberRef, member);
  if (uid) batch.set(db.doc(`users/${uid}`), { familyId: caller.familyId, memberId: memberRef.id, role: "kid" } satisfies UserDoc);
  await batch.commit();
  await giveStarterChores(caller.familyId, memberRef.id);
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
  if (kid.uid) {
    await auth.updateUser(kid.uid, { password: kidPassword(pin) });
    return { ok: true, username: kid.username };
  }
  const { ref } = await getKid(caller.familyId, req.data?.memberId);
  const fam = (await db.doc(`families/${caller.familyId}`).get()).data() as Family;
  const username = normalizeUsername(typeof req.data?.username === "string" && req.data.username.trim() ? req.data.username : kid.name).replace(/[^a-z0-9]/g, "");
  const uid = await createPinLogin(fam.familyCode, username, pin, kid.name);
  const batch = db.batch();
  batch.update(ref, { uid, username });
  batch.set(db.doc(`users/${uid}`), { familyId: caller.familyId, memberId: ref.id, role: "kid" } satisfies UserDoc);
  await batch.commit();
  return { ok: true, username };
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

  // Invited as a parent by email.
  const parentInvite = (await db.doc(`parentEmailInvites/${email}`).get()).data();
  if (parentInvite?.code) {
    await joinAsParent(uid, token, parentInvite.code);
    return { linked: true, role: "parent" };
  }

  const link = await db.doc(`kidGoogleEmails/${email}`).get();
  if (!link.exists) return { linked: false };
  const { familyId, memberId, inviteCode } = link.data() as { familyId: string; memberId?: string; inviteCode?: string };
  if (!memberId) {
    // Invited by email: join as a new kid.
    if (!inviteCode) return { linked: false };
    await redeemInvite(uid, email, token, inviteCode);
    return { linked: true };
  }
  const memberRef = db.doc(`families/${familyId}/members/${memberId}`);
  const member = await memberRef.get();
  if (!member.exists) return { linked: false };

  const batch = db.batch();
  batch.set(db.doc(`users/${uid}`), { familyId, memberId, role: "kid" } satisfies UserDoc);
  batch.update(memberRef, { googleUid: uid });
  await batch.commit();
  return { linked: true };
});

const KID_INVITE_DAYS = 7;
const KID_INVITE_RE = /^[A-Z2-9]{10}$/;

/**
 * A parent makes a sign-in link for one kid. The kid opens it on their tablet and
 * signs in with Google; that Google account is then joined to this family as that
 * kid. The kid never chooses a family or sees any family settings.
 */
export const createKidInvite = onCall(async (req) => {
  const caller = await requireParent(req);
  const { ref } = await getKid(caller.familyId, req.data?.memberId);
  const code = randomCode(10);
  const expiresAt = Date.now() + KID_INVITE_DAYS * 24 * 3600 * 1000;
  await db.doc(`kidInvites/${code}`).set({ familyId: caller.familyId, memberId: ref.id, expiresAt, createdBy: caller.memberId });
  return { code, expiresAt };
});

function kidInviteCode(v: unknown): string {
  const code = typeof v === "string" ? v.trim().toUpperCase() : "";
  if (!KID_INVITE_RE.test(code)) throw new HttpsError("not-found", "This sign-in link isn't valid. Ask your parent for a new one.");
  return code;
}

/** Before signing in, shows the kid whose link this is ("Hi Sam!"). No sign-in needed. */
export const peekKidInvite = onCall(async (req) => {
  const code = kidInviteCode(req.data?.code);
  const inv = (await db.doc(`kidInvites/${code}`).get()).data();
  if (!inv || inv.usedBy || inv.expiresAt < Date.now()) return { valid: false };
  const fam = await db.doc(`families/${inv.familyId}`).get();
  if (!fam.exists) return { valid: false };
  const familyName = fam.data()?.name as string;
  if (!inv.memberId) return { valid: true, familyName }; // email invite: the kid is named from their Google account
  const kid = await db.doc(`families/${inv.familyId}/members/${inv.memberId}`).get();
  if (!kid.exists) return { valid: false };
  return { valid: true, kidName: kid.data()?.name as string, familyName };
});

/** First name from the Google account, else the start of the email address. */
function googleFirstName(token: { [key: string]: unknown }, email: string): string {
  const fromName = typeof token.name === "string" ? token.name.trim().split(/\s+/)[0] : "";
  const raw = fromName || email.split("@")[0].replace(/[._\d]+/g, " ").trim().split(" ")[0] || "Kid";
  return (raw.charAt(0).toUpperCase() + raw.slice(1)).slice(0, 40);
}

/** What a new kid's allowance starts at: the same as the other kids, else 10. Parents can change it. */
async function defaultAllowance(familyId: string): Promise<number> {
  const kids = await db.collection(`families/${familyId}/members`).where("role", "==", "kid").get();
  const amounts = kids.docs.map((d) => (d.data() as Member).allowance ?? 0).filter((a) => a > 0);
  return amounts.length ? Math.max(...amounts) : 10;
}

/** A new kid gets chores right away (see starter.ts), then this period's chores are made. */
export async function giveStarterChores(familyId: string, _kidId: string) {
  await ensureKidsHaveChores(familyId);
  await syncFamilyPeriod(familyId);
}

/**
 * Uses a sign-in link (or an email invite) for this Google account. A link for a kid the
 * parent already added joins that kid; an email invite makes a new kid named from the
 * Google account. Returns the new kid's id when one was created.
 */
async function redeemInvite(uid: string, email: string, token: { [key: string]: unknown }, code: string): Promise<string | null> {
  const invRef = db.doc(`kidInvites/${code}`);
  const pre = (await invRef.get()).data();
  const familyId = pre?.familyId as string | undefined;
  const allowance = familyId && !pre?.memberId ? await defaultAllowance(familyId) : 0;

  const created = await db.runTransaction(async (tx) => {
    const inv = (await tx.get(invRef)).data();
    if (!inv) throw new HttpsError("not-found", "This sign-in link isn't valid. Ask your parent for a new one.");
    const familyId = inv.familyId as string;
    const memberRef = inv.memberId
      ? db.doc(`families/${familyId}/members/${inv.memberId}`)
      : db.collection(`families/${familyId}/members`).doc();
    const memberId = memberRef.id;
    const userRef = db.doc(`users/${uid}`);
    const emailRef = db.doc(`kidGoogleEmails/${email}`);
    const invitedRef = inv.email && inv.email !== email ? db.doc(`kidGoogleEmails/${inv.email}`) : null;
    const [userSnap, memberSnap, emailSnap, invitedSnap] = await Promise.all([
      tx.get(userRef), tx.get(memberRef), tx.get(emailRef), invitedRef ? tx.get(invitedRef) : Promise.resolve(null),
    ]);

    const user = userSnap.data() as UserDoc | undefined;
    if (user) {
      if (user.familyId === familyId && (!inv.memberId || user.memberId === memberId)) return null; // already done
      throw new HttpsError("already-exists", `${email} already belongs to a family. Sign out and sign in with your own Google account.`);
    }
    if (inv.usedBy || inv.expiresAt < Date.now()) {
      throw new HttpsError("deadline-exceeded", "This sign-in link was already used or has expired. Ask your parent for a new one.");
    }
    const emailLink = emailSnap.data();
    if (emailLink && emailLink.memberId && emailLink.memberId !== memberId) {
      throw new HttpsError("already-exists", `${email} is already set up for another kid.`);
    }

    if (inv.memberId) {
      const kid = memberSnap.data() as Member | undefined;
      if (!kid || kid.role !== "kid") throw new HttpsError("not-found", "This sign-in link isn't valid any more. Ask your parent for a new one.");
      // Replace any Google account this kid was linked to before.
      if (kid.googleEmail && kid.googleEmail !== email) tx.delete(db.doc(`kidGoogleEmails/${kid.googleEmail}`));
      if (kid.googleUid && kid.googleUid !== uid) tx.delete(db.doc(`users/${kid.googleUid}`));
      tx.update(memberRef, { googleEmail: email, googleUid: uid });
    } else {
      const member: Omit<Member, "id"> = {
        name: googleFirstName(token, email), role: "kid", allowance, emoji: pick(EMOJIS, memberId), color: pick(COLORS, memberId),
        googleEmail: email, googleUid: uid,
      };
      tx.set(memberRef, member);
    }
    // The invite was for a different address than the one they signed in with: drop it.
    if (invitedRef && invitedSnap?.data()?.inviteCode === code) tx.delete(invitedRef);
    tx.set(emailRef, { familyId, memberId });
    tx.set(userRef, { familyId, memberId, role: "kid" } satisfies UserDoc);
    tx.update(invRef, { usedBy: uid, usedAt: Date.now() });
    return inv.memberId ? null : { familyId, memberId };
  });
  if (created) await giveStarterChores(created.familyId, created.memberId);
  return created?.memberId ?? null;
}

const EMOJIS = ["🦖", "🦊", "🐼", "🐯", "🦁", "🐸", "🐙", "🦄", "🐶", "🐱", "🚀", "⚽"];
const COLORS = ["#16a34a", "#2563eb", "#dc2626", "#9333ea", "#ea580c", "#0891b2", "#db2777", "#ca8a04"];
const pick = <T,>(list: T[], seed: string) => list[[...seed].reduce((a, ch) => a + ch.charCodeAt(0), 0) % list.length];

/** The kid, signed in with Google, uses the link: their account becomes that kid in the family. */
export const redeemKidInvite = onCall(async (req) => {
  const uid = requireAuth(req);
  const token = req.auth!.token;
  const email = typeof token.email === "string" && token.email_verified === true ? token.email.toLowerCase() : "";
  if (!email) throw new HttpsError("failed-precondition", "Sign in with your Google account to use this link.");
  await redeemInvite(uid, email, token, kidInviteCode(req.data?.code));
  return { ok: true };
});

/**
 * A parent invites a kid by Gmail address alone. The kid then either opens the emailed
 * link or just signs in with that Gmail; either way they join as a new kid, named from
 * their Google account. Nothing else to fill in.
 */
export const inviteKidByEmail = onCall(async (req) => {
  const caller = await requireParent(req);
  const email = typeof req.data?.email === "string" ? req.data.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email)) throw new HttpsError("invalid-argument", "That doesn't look like an email address.");
  const emailRef = db.doc(`kidGoogleEmails/${email}`);
  const existing = (await emailRef.get()).data();
  if (existing?.memberId) throw new HttpsError("already-exists", "That Google account is already set up for a kid.");
  const person = await auth.getUserByEmail(email).catch(() => null);
  if (person && (await db.doc(`users/${person.uid}`).get()).data()?.role === "parent") {
    throw new HttpsError("failed-precondition", "That Google account belongs to a parent.");
  }
  const code = randomCode(10);
  const batch = db.batch();
  if (existing?.inviteCode) batch.delete(db.doc(`kidInvites/${existing.inviteCode}`)); // re-invite replaces the old link
  batch.set(db.doc(`kidInvites/${code}`), {
    familyId: caller.familyId, email, expiresAt: Date.now() + 30 * 24 * 3600 * 1000, createdBy: caller.memberId, createdAt: Date.now(),
  });
  batch.set(emailRef, { familyId: caller.familyId, inviteCode: code });
  await batch.commit();
  return { code };
});

export const cancelKidInvite = onCall(async (req) => {
  const caller = await requireParent(req);
  const code = kidInviteCode(req.data?.code);
  const inv = (await db.doc(`kidInvites/${code}`).get()).data();
  if (!inv || inv.familyId !== caller.familyId) return { ok: true };
  const batch = db.batch();
  batch.delete(db.doc(`kidInvites/${code}`));
  if (inv.email) {
    const link = (await db.doc(`kidGoogleEmails/${inv.email}`).get()).data();
    if (link?.inviteCode === code) batch.delete(db.doc(`kidGoogleEmails/${inv.email}`));
  }
  await batch.commit();
  return { ok: true };
});

/**
 * A kid signed in with Google, not in a family yet, asks to join by typing a parent's
 * email. The parent sees the request in their app and approves or declines it.
 * The answer is the same whether or not that email is a parent's, so it can't be
 * used to look people up.
 */
export const requestToJoin = onCall(async (req) => {
  const uid = requireAuth(req);
  const token = req.auth!.token;
  const email = typeof token.email === "string" && token.email_verified === true ? token.email.toLowerCase() : "";
  if (!email) throw new HttpsError("failed-precondition", "Sign in with your Google account first.");
  const name = typeof req.data?.name === "string" && req.data.name.trim() ? req.data.name.trim().slice(0, 40) : googleFirstName(token, email);
  const parentEmail = str(req.data?.parentEmail, "Your parent's email", { max: 200 }).toLowerCase();
  if (!EMAIL_RE.test(parentEmail)) throw new HttpsError("invalid-argument", "That doesn't look like an email address.");
  if ((await db.doc(`users/${uid}`).get()).exists) throw new HttpsError("already-exists", "You're already in a family.");

  const parent = await auth.getUserByEmail(parentEmail).catch(() => null);
  const parentDoc = parent ? (await db.doc(`users/${parent.uid}`).get()).data() as UserDoc | undefined : undefined;
  if (parentDoc?.role === "parent") {
    await db.doc(`families/${parentDoc.familyId}/joinRequests/${uid}`).set({ uid, email, name, at: Date.now() });
  }
  return { ok: true };
});

/**
 * A parent approves a join request: the kid joins with their Google account, either
 * as a new kid or (memberId) as a kid the parent already added.
 */
export const approveJoinRequest = onCall(async (req) => {
  const caller = await requireParent(req);
  const d = req.data ?? {};
  const uid = str(d.uid, "Request", { max: 128 });
  const existing = typeof d.memberId === "string" && d.memberId ? await getKid(caller.familyId, d.memberId) : null;
  const allowance = optNum(d.allowance, "Allowance", 0, 10_000) ?? (await defaultAllowance(caller.familyId));
  const age = optNum(d.age, "Age", 2, 21);
  const reqRef = db.doc(`families/${caller.familyId}/joinRequests/${uid}`);
  const memberRef = existing?.ref ?? db.collection(`families/${caller.familyId}/members`).doc();

  await db.runTransaction(async (tx) => {
    const request = (await tx.get(reqRef)).data() as { email: string; name: string } | undefined;
    if (!request) throw new HttpsError("not-found", "That request is gone. Ask them to send it again.");
    const emailRef = db.doc(`kidGoogleEmails/${request.email}`);
    const [userSnap, emailSnap] = await Promise.all([tx.get(db.doc(`users/${uid}`)), tx.get(emailRef)]);
    if (userSnap.exists || emailSnap.exists) {
      tx.delete(reqRef);
      throw new HttpsError("already-exists", `${request.email} is already in a family.`);
    }
    if (existing) {
      // Replace any Google account this kid was linked to before.
      const old = existing.kid;
      if (old.googleEmail && old.googleEmail !== request.email) tx.delete(db.doc(`kidGoogleEmails/${old.googleEmail}`));
      if (old.googleUid && old.googleUid !== uid) tx.delete(db.doc(`users/${old.googleUid}`));
      tx.update(memberRef, { googleEmail: request.email, googleUid: uid });
    } else {
      const name = typeof d.name === "string" && d.name.trim() ? d.name.trim().slice(0, 40) : request.name;
      const looks = d.emoji ? kidLooks(d) : { emoji: pick(EMOJIS, memberRef.id), color: pick(COLORS, memberRef.id) };
      const member: Omit<Member, "id"> = {
        name, role: "kid", allowance, ...looks, googleEmail: request.email, googleUid: uid, ...(age ? { age } : {}),
      };
      tx.set(memberRef, member);
    }
    tx.set(emailRef, { familyId: caller.familyId, memberId: memberRef.id });
    tx.set(db.doc(`users/${uid}`), { familyId: caller.familyId, memberId: memberRef.id, role: "kid" } satisfies UserDoc);
    tx.delete(reqRef);
  });
  if (existing) await syncFamilyPeriod(caller.familyId);
  else await giveStarterChores(caller.familyId, memberRef.id);
  return { memberId: memberRef.id };
});

export const declineJoinRequest = onCall(async (req) => {
  const caller = await requireParent(req);
  const uid = str(req.data?.uid, "Request", { max: 128 });
  await db.doc(`families/${caller.familyId}/joinRequests/${uid}`).delete();
  return { ok: true };
});
