import { arrayUnion, doc, writeBatch } from "firebase/firestore";
import { useState } from "react";
import type { Member } from "../../../shared/types";
import { ErrorText } from "../components";
import { useFamily } from "../data";
import { api, db, errorMessage } from "../firebase";

/**
 * Kids see only the chores they're assigned to. This flags any kid with none, with a
 * one-tap fix: the same chores as a sibling, or every chore.
 */
export default function NoChoresNudge({ onAddChores }: { onAddChores: () => void }) {
  const { kids, chores, familyId } = useFamily();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = chores.filter((c) => c.active);
  const without = kids.filter((k) => !active.some((c) => c.assignedTo.includes(k.id)));
  if (!kids.length || !without.length) return null;

  if (!active.length) {
    return (
      <section className="card nudge">
        <span className="grow">📋 Your kids don't have any chores yet, so their screens are empty.</span>
        <button className="btn small" onClick={onAddChores}>Add chores</button>
      </section>
    );
  }

  const assign = async (kid: Member, choreIds: string[]) => {
    setBusy(true);
    setError(null);
    try {
      const batch = writeBatch(db);
      choreIds.forEach((id) => batch.update(doc(db, `families/${familyId}/chores/${id}`), { assignedTo: arrayUnion(kid.id) }));
      await batch.commit();
      await api.syncPeriod({});
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const withChores = kids.filter((k) => !without.includes(k));
  return (
    <section className="card nudge">
      {without.map((kid) => (
        <div key={kid.id} className="join-request">
          <span className="grow">📋 <b>{kid.name}</b> has no chores yet, so their screen is empty.</span>
          <div className="action-row">
            {withChores.map((sib) => (
              <button key={sib.id} className="btn small" disabled={busy} onClick={() => assign(kid, active.filter((c) => c.assignedTo.includes(sib.id)).map((c) => c.id))}>
                Same chores as {sib.name}
              </button>
            ))}
            <button className={`btn small ${withChores.length ? "secondary" : ""}`} disabled={busy} onClick={() => assign(kid, active.map((c) => c.id))}>
              Give {kid.name} all {active.length} chores
            </button>
            <button className="btn small link" onClick={onAddChores}>Choose…</button>
          </div>
        </div>
      ))}
      <ErrorText error={error} />
    </section>
  );
}
