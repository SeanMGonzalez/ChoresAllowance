import { useMemo, useState } from "react";
import { dayName, periodLabel, shiftPeriod, shortDate } from "../../../shared/dates";
import { summarize } from "../../../shared/points";
import type { ChoreInstance } from "../../../shared/types";
import { Avatar, ProgressCard, statusIcon } from "../components";
import { useFamily, useInstances } from "../data";
import InstanceSheet from "./InstanceSheet";

/** Per-kid view of a whole period: every chore occurrence and its status. */
export default function Board() {
  const { kids, period, family, today } = useFamily();
  const [kidId, setKidId] = useState(kids[0]?.id);
  const [periodKey, setPeriodKey] = useState(period.key);
  const [openId, setOpenId] = useState<string | null>(null);
  const [listenOnOpen, setListenOnOpen] = useState(false);
  const openChore = (id: string, listen = false) => {
    setListenOnOpen(listen);
    setOpenId(id);
  };
  const kid = kids.find((k) => k.id === kidId) ?? kids[0];
  const instances = useInstances(periodKey, kid?.id ?? "none");
  const viewed = useMemo(() => shiftPeriod(periodKey, 0, family.weekStartsOn), [periodKey, family.weekStartsOn]);

  const summary = useMemo(
    () => summarize(instances ?? [], kid?.allowance ?? 0, family.targetPoints),
    [instances, kid?.allowance, family.targetPoints],
  );

  if (!kid) return <p className="muted">Add a kid in Settings first.</p>;

  const groups = new Map<string, ChoreInstance[]>();
  for (const i of [...(instances ?? [])].sort((a, b) => a.title.localeCompare(b.title))) {
    const key = i.availableFrom === i.dueDate ? i.dueDate : `window:${i.availableFrom}:${i.dueDate}`;
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  const keys = [...groups.keys()].sort((a, b) => {
    const wa = a.startsWith("window:"), wb = b.startsWith("window:");
    if (wa !== wb) return wa ? -1 : 1;
    return a.localeCompare(b);
  });
  const open = instances?.find((i) => i.id === openId);

  return (
    <div className="stack">
      <div className="kid-chips">
        {kids.map((k) => (
          <button key={k.id} className={`chip ${k.id === kid.id ? "on" : ""}`} onClick={() => setKidId(k.id)}>
            <Avatar member={k} size={24} /> {k.name}
          </button>
        ))}
      </div>

      <div className="period-nav">
        <button className="icon-btn" onClick={() => setPeriodKey(shiftPeriod(periodKey, -1, family.weekStartsOn).key)}>‹</button>
        <b>{periodLabel(viewed)}</b>
        <button className="icon-btn" disabled={periodKey === period.key} onClick={() => setPeriodKey(shiftPeriod(periodKey, 1, family.weekStartsOn).key)}>›</button>
        {periodKey !== period.key && <button className="btn link small" onClick={() => setPeriodKey(period.key)}>Today</button>}
      </div>

      <ProgressCard summary={summary} currency={family.currency} />

      {instances && instances.length === 0 && <p className="muted">No chores for {kid.name} in this period.</p>}

      {keys.map((key) => {
        const list = groups.get(key)!;
        const label = key.startsWith("window:")
          ? `Anytime ${shortDate(list[0].availableFrom)} – ${shortDate(list[0].dueDate)}`
          : `${dayName(key)} ${shortDate(key)}${key === today ? " · Today" : ""}`;
        return (
          <section key={key} className={`card day-group ${key === today ? "today" : ""}`}>
            <h3>{label}</h3>
            {list.map((i) => (
              <div key={i.id} className="chore-row-wrap">
                <button className={`chore-row compact ${i.status}`} onClick={() => openChore(i.id)}>
                  <span className="chore-icon">{statusIcon(i.status)}</span>
                  <span className="grow chore-title">{i.title}</span>
                  <span className="pts">{summary.pointsById[i.id] ?? 0}</span>
                </button>
                <button className="robot-btn small" onClick={() => openChore(i.id, true)} aria-label={`Hear what the Chore Helper tells ${kid.name} about ${i.title}`}>🤖</button>
              </div>
            ))}
          </section>
        );
      })}

      {open && <InstanceSheet key={open.id} inst={open} points={summary.pointsById[open.id] ?? 0} listen={listenOnOpen} onClose={() => setOpenId(null)} />}
    </div>
  );
}
