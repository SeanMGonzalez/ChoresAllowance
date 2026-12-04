import { useEffect, useRef, useState } from "react";
import { dayName, shortDate } from "../../../shared/dates";
import type { ChoreInstance } from "../../../shared/types";
import { approve, excuse, reject, resetToTodo } from "../actions";
import AskHelper from "../AskHelper";
import { Avatar, ErrorText, Modal, Photo, PhotoPicker, StatusBadge, timeAgo } from "../components";
import { useFamily } from "../data";
import { errorMessage } from "../firebase";

/** Parent's detailed view of one chore occurrence, with every review action. */
export default function InstanceSheet({ inst, points, listen, onClose }: { inst: ChoreInstance; points: number; listen?: boolean; onClose: () => void }) {
  const { familyId, me, memberById } = useFamily();
  const kid = memberById(inst.kidId);
  const [rejecting, setRejecting] = useState(false);
  const [helperOpen, setHelperOpen] = useState(!!listen);
  const helperRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (helperOpen) helperRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [helperOpen]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={<>{kid && <Avatar member={kid} size={32} />} {inst.title}</>}
      onClose={onClose}
      wide
    >
      <div className="sheet-top">
        <StatusBadge status={inst.status} />
        <span className="muted">{dayName(inst.dueDate)} {shortDate(inst.dueDate)} · {points} pts</span>
      </div>
      {inst.description && <p className="done-means"><b>Done means:</b> {inst.description}</p>}

      {inst.submission && (
        <div className="review-box">
          <b>{kid?.name} said it's done</b> <span className="muted small">{timeAgo(inst.submission.at)}{inst.attempts > 1 ? ` · try #${inst.attempts}` : ""}</span>
          {inst.submission.note && <p>“{inst.submission.note}”</p>}
          {inst.submission.photoPath && <div className="photo-row"><Photo path={inst.submission.photoPath} alt="Kid's photo" /></div>}
        </div>
      )}

      {inst.review && (inst.status === "rejected" || inst.status === "approved" || inst.status === "excused") && (
        <div className={`review-box ${inst.status}`}>
          <b>{inst.review.byName}</b> <span className="muted small">{timeAgo(inst.review.at)}</span>
          {inst.review.note && <p>“{inst.review.note}”</p>}
          {inst.review.photoPaths && inst.review.photoPaths.length > 0 && (
            <div className="photo-row">{inst.review.photoPaths.map((p) => <Photo key={p} path={p} alt="Review photo" />)}</div>
          )}
        </div>
      )}

      {rejecting ? (
        <RejectForm inst={inst} onDone={onClose} onCancel={() => setRejecting(false)} />
      ) : (
        <>
          <ErrorText error={error} />
          <div className="action-row">
            {inst.status !== "approved" && (
              <button className="btn approve" disabled={busy} onClick={() => run(() => approve(familyId, inst, me))}>✓ Approve</button>
            )}
            {inst.status !== "rejected" && (
              <button className="btn reject" disabled={busy} onClick={() => setRejecting(true)}>✗ Not done</button>
            )}
            {inst.status !== "excused" && (
              <button className="btn secondary" disabled={busy} onClick={() => run(() => excuse(familyId, inst, me))} title="Doesn't count for or against them">💤 Excuse</button>
            )}
            <button
              className={`btn secondary robot-toggle ${helperOpen ? "on" : ""}`}
              onClick={() => setHelperOpen(!helperOpen)}
              aria-expanded={helperOpen}
              title="Chore Helper: ask a question, or hear what they hear"
            >
              🤖 Helper
            </button>
            {inst.status !== "todo" && (
              <button className="btn secondary" disabled={busy} onClick={() => run(() => resetToTodo(familyId, inst))}>↺ Reset to to-do</button>
            )}
          </div>
        </>
      )}

      {helperOpen && (
        <div ref={helperRef}>
          <AskHelper inst={inst} autoStart={listen ? "listen" : undefined} />
        </div>
      )}
    </Modal>
  );
}

export function RejectForm({ inst, onDone, onCancel }: { inst: ChoreInstance; onDone: () => void; onCancel: () => void }) {
  const { familyId, me } = useFamily();
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="reject-form stack">
      <b>What still needs doing?</b>
      <PhotoPicker files={photos} onChange={setPhotos} multiple label="Photo of the problem" />
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="e.g. Trash and clothes still on the floor by the bed."
        rows={3}
        maxLength={1000}
      />
      <p className="small muted">The Chore Helper uses your note and photos to explain to them what to fix.</p>
      <ErrorText error={error} />
      <div className="action-row">
        <button
          className="btn reject"
          disabled={busy || (!note.trim() && photos.length === 0)}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await reject(familyId, inst, me, note, photos);
              onDone();
            } catch (e) {
              setError(errorMessage(e));
              setBusy(false);
            }
          }}
        >
          {busy ? "Sending…" : "Send back"}
        </button>
        <button className="btn link" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </div>
  );
}
