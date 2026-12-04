import { deleteDoc, doc, setDoc } from "firebase/firestore";
import { useMemo } from "react";
import { periodLabel, shiftPeriod } from "../../shared/dates";
import { formatMoney, summarize } from "../../shared/points";
import type { Member, Payout } from "../../shared/types";
import { useFamily, useInstancesForPeriods, usePayouts } from "./data";
import { db } from "./firebase";

const HISTORY_PERIODS = 8;

/** Earnings for the current and previous periods; parents can mark periods paid. */
export default function MoneyHistory({ kid }: { kid: Member }) {
  const { family, familyId, period, me } = useFamily();
  const periods = useMemo(
    () => Array.from({ length: HISTORY_PERIODS }, (_, i) => shiftPeriod(period.key, -i, family.weekStartsOn)),
    [period.key, family.weekStartsOn],
  );
  const instances = useInstancesForPeriods(periods.map((p) => p.key), kid.id);
  const payouts = usePayouts(kid.id);
  const isParent = me.role === "parent";

  if (!instances || !payouts) return <p className="muted">Loading…</p>;

  const paidByKey = new Map(payouts.map((p) => [p.periodKey, p]));
  const rows = periods
    .map((p) => {
      const list = instances.filter((i) => i.periodKey === p.key);
      return { p, list, s: summarize(list, kid.allowance ?? 0, family.targetPoints), paid: paidByKey.get(p.key) };
    })
    .filter((r) => r.list.length > 0);

  const unpaid = rows.filter((r) => r.p.key !== period.key && !r.paid).reduce((s, r) => s + r.s.earnedMoney, 0);

  const markPaid = async (key: string, amount: number) => {
    const payout: Payout = { kidId: kid.id, periodKey: key, amount, paidAt: Date.now(), byName: me.name };
    await setDoc(doc(db, `families/${familyId}/payouts/${key}__${kid.id}`), payout);
  };
  const unmark = (key: string) => deleteDoc(doc(db, `families/${familyId}/payouts/${key}__${kid.id}`));

  return (
    <div className="money-history">
      {isParent && unpaid > 0 && (
        <p className="owed">You owe {kid.name} <b>{formatMoney(unpaid, family.currency)}</b> from past {family.period}s.</p>
      )}
      {rows.length === 0 && <p className="muted">No history yet.</p>}
      <table>
        <tbody>
          {rows.map(({ p, s, paid }) => (
            <tr key={p.key}>
              <td>
                {periodLabel(p)}
                {p.key === period.key && <span className="badge submitted small">now</span>}
              </td>
              <td className="num">{s.earnedPoints}/{s.totalPoints} pts</td>
              <td className="num"><b>{formatMoney(s.earnedMoney, family.currency)}</b></td>
              <td className="num">
                {p.key === period.key ? (
                  <span className="muted small">in progress</span>
                ) : paid ? (
                  <span className="paid" title={`Paid by ${paid.byName}`}>
                    ✅ Paid {formatMoney(paid.amount, family.currency)}
                    {isParent && <button className="btn link small" onClick={() => unmark(p.key)}>undo</button>}
                  </span>
                ) : isParent ? (
                  <button className="btn small" onClick={() => markPaid(p.key, s.earnedMoney)}>Mark paid</button>
                ) : (
                  <span className="muted small">not paid yet</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
