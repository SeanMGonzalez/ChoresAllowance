import { addDoc, collection, deleteDoc, doc, setDoc, updateDoc } from "firebase/firestore";
import type { Chore, ChoreInstance, Member, Review, Submission } from "../../shared/types";
import { api, db } from "./firebase";
import { uploadChorePhoto } from "./lib/photos";

const instRef = (familyId: string, id: string) => doc(db, `families/${familyId}/instances/${id}`);

export async function kidSubmit(familyId: string, inst: ChoreInstance, note: string, photo?: File | null) {
  const submission: Submission = { at: Date.now() };
  if (note.trim()) submission.note = note.trim().slice(0, 500);
  if (photo) submission.photoPath = await uploadChorePhoto(familyId, inst.id, photo, "kid");
  await updateDoc(instRef(familyId, inst.id), {
    status: "submitted",
    submission,
    attempts: (inst.attempts ?? 0) + 1,
  });
}

export async function kidUndo(familyId: string, inst: ChoreInstance) {
  await updateDoc(instRef(familyId, inst.id), { status: "todo", submission: null });
}

function review(me: Member, extra: Partial<Review> = {}): Review {
  return { at: Date.now(), byMemberId: me.id, byName: me.name, ...extra };
}

export async function approve(familyId: string, inst: ChoreInstance, me: Member) {
  await updateDoc(instRef(familyId, inst.id), { status: "approved", review: review(me) });
}

export async function reject(familyId: string, inst: ChoreInstance, me: Member, note: string, photos: File[]) {
  const photoPaths = await Promise.all(photos.map((f) => uploadChorePhoto(familyId, inst.id, f, "parent")));
  const r = review(me, { photoPaths });
  if (note.trim()) r.note = note.trim().slice(0, 1000);
  await updateDoc(instRef(familyId, inst.id), { status: "rejected", review: r });
}

export async function excuse(familyId: string, inst: ChoreInstance, me: Member) {
  await updateDoc(instRef(familyId, inst.id), { status: "excused", review: review(me) });
}

export async function resetToTodo(familyId: string, inst: ChoreInstance) {
  await updateDoc(instRef(familyId, inst.id), { status: "todo", review: null });
}

export async function saveChore(familyId: string, chore: Omit<Chore, "id"> & { id?: string }, sync = true) {
  const { id, ...data } = chore;
  // Firestore rejects undefined values.
  const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
  if (id) await setDoc(doc(db, `families/${familyId}/chores/${id}`), clean);
  else await addDoc(collection(db, `families/${familyId}/chores`), clean);
  if (sync) await api.syncPeriod({});
}

export async function deleteChore(familyId: string, id: string) {
  await deleteDoc(doc(db, `families/${familyId}/chores/${id}`));
  await api.syncPeriod({});
}
