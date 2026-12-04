// Materializes chore occurrences for the current period as instance docs.
// Idempotent: safe to call whenever an app opens or a parent edits chores.
//
// Rules:
//  - Missing occurrences are created only if they are due today or later, so a
//    chore added on Thursday doesn't create Monday-Wednesday instances the kid
//    couldn't have done.
//  - If a chore is removed, deactivated or unassigned, its not-yet-done instances
//    in the current period are deleted, so the kid isn't penalized for it.
//  - If a chore's days change, only future not-yet-done instances are adjusted.
//  - Title/description/weight edits flow into the current period's instances.
//  - Past periods are never touched.

import type { BulkWriter } from "firebase-admin/firestore";
import { periodFor, todayIn } from "../../shared/dates.js";
import { occurrencesFor, type Occurrence } from "../../shared/schedule.js";
import type { Chore, ChoreInstance, Family } from "../../shared/types.js";
import { db } from "./util.js";

const ALREADY_EXISTS = 6;

export async function syncFamilyPeriod(familyId: string): Promise<{ periodKey: string; created: number; removed: number; updated: number }> {
  const famRef = db.doc(`families/${familyId}`);
  const famSnap = await famRef.get();
  if (!famSnap.exists) throw new Error(`family ${familyId} missing`);
  const family = famSnap.data() as Family;

  const today = todayIn(family.timezone);
  const period = periodFor(today, family.period, family.weekStartsOn);

  const [choreSnap, kidSnap, instSnap] = await Promise.all([
    famRef.collection("chores").get(),
    famRef.collection("members").where("role", "==", "kid").get(),
    famRef.collection("instances").where("periodKey", "==", period.key).get(),
  ]);

  const chores = new Map(choreSnap.docs.map((d) => [d.id, { ...(d.data() as Chore), id: d.id }]));
  const kidIds = new Set(kidSnap.docs.map((d) => d.id));

  const expected = new Map<string, { occ: Occurrence; chore: Chore }>();
  for (const chore of chores.values()) {
    if (!chore.active) continue;
    for (const kidId of chore.assignedTo ?? []) {
      if (!kidIds.has(kidId)) continue;
      for (const occ of occurrencesFor(chore, kidId, period)) expected.set(occ.id, { occ, chore });
    }
  }

  const writer: BulkWriter = db.bulkWriter();
  writer.onWriteError((err) => err.code !== ALREADY_EXISTS && err.failedAttempts < 3);

  let created = 0;
  let removed = 0;
  let updated = 0;
  const existingIds = new Set<string>();

  for (const doc of instSnap.docs) {
    existingIds.add(doc.id);
    const inst = doc.data() as ChoreInstance;
    const want = expected.get(doc.id);
    const chore = chores.get(inst.choreId);
    const choreGone = !chore || !chore.active || !(chore.assignedTo ?? []).includes(inst.kidId) || !kidIds.has(inst.kidId);
    const notDone = inst.status === "todo" || inst.status === "rejected";

    if (!want) {
      if (notDone && (choreGone || inst.dueDate >= today)) {
        writer.delete(doc.ref);
        removed++;
      }
      continue;
    }
    const title = want.chore.title + (want.occ.label ? ` ${want.occ.label}` : "");
    if (inst.title !== title || inst.description !== want.chore.description || inst.weight !== want.chore.weight) {
      writer.update(doc.ref, { title, description: want.chore.description, weight: want.chore.weight });
      updated++;
    }
  }

  for (const [id, { occ, chore }] of expected) {
    if (existingIds.has(id) || occ.dueDate < today) continue;
    const inst: Omit<ChoreInstance, "id"> = {
      choreId: chore.id,
      kidId: occ.kidId,
      periodKey: occ.periodKey,
      dueDate: occ.dueDate,
      availableFrom: occ.availableFrom,
      title: chore.title + (occ.label ? ` ${occ.label}` : ""),
      description: chore.description,
      weight: chore.weight,
      status: "todo",
      submission: null,
      review: null,
      attempts: 0,
    };
    writer.create(famRef.collection("instances").doc(id), inst);
    created++;
  }

  await writer.close();
  return { periodKey: period.key, created, removed, updated };
}
