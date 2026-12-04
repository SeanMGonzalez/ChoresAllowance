import { signOut } from "firebase/auth";
import { doc, updateDoc } from "firebase/firestore";
import { useState } from "react";
import { normalizeUsername, PIN_RE, USERNAME_RE } from "../../../shared/accounts";
import { WEEKDAY_NAMES } from "../../../shared/dates";
import { formatMoney } from "../../../shared/points";
import type { Member } from "../../../shared/types";
import { Avatar, ErrorText, Modal } from "../components";
import { useFamily } from "../data";
import { api, auth, db, errorMessage } from "../firebase";

const EMOJIS = ["🦖", "🦊", "🐼", "🐯", "🦁", "🐸", "🐙", "🦄", "🐶", "🐱", "🚀", "⚽", "🏀", "🎮", "🦈", "🐲"];
const COLORS = ["#16a34a", "#2563eb", "#dc2626", "#9333ea", "#ea580c", "#0891b2", "#db2777", "#ca8a04"];

export default function Settings() {
  const { family, familyId, kids, members, me } = useFamily();
  const parents = members.filter((m) => m.role === "parent");
  const [editingKid, setEditingKid] = useState<Member | "new" | null>(null);
  const [invite, setInvite] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const updateFamily = (patch: Record<string, unknown>) =>
    updateDoc(doc(db, `families/${familyId}`), patch).then(() => api.syncPeriod({})).catch((e) => setError(errorMessage(e)));

  return (
    <div className="stack">
      <section className="card">
        <h2>Kids</h2>
        {kids.length === 0 && <p className="muted">Add each of your kids. They'll sign in on their tablet with a name and PIN.</p>}
        {kids.map((k) => (
          <button key={k.id} className="list-row" onClick={() => setEditingKid(k)}>
            <Avatar member={k} />
            <span className="grow">
              <b>{k.name}</b>
              <span className="muted small"> · signs in as “{k.username}”{k.googleEmail ? ` or with Google (${k.googleEmail})` : ""}</span>
            </span>
            <span>{formatMoney(k.allowance ?? 0, family.currency)}/{family.period}</span>
          </button>
        ))}
        <button className="btn" onClick={() => setEditingKid("new")}>+ Add kid</button>
        <div className="howto">
          <b>Setting up a kid's tablet</b>
          <ol>
            <li>Open this app's web address in Chrome on the tablet.</li>
            <li>Chrome menu (⋮) → <b>Add to Home screen</b> (or <b>Install app</b>).</li>
            <li>
              Open it and tap <b>I'm a kid</b>. Either tap <b>Sign in with my Google account</b> (if you added their Google
              email below), or enter family code <b className="code">{family.familyCode}</b>, their username and PIN.
            </li>
          </ol>
        </div>
      </section>

      <section className="card">
        <h2>Parents</h2>
        {parents.map((p) => (
          <div key={p.id} className="list-row static">
            <Avatar member={p} />
            <span className="grow"><b>{p.name}</b>{p.id === me.id && <span className="muted small"> (you)</span>}</span>
          </div>
        ))}
        {invite ? (
          <p>
            Have your partner open the app, choose <b>I'm a parent</b>, sign in with Google, pick <b>Join my partner</b>, and enter{" "}
            <b className="code">{invite}</b>. The code works once, within 48 hours.
          </p>
        ) : (
          <button className="btn secondary" onClick={() => api.createParentInvite({}).then((r) => setInvite(r.code)).catch((e) => setError(errorMessage(e)))}>
            Invite partner
          </button>
        )}
      </section>

      <section className="card stack">
        <h2>Allowance schedule</h2>
        <label>
          Allowance is paid every
          <select value={family.period} onChange={(e) => confirm("Switch the allowance period? The current period's progress starts fresh.") && updateFamily({ period: e.target.value })}>
            <option value="week">Week</option>
            <option value="month">Month</option>
          </select>
        </label>
        {family.period === "week" && (
          <label>
            Weeks start on
            <select
              value={family.weekStartsOn}
              onChange={(e) =>
                confirm("Change the day weeks start? The current week's progress starts fresh.") &&
                updateFamily({ weekStartsOn: Number(e.target.value) })
              }
            >
              {WEEKDAY_NAMES.map((day, i) => <option key={day} value={i}>{day}</option>)}
            </select>
            <span className="muted small">
              Each week runs {WEEKDAY_NAMES[family.weekStartsOn]} through {WEEKDAY_NAMES[(family.weekStartsOn + 6) % 7]}.
            </span>
          </label>
        )}
        <label>
          Family name
          <input defaultValue={family.name} onBlur={(e) => e.target.value.trim() && e.target.value !== family.name && updateFamily({ name: e.target.value.trim() })} />
        </label>
        <label>
          Time zone
          <input defaultValue={family.timezone} onBlur={(e) => e.target.value !== family.timezone && updateFamily({ timezone: e.target.value.trim() })} />
        </label>
        <label>
          Currency
          <select value={family.currency} onChange={(e) => updateFamily({ currency: e.target.value })}>
            {["USD", "CAD", "EUR", "GBP", "AUD", "MXN"].map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <ErrorText error={error} />
      </section>

      <button className="btn link" onClick={() => signOut(auth)}>Sign out ({auth.currentUser?.email})</button>

      {editingKid && <KidEditor kid={editingKid === "new" ? null : editingKid} onClose={() => setEditingKid(null)} />}
    </div>
  );
}

function KidEditor({ kid, onClose }: { kid: Member | null; onClose: () => void }) {
  const { familyId, family } = useFamily();
  const [name, setName] = useState(kid?.name ?? "");
  const [username, setUsername] = useState(kid?.username ?? "");
  const [pin, setPin] = useState("");
  const [allowance, setAllowance] = useState(String(kid?.allowance ?? 10));
  const [age, setAge] = useState(kid?.age ? String(kid.age) : "");
  const [googleEmail, setGoogleEmail] = useState(kid?.googleEmail ?? "");
  const [emoji, setEmoji] = useState(kid?.emoji ?? EMOJIS[Math.floor(Math.random() * EMOJIS.length)]);
  const [color, setColor] = useState(kid?.color ?? COLORS[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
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

  const save = () =>
    run(async () => {
      const amount = Math.max(0, Number(allowance) || 0);
      const ageNum = age ? Number(age) : undefined;
      if (!kid) {
        const u = normalizeUsername(username || name);
        if (!USERNAME_RE.test(u)) throw new Error("Username: 2-20 letters or numbers, no spaces.");
        if (!PIN_RE.test(pin)) throw new Error("PIN must be 4-8 digits.");
        const { memberId } = await api.createKid({ name: name.trim(), username: u, pin, allowance: amount, age: ageNum, emoji, color });
        if (googleEmail.trim()) await api.setKidGoogleEmail({ memberId, email: googleEmail.trim() });
        await api.syncPeriod({});
      } else {
        await updateDoc(doc(db, `families/${familyId}/members/${kid.id}`), {
          name: name.trim(),
          allowance: amount,
          emoji,
          color,
          ...(ageNum ? { age: ageNum } : {}),
        });
        if (pin) {
          if (!PIN_RE.test(pin)) throw new Error("PIN must be 4-8 digits.");
          await api.setKidPin({ memberId: kid.id, pin });
        }
        if (googleEmail.trim().toLowerCase() !== (kid.googleEmail ?? "")) {
          await api.setKidGoogleEmail({ memberId: kid.id, email: googleEmail.trim() });
        }
      }
    });

  return (
    <Modal title={kid ? `Edit ${kid.name}` : "Add a kid"} onClose={onClose}>
      <div className="stack">
        <div className="row">
          <Avatar member={{ emoji, color, name }} size={64} />
          <div className="grow emoji-grid">
            {EMOJIS.map((e) => (
              <button key={e} type="button" className={`emoji-btn ${e === emoji ? "on" : ""}`} onClick={() => setEmoji(e)}>{e}</button>
            ))}
          </div>
        </div>
        <div className="color-row">
          {COLORS.map((c) => (
            <button key={c} type="button" className={`color-dot ${c === color ? "on" : ""}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
          ))}
        </div>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
        </label>
        {!kid && (
          <label>
            Username for signing in
            <input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ""))} placeholder={normalizeUsername(name).replace(/[^a-z0-9]/g, "")} maxLength={20} autoCapitalize="none" />
          </label>
        )}
        <label>
          {kid ? "New PIN (leave blank to keep)" : "PIN (4-8 digits)"}
          <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} inputMode="numeric" maxLength={8} />
        </label>
        <label>
          Their Google account <span className="muted small">(optional, lets them tap “Sign in with Google”)</span>
          <input type="email" value={googleEmail} onChange={(e) => setGoogleEmail(e.target.value)} placeholder="name@gmail.com" autoCapitalize="none" />
        </label>
        <label>
          Full allowance per {family.period} ({family.currency})
          <input type="number" min={0} step={0.5} value={allowance} onChange={(e) => setAllowance(e.target.value)} />
        </label>
        <label>
          Age <span className="muted small">(helps the Chore Helper talk at the right level)</span>
          <input type="number" min={2} max={21} value={age} onChange={(e) => setAge(e.target.value)} />
        </label>
        <ErrorText error={error} />
        <div className="action-row">
          <button className="btn" disabled={busy || !name.trim()} onClick={save}>{busy ? "Saving…" : "Save"}</button>
          {kid && (
            <button
              className="btn link danger"
              disabled={busy}
              onClick={() => confirm(`Remove ${kid.name}? Their login is deleted; past records stay.`) && run(() => api.removeKid({ memberId: kid.id }))}
            >
              Remove
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
