import { useState } from "react";
import { ErrorText, Modal } from "../components";
import { useFamily, useJoinRequests, type JoinRequest } from "../data";
import { api, errorMessage } from "../firebase";

/**
 * Kids who asked to join from their tablet, at the top of every parent screen.
 * Approve is one tap: the kid joins with the name from their Google account, the same
 * allowance as the other kids, and the chores the other kids share. If there's a kid
 * already added who hasn't signed in yet, the parent picks whether this is them.
 */
export default function JoinRequests() {
  const { kids } = useFamily();
  const requests = useJoinRequests();
  const [choosing, setChoosing] = useState<JoinRequest | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!requests?.length) return null;
  const notSignedIn = kids.filter((k) => !k.googleUid && !k.uid);

  const approve = async (r: JoinRequest, memberId?: string) => {
    setBusy(r.id);
    setError(null);
    try {
      await api.approveJoinRequest({ uid: r.uid, ...(memberId ? { memberId } : {}) });
      setChoosing(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="card join-requests">
      {requests.map((r) => (
        <div key={r.id} className="join-request">
          <span className="grow">
            🙋 <b>{r.name}</b> wants to join your family
            <span className="muted small"> · {r.email}</span>
          </span>
          <div className="action-row">
            <button className="btn small" disabled={busy === r.id} onClick={() => (notSignedIn.length ? setChoosing(r) : approve(r))}>
              {busy === r.id ? "Adding…" : "Approve"}
            </button>
            <button className="btn small secondary" onClick={() => api.declineJoinRequest({ uid: r.uid }).catch((e) => setError(errorMessage(e)))}>
              Decline
            </button>
          </div>
        </div>
      ))}
      <ErrorText error={error} />
      {choosing && (
        <Modal title={`Who is ${choosing.name}?`} onClose={() => setChoosing(null)}>
          <div className="stack">
            <p className="muted small">{choosing.email} will sign in as:</p>
            {notSignedIn.map((k) => (
              <button key={k.id} className="btn secondary big" disabled={!!busy} onClick={() => approve(choosing, k.id)}>
                {k.emoji} {k.name} (already added)
              </button>
            ))}
            <button className="btn big" disabled={!!busy} onClick={() => approve(choosing)}>
              A new kid: {choosing.name}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
