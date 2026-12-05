import { signOut } from "firebase/auth";
import { useMemo, useState } from "react";
import { dayName, periodLabel, shortDate } from "../../../shared/dates";
import { formatMoney, summarize, type PointsSummary } from "../../../shared/points";
import type { ChoreInstance } from "../../../shared/types";
import { kidSubmit, kidUndo } from "../actions";
import AskHelper from "../AskHelper";
import { Avatar, ErrorText, Modal, Photo, PhotoPicker, ProgressCard, Spinner, StatusBadge, statusIcon } from "../components";
import { useFamily, useInstances } from "../data";
import { auth, errorMessage } from "../firebase";
import MoneyHistory from "../MoneyHistory";

export default function KidApp() {
  const { me, family, period, today } = useFamily();
  const instances = useInstances(period.key, me.id);
  const [openId, setOpenId] = useState<string | null>(null);
  const [talkOnOpen, setTalkOnOpen] = useState(false);
  const openChore = (id: string, talk = false) => {
    setTalkOnOpen(talk);
    setOpenId(id);
  };
  const [showHistory, setShowHistory] = useState(false);

  const summary = useMemo(
    () => summarize(instances ?? [], me.allowance ?? 0, family.targetPoints),
    [instances, me.allowance, family.targetPoints],
  );

  if (!instances) return <Spinner />;

  const byDue = (a: ChoreInstance, b: ChoreInstance) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title);
  const fix = instances.filter((i) => i.status === "rejected").sort(byDue);
  const isToday = (i: ChoreInstance) => i.availableFrom <= today && i.dueDate >= today;
  const daily = instances.filter((i) => i.status !== "rejected" && i.availableFrom === i.dueDate && i.dueDate === today).sort(byDue);
  const windowed = instances.filter((i) => i.status !== "rejected" && i.availableFrom !== i.dueDate && isToday(i)).sort(byDue);
  const forgot = instances.filter((i) => i.status === "todo" && i.dueDate < today).sort(byDue);
  const doneToday = daily.filter((i) => i.status === "approved" || i.status === "submitted").length;
  const open = instances.find((i) => i.id === openId);

  return (
    <div className="kid-app" style={{ ["--kid-color" as string]: me.color }}>
      <header className="kid-header">
        <Avatar member={me} size={56} />
        <div className="grow">
          <h1>Hi, {me.name}!</h1>
          <div className="muted">{family.name} · {dayName(today)}, {shortDate(today)} · {periodLabel(period)}</div>
        </div>
        <button className="btn link small" onClick={() => setShowHistory(true)}>💰 My money</button>
      </header>

      <ProgressCard summary={summary} currency={family.currency} big label={family.period === "week" ? "This week" : "This month"} />

      {fix.length > 0 && (
        <Section title="Needs fixing" emoji="🛠️" className="fix">
          {fix.map((i) => <ChoreRow key={i.id} inst={i} summary={summary} onOpen={openChore} showDate />)}
        </Section>
      )}

      {instances.length === 0 && (
        <section className="kid-section">
          <h2><span>📋</span> No chores yet</h2>
          <p className="muted empty">Your parent hasn't given you any chores this {family.period} yet. They'll show up here as soon as they do!</p>
        </section>
      )}

      {instances.length > 0 && <Section title={`Today${daily.length ? ` · ${doneToday}/${daily.length}` : ""}`} emoji="☀️">
        {daily.length === 0 && <p className="muted empty">No daily chores today. 🎉</p>}
        {daily.map((i) => <ChoreRow key={i.id} inst={i} summary={summary} onOpen={openChore} />)}
      </Section>}

      {windowed.length > 0 && (
        <Section title="Sometime this week" emoji="📅">
          {windowed.map((i) => <ChoreRow key={i.id} inst={i} summary={summary} onOpen={openChore} showDue />)}
        </Section>
      )}

      {forgot.length > 0 && (
        <Section title="Did these but forgot to tap?" emoji="🤔">
          {forgot.map((i) => <ChoreRow key={i.id} inst={i} summary={summary} onOpen={openChore} showDate />)}
        </Section>
      )}

      <footer className="kid-footer">
        <button className="btn link small" onClick={() => confirm("Sign out of this tablet?") && signOut(auth)}>Sign out</button>
      </footer>

      {open && <KidChoreSheet key={open.id} inst={open} points={summary.pointsById[open.id] ?? 0} summary={summary} talk={talkOnOpen} onClose={() => setOpenId(null)} />}
      {showHistory && (
        <Modal title="💰 My money" onClose={() => setShowHistory(false)}>
          <MoneyHistory kid={me} />
        </Modal>
      )}
    </div>
  );
}

function Section({ title, emoji, children, className = "" }: { title: string; emoji: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`kid-section ${className}`}>
      <h2><span>{emoji}</span> {title}</h2>
      <div className="chore-list">{children}</div>
    </section>
  );
}

function ChoreRow({ inst, summary, onOpen, showDate, showDue }: { inst: ChoreInstance; summary: PointsSummary; onOpen: (id: string, talk?: boolean) => void; showDate?: boolean; showDue?: boolean }) {
  return (
    <div className="chore-row-wrap">
      <button className={`chore-row ${inst.status}`} onClick={() => onOpen(inst.id)}>
        <span className="chore-icon">{statusIcon(inst.status)}</span>
        <span className="grow">
          <span className="chore-title">{inst.title}</span>
          {showDate && <span className="small muted"> · {dayName(inst.dueDate)} {shortDate(inst.dueDate)}</span>}
          {showDue && <span className="small muted"> · by {dayName(inst.dueDate)}</span>}
        </span>
        <span className="pts">+{summary.pointsById[inst.id] ?? 0}</span>
      </button>
      <button className="robot-btn" onClick={() => onOpen(inst.id, true)} aria-label={`Talk to the Chore Helper about ${inst.title}`}>🤖</button>
    </div>
  );
}

function KidChoreSheet({ inst, points, summary, talk, onClose }: { inst: ChoreInstance; points: number; summary: PointsSummary; talk: boolean; onClose: () => void }) {
  const { familyId, family, today } = useFamily();
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(talk || inst.status === "rejected");
  const canSubmit = (inst.status === "todo" || inst.status === "rejected") && inst.availableFrom <= today;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={inst.title} onClose={onClose} wide={asking}>
      <div className="sheet-top">
        <StatusBadge status={inst.status} />
        <span className="pts big">+{points} pts · {formatMoney(points * summary.pointValue, family.currency)}</span>
      </div>
      {inst.description && <p className="done-means"><b>Done means:</b> {inst.description}</p>}

      {inst.status === "rejected" && inst.review && (
        <div className="review-box rejected">
          <b>{inst.review.byName} says it's not done yet</b>
          {inst.review.note && <p>“{inst.review.note}”</p>}
          {inst.review.photoPaths && inst.review.photoPaths.length > 0 && (
            <div className="photo-row">{inst.review.photoPaths.map((p) => <Photo key={p} path={p} alt="What a parent saw" />)}</div>
          )}
        </div>
      )}

      {inst.status === "approved" && <div className="celebrate">🎉 Great job! You earned {points} points.</div>}
      {inst.status === "excused" && <p className="muted">You don't need to do this one. 💤</p>}

      {inst.status === "submitted" && (
        <div className="review-box submitted">
          <b>⏳ Waiting for a grown-up to check.</b>
          <button className="btn link" disabled={busy} onClick={() => run(() => kidUndo(familyId, inst))}>Oops, I'm not done yet</button>
        </div>
      )}

      {canSubmit && (
        <div className="stack submit-box">
          <PhotoPicker files={photos} onChange={setPhotos} label="Add a photo (optional)" />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything to tell Mom or Dad? (optional)" maxLength={500} />
          <ErrorText error={error} />
          <button
            className="btn huge done-btn"
            disabled={busy}
            onClick={() => run(async () => {
              await kidSubmit(familyId, inst, note, photos[0]);
              onClose();
            })}
          >
            {busy ? "Sending…" : "I did it! ✅"}
          </button>
        </div>
      )}
      {!canSubmit && inst.status === "todo" && <p className="muted">You can do this one starting {dayName(inst.availableFrom)}.</p>}

      {asking ? (
        <AskHelper inst={inst} autoStart={talk ? "talk" : undefined} />
      ) : (
        <button className="btn secondary ask-btn" onClick={() => setAsking(true)}>🤖 Talk to the Chore Helper</button>
      )}
    </Modal>
  );
}
