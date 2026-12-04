import { useState } from "react";
import { dayName, shortDate } from "../../../shared/dates";
import type { ChoreInstance } from "../../../shared/types";
import { approve } from "../actions";
import { Avatar, ErrorText, Photo, timeAgo } from "../components";
import { useFamily } from "../data";
import { errorMessage } from "../firebase";
import AskHelper from "../AskHelper";
import { RejectForm } from "./InstanceSheet";

/** Everything the kids have marked done and that's waiting for a parent. */
export default function Review({ submitted }: { submitted: ChoreInstance[] | undefined }) {
  const { kids, familyId, me } = useFamily();
  const [error, setError] = useState<string | null>(null);

  if (!submitted) return <p className="muted">Loading…</p>;
  if (submitted.length === 0) {
    return (
      <div className="empty-state">
        <div className="big-emoji">🧹</div>
        <p>Nothing to check right now.</p>
        <p className="muted small">When the kids tap “I did it!”, chores show up here.</p>
      </div>
    );
  }

  return (
    <div className="stack">
      <ErrorText error={error} />
      {kids.map((kid) => {
        const list = submitted
          .filter((i) => i.kidId === kid.id)
          .sort((a, b) => (a.submission?.at ?? 0) - (b.submission?.at ?? 0));
        if (!list.length) return null;
        return (
          <section key={kid.id} className="card">
            <div className="row">
              <Avatar member={kid} />
              <h2 className="grow">{kid.name} <span className="muted">· {list.length}</span></h2>
              {list.length > 1 && (
                <button
                  className="btn small approve"
                  onClick={() => Promise.all(list.map((i) => approve(familyId, i, me))).catch((e) => setError(errorMessage(e)))}
                >
                  ✓ Approve all
                </button>
              )}
            </div>
            {list.map((inst) => <ReviewItem key={inst.id} inst={inst} />)}
          </section>
        );
      })}
    </div>
  );
}

function ReviewItem({ inst }: { inst: ChoreInstance }) {
  const { familyId, me } = useFamily();
  const [rejecting, setRejecting] = useState(false);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="review-item">
      <div className="row">
        <div className="grow">
          <b>{inst.title}</b>
          <div className="small muted">
            {dayName(inst.dueDate)} {shortDate(inst.dueDate)} · {inst.submission ? timeAgo(inst.submission.at) : ""}
            {inst.attempts > 1 && <> · try #{inst.attempts}</>}
          </div>
        </div>
        {!rejecting && (
          <>
            <button
              className="btn approve"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await approve(familyId, inst, me);
                } catch (e) {
                  setError(errorMessage(e));
                  setBusy(false);
                }
              }}
            >
              ✓
            </button>
            <button className="btn reject" disabled={busy} onClick={() => setRejecting(true)}>✗</button>
          </>
        )}
        <button className={`robot-btn small ${listening ? "on" : ""}`} onClick={() => setListening(!listening)} aria-label="Hear what the Chore Helper says about this chore">🤖</button>
      </div>
      {inst.submission?.note && <p className="kid-note">“{inst.submission.note}”</p>}
      {inst.submission?.photoPath && <div className="photo-row"><Photo path={inst.submission.photoPath} alt="Kid's photo" /></div>}
      <ErrorText error={error} />
      {rejecting && <RejectForm inst={inst} onDone={() => setRejecting(false)} onCancel={() => setRejecting(false)} />}
      {listening && <AskHelper inst={inst} autoStart="listen" />}
    </div>
  );
}
