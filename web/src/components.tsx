import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { formatMoney, type PointsSummary } from "../../shared/points";
import type { InstanceStatus, Member } from "../../shared/types";
import { usePhotoUrl } from "./lib/photos";

export function Modal({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal ${wide ? "wide" : ""}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <ModalFooterContext.Provider value={footer}>
          <div className="modal-body">{children}</div>
        </ModalFooterContext.Provider>
        <div className="modal-foot" ref={setFooter} />
      </div>
    </div>
  );
}

const ModalFooterContext = createContext<HTMLDivElement | null>(null);

/**
 * Renders its children in the bottom bar of the enclosing Modal, which stays
 * on screen while the sheet scrolls. Outside a Modal, renders them in place.
 */
export function ModalFooter({ children }: { children: ReactNode }) {
  const footer = useContext(ModalFooterContext);
  return footer ? createPortal(children, footer) : <>{children}</>;
}

export function ProgressCard({ summary, currency, label, big }: { summary: PointsSummary; currency: string; label?: string; big?: boolean }) {
  const pct = (n: number) => (summary.totalPoints ? (100 * n) / summary.totalPoints : 0);
  return (
    <div className={`progress-card ${big ? "big" : ""}`}>
      {label && <div className="muted small">{label}</div>}
      <div className="money-line">
        <span className="money">{formatMoney(summary.earnedMoney, currency)}</span>
        <span className="muted"> of {formatMoney(summary.allowance, currency)}</span>
      </div>
      <div className="bar" aria-label={`${summary.earnedPoints} of ${summary.totalPoints} points`}>
        <div className="bar-earned" style={{ width: `${pct(summary.earnedPoints)}%` }} />
        <div className="bar-pending" style={{ width: `${pct(summary.pendingPoints)}%` }} />
      </div>
      <div className="small muted progress-legend">
        <span><b>{summary.earnedPoints}</b> / {summary.totalPoints} points</span>
        {summary.pendingPoints > 0 && <span className="pending-dot">{summary.pendingPoints} points waiting for a check</span>}
      </div>
    </div>
  );
}

const STATUS: Record<InstanceStatus, { label: string; cls: string; icon: string }> = {
  todo: { label: "To do", cls: "todo", icon: "⬜" },
  submitted: { label: "Waiting for check", cls: "submitted", icon: "⏳" },
  approved: { label: "Done!", cls: "approved", icon: "✅" },
  rejected: { label: "Not done yet", cls: "rejected", icon: "↩️" },
  excused: { label: "Excused", cls: "excused", icon: "💤" },
};

export function StatusBadge({ status }: { status: InstanceStatus }) {
  const s = STATUS[status];
  return <span className={`badge ${s.cls}`}>{s.icon} {s.label}</span>;
}

export function statusIcon(status: InstanceStatus) {
  return STATUS[status].icon;
}

export function Photo({ path, alt }: { path: string; alt: string }) {
  const url = usePhotoUrl(path);
  const [open, setOpen] = useState(false);
  if (!url) return <div className="photo placeholder">📷</div>;
  return (
    <>
      <img className="photo" src={url} alt={alt} onClick={() => setOpen(true)} />
      {open && (
        <div className="lightbox" onClick={() => setOpen(false)}>
          <img src={url} alt={alt} />
        </div>
      )}
    </>
  );
}

/** Opens the rear camera on tablets/phones; falls back to file picker elsewhere. */
export function PhotoPicker({ files, onChange, multiple, label = "Take a photo" }: { files: File[]; onChange: (f: File[]) => void; multiple?: boolean; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const previews = files.map((f) => URL.createObjectURL(f));
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)));
  return (
    <div className="photo-picker">
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const f = Array.from(e.target.files ?? []);
          onChange(multiple ? [...files, ...f].slice(0, 4) : f.slice(0, 1));
          e.target.value = "";
        }}
      />
      <div className="photo-row">
        {previews.map((u, i) => (
          <div key={u} className="photo-wrap">
            <img className="photo" src={u} alt="" />
            <button className="photo-x" onClick={() => onChange(files.filter((_, j) => j !== i))} aria-label="Remove photo">✕</button>
          </div>
        ))}
        {(multiple ? files.length < 4 : files.length === 0) && (
          <button type="button" className="btn secondary" onClick={() => input.current?.click()}>📷 {label}</button>
        )}
      </div>
    </div>
  );
}

export function Avatar({ member, size = 40 }: { member: Pick<Member, "emoji" | "color" | "name">; size?: number }) {
  return (
    <span className="avatar" style={{ background: member.color, width: size, height: size, fontSize: size * 0.55 }} title={member.name}>
      {member.emoji}
    </span>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="center-screen">
      <div className="spinner" />
      {label && <p className="muted">{label}</p>}
    </div>
  );
}

export function ErrorText({ error }: { error: string | null }) {
  return error ? <p className="error">{error}</p> : null;
}

export function timeAgo(ms: number): string {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  return `${Math.round(h / 24)} days ago`;
}
