// Every kid should have chores to do. When a kid has none (just joined, or joined
// before any chores were set up), give them some, once:
// - no chores in the family at all: create the common starter chores for every kid;
// - otherwise: the chores the other kids all share, or, failing that, every chore.
// The member's starterChoresGiven flag stops this from undoing a parent who later
// deliberately unassigns everything.

import { FieldValue } from "firebase-admin/firestore";
import { CHORE_CATALOG, STARTER_CHORE_TITLES } from "../../shared/catalog.js";
import type { Chore, Member } from "../../shared/types.js";
import { db } from "./util.js";

export async function ensureKidsHaveChores(familyId: string): Promise<number> {
  const famRef = db.doc(`families/${familyId}`);
  const [fam, memberSnap, choreSnap] = await Promise.all([
    famRef.get(),
    db.collection(`families/${familyId}/members`).where("role", "==", "kid").get(),
    db.collection(`families/${familyId}/chores`).get(),
  ]);
  const kids = memberSnap.docs.map((d) => ({ ref: d.ref, id: d.id, ...(d.data() as Omit<Member, "id"> & { starterChoresGiven?: boolean }) }));
  const chores = choreSnap.docs.map((d) => ({ ref: d.ref, id: d.id, ...(d.data() as Omit<Chore, "id">) }));
  const active = chores.filter((c) => c.active);
  const hasChores = (kidId: string) => active.some((c) => (c.assignedTo ?? []).includes(kidId));
  const needing = kids.filter((k) => !k.starterChoresGiven && !hasChores(k.id));
  if (!needing.length) return 0;

  const batch = db.batch();
  if (chores.length === 0 && !fam.data()?.starterChoresAdded) {
    for (const c of CHORE_CATALOG.filter((c) => STARTER_CHORE_TITLES.includes(c.title))) {
      batch.set(db.collection(`families/${familyId}/chores`).doc(), {
        title: c.title,
        description: c.description,
        weight: c.weight,
        frequency: c.frequency,
        ...(c.frequency === "weekly" ? { timesPerWeek: c.timesPerWeek ?? 1 } : { days: [] }),
        assignedTo: kids.map((k) => k.id),
        active: true,
      });
    }
    batch.update(famRef, { starterChoresAdded: true });
  } else {
    const withChores = kids.filter((k) => hasChores(k.id));
    for (const kid of needing) {
      let pick = withChores.length
        ? active.filter((c) => withChores.every((o) => (c.assignedTo ?? []).includes(o.id)))
        : active.filter((c) => (c.assignedTo ?? []).length === 0);
      if (!pick.length) pick = active;
      pick.forEach((c) => batch.update(c.ref, { assignedTo: FieldValue.arrayUnion(kid.id) }));
    }
  }
  needing.forEach((k) => batch.update(k.ref, { starterChoresGiven: true }));
  await batch.commit();
  return needing.length;
}
