import { useMemo, useState } from "react";
import { CHORE_CATALOG, findCatalogChore } from "../../../shared/catalog";
import { DAY_NAMES, todayIn } from "../../../shared/dates";
import { planForKid } from "../../../shared/plan";
import { formatMoney } from "../../../shared/points";
import { frequencyLabel } from "../../../shared/schedule";
import type { Chore, Frequency } from "../../../shared/types";
import { deleteChore, saveChore } from "../actions";
import { Avatar, ErrorText, Modal } from "../components";
import { useFamily } from "../data";
import { api, errorMessage } from "../firebase";

const EFFORT_LABELS: Record<number, string> = {
  1: "Tiny (a minute or two)",
  2: "Small",
  3: "Small-medium",
  4: "Medium",
  5: "Medium (15–20 min)",
  6: "Medium-big",
  7: "Big",
  8: "Big (an hour)",
  9: "Huge",
  10: "Huge (half a day)",
};

type Draft = Omit<Chore, "id"> & { id?: string };

const blankDraft = (kidIds: string[]): Draft => ({
  title: "",
  description: "",
  weight: 2,
  frequency: "daily",
  days: [],
  timesPerWeek: 1,
  assignedTo: kidIds,
  active: true,
});

export default function ChoresAdmin() {
  const { chores, kids, period, family } = useFamily();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [starter, setStarter] = useState(false);

  const plans = useMemo(
    () => new Map(kids.map((k) => [k.id, planForKid(chores, k.id, period, k.allowance ?? 0, family.targetPoints)])),
    [chores, kids, period, family.targetPoints],
  );

  if (kids.length === 0) return <p className="muted">Add your kids in Settings first, then come back to set up chores.</p>;

  const per = family.period === "week" ? "wk" : "mo";

  return (
    <div className="stack">
      <div className="page-head">
        <h2>Chores</h2>
        <button className="btn secondary" onClick={() => setStarter(true)}>✨ Add common chores</button>
        <button className="btn" onClick={() => setEditing(blankDraft(kids.map((k) => k.id)))}>+ New chore</button>
      </div>
      <p className="muted small">
        You set each kid's allowance and how much effort each chore takes. Points are worked out automatically so that
        doing every chore earns the full allowance. Adding a chore makes the others worth a little less.
      </p>

      {chores.length === 0 && <p className="muted">No chores yet. Tap “Add common chores” to get started quickly.</p>}

      {chores.map((c) => (
        <button key={c.id} className={`card chore-card ${c.active ? "" : "paused"}`} onClick={() => setEditing(c)}>
          <div className="row">
            <b className="grow">{c.title}{!c.active && <span className="badge excused small">paused</span>}</b>
            <span className="muted small">{frequencyLabel(c)} · effort {c.weight}</span>
          </div>
          <div className="chore-values">
            {kids.filter((k) => c.assignedTo.includes(k.id)).map((k) => {
              const v = plans.get(k.id)?.values.get(c.id);
              return (
                <span key={k.id} className="value-pill">
                  <Avatar member={k} size={20} />
                  {v ? <>{v.pointsEach} pts each · {v.timesPerPeriod}×/{per} = {formatMoney(v.moneyTotal, family.currency)}</> : <span className="muted">not this {family.period}</span>}
                </span>
              );
            })}
            {c.assignedTo.length === 0 && <span className="muted small">Not assigned to anyone</span>}
          </div>
        </button>
      ))}

      {editing && <ChoreEditor draft={editing} onClose={() => setEditing(null)} />}
      {starter && <StarterChores onClose={() => setStarter(false)} />}
    </div>
  );
}

function ChoreEditor({ draft: initial, onClose }: { draft: Draft; onClose: () => void }) {
  const { kids, chores, period, family, familyId } = useFamily();
  const [d, setD] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => setD((prev) => ({ ...prev, ...patch }));

  // Live preview: what this chore would be worth with everything else as it is.
  const preview = useMemo(() => {
    const id = d.id ?? "__draft__";
    const all = [...chores.filter((c) => c.id !== id), { ...d, id } as Chore];
    return kids
      .filter((k) => d.assignedTo.includes(k.id))
      .map((k) => ({ kid: k, v: planForKid(all, k.id, period, k.allowance ?? 0, family.targetPoints).values.get(id) }));
  }, [d, chores, kids, period, family.targetPoints]);

  const pickTitle = (title: string) => {
    const cat = !d.id ? findCatalogChore(title) : undefined;
    if (cat) set({ title, description: cat.description, weight: cat.weight, frequency: cat.frequency, timesPerWeek: cat.timesPerWeek ?? 1 });
    else set({ title });
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const chore: Draft = {
        ...d,
        title: d.title.trim(),
        description: d.description.trim(),
        days: d.frequency === "daily" ? d.days ?? [] : undefined,
        timesPerWeek: d.frequency === "weekly" ? d.timesPerWeek ?? 1 : undefined,
        dueDate: d.frequency === "once" ? d.dueDate || todayIn(family.timezone) : undefined,
      };
      await saveChore(familyId, chore);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const per = family.period === "week" ? "week" : "month";

  return (
    <Modal title={d.id ? "Edit chore" : "New chore"} onClose={onClose}>
      <div className="stack">
        <label>
          Chore
          <input list="chore-catalog" value={d.title} onChange={(e) => pickTitle(e.target.value)} placeholder="e.g. Clean room" maxLength={80} autoFocus={!d.id} />
          <datalist id="chore-catalog">
            {CHORE_CATALOG.map((c) => <option key={c.title} value={c.title} />)}
          </datalist>
        </label>
        <label>
          What does “done” look like?
          <textarea value={d.description} onChange={(e) => set({ description: e.target.value })} rows={3} maxLength={1000} placeholder="Be specific. The kids see this, and the Chore Helper uses it to explain rejections." />
        </label>

        <label>
          <span>Effort: <b>{d.weight}</b> <span className="muted">· {EFFORT_LABELS[d.weight]}</span></span>
          <input type="range" min={1} max={10} value={d.weight} onChange={(e) => set({ weight: Number(e.target.value) })} />
        </label>

        <div>
          <div className="label">How often?</div>
          <div className="segmented">
            {(["daily", "weekly", "once"] as Frequency[]).map((f) => (
              <button key={f} type="button" className={d.frequency === f ? "on" : ""} onClick={() => set({ frequency: f })}>
                {f === "daily" ? "Every day" : f === "weekly" ? "Weekly" : "One time"}
              </button>
            ))}
          </div>
        </div>

        {d.frequency === "daily" && (
          <div>
            <div className="label small muted">On these days (none selected = every day)</div>
            <div className="day-picker">
              {DAY_NAMES.map((name, i) => {
                const on = (d.days ?? []).includes(i);
                return (
                  <button key={name} type="button" className={`chip ${on ? "on" : ""}`} onClick={() => set({ days: on ? d.days!.filter((x) => x !== i) : [...(d.days ?? []), i] })}>
                    {name}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {d.frequency === "weekly" && (
          <div>
            <div className="label">Times per week</div>
            <div className="segmented">
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <button key={n} type="button" className={(d.timesPerWeek ?? 1) === n ? "on" : ""} onClick={() => set({ timesPerWeek: n })}>
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}
        {d.frequency === "once" && (
          <label>
            Due by
            <input type="date" value={d.dueDate ?? todayIn(family.timezone)} onChange={(e) => set({ dueDate: e.target.value })} />
          </label>
        )}

        <div>
          <div className="label">Who does it?</div>
          <div className="kid-chips">
            {kids.map((k) => {
              const on = d.assignedTo.includes(k.id);
              return (
                <button key={k.id} type="button" className={`chip ${on ? "on" : ""}`} onClick={() => set({ assignedTo: on ? d.assignedTo.filter((x) => x !== k.id) : [...d.assignedTo, k.id] })}>
                  <Avatar member={k} size={24} /> {k.name}
                </button>
              );
            })}
          </div>
        </div>

        {preview.length > 0 && (
          <div className="preview">
            <div className="label small">Worth this {per}</div>
            {preview.map(({ kid, v }) => (
              <div key={kid.id} className="small">
                <b>{kid.name}:</b>{" "}
                {v
                  ? <>{v.pointsEach} pts ({formatMoney(v.moneyEach, family.currency)}) each × {v.timesPerPeriod} = {formatMoney(v.moneyTotal, family.currency)} · {Math.round(v.share * 100)}% of allowance</>
                  : <span className="muted">doesn't fall in this {per}</span>}
              </div>
            ))}
          </div>
        )}

        <label className="check">
          <input type="checkbox" checked={d.active} onChange={(e) => set({ active: e.target.checked })} /> Active (uncheck to pause without deleting)
        </label>

        <ErrorText error={error} />
        <div className="action-row">
          <button className="btn" disabled={busy || !d.title.trim()} onClick={save}>{busy ? "Saving…" : "Save"}</button>
          {d.id && (
            <button
              className="btn link danger"
              disabled={busy}
              onClick={async () => {
                if (!confirm(`Delete “${d.title}”? Unfinished ones this ${per} are removed; past records stay.`)) return;
                setBusy(true);
                try {
                  await deleteChore(familyId, d.id!);
                  onClose();
                } catch (e) {
                  setError(errorMessage(e));
                  setBusy(false);
                }
              }}
            >
              Delete
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function StarterChores({ onClose }: { onClose: () => void }) {
  const { chores, kids, familyId } = useFamily();
  const existing = new Set(chores.map((c) => c.title.toLowerCase()));
  const available = CHORE_CATALOG.filter((c) => !existing.has(c.title.toLowerCase()) && c.frequency !== "once");
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(["Brush teeth (morning)", "Brush teeth (bedtime)", "Eat dinner", "Clear plate after dinner", "Clean room"].filter((t) => available.some((a) => a.title === t))),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Modal title="Add common chores" onClose={onClose}>
      <p className="muted small">They'll be assigned to every kid. You can tweak each one afterwards.</p>
      <div className="starter-list">
        {available.map((c) => (
          <label key={c.title} className="check">
            <input
              type="checkbox"
              checked={picked.has(c.title)}
              onChange={(e) => {
                const next = new Set(picked);
                if (e.target.checked) next.add(c.title);
                else next.delete(c.title);
                setPicked(next);
              }}
            />
            <span className="grow">{c.title}</span>
            <span className="muted small">{frequencyLabel(c)} · effort {c.weight}</span>
          </label>
        ))}
      </div>
      <ErrorText error={error} />
      <button
        className="btn"
        disabled={busy || picked.size === 0}
        onClick={async () => {
          setBusy(true);
          try {
            for (const c of available.filter((a) => picked.has(a.title))) {
              await saveChore(familyId, {
                title: c.title,
                description: c.description,
                weight: c.weight,
                frequency: c.frequency,
                ...(c.frequency === "weekly" ? { timesPerWeek: c.timesPerWeek ?? 1 } : { days: [] }),
                assignedTo: kids.map((k) => k.id),
                active: true,
              }, false);
            }
            await api.syncPeriod({});
            onClose();
          } catch (e) {
            setError(errorMessage(e));
            setBusy(false);
          }
        }}
      >
        {busy ? "Adding…" : `Add ${picked.size} chores`}
      </button>
    </Modal>
  );
}
