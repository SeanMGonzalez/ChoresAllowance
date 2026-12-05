import { signOut } from "firebase/auth";
import { doc, updateDoc } from "firebase/firestore";
import { useEffect, useState } from "react";
import { normalizeUsername, PIN_RE, USERNAME_RE } from "../../../shared/accounts";
import { WEEKDAY_NAMES } from "../../../shared/dates";
import { formatMoney } from "../../../shared/points";
import type { Member } from "../../../shared/types";
import { Avatar, ErrorText, Modal } from "../components";
import { useFamily, usePendingInvites, usePendingPartnerInvites } from "../data";
import { api, auth, db, errorMessage } from "../firebase";
import { kidInviteUrl, parentInviteUrl, sendMagicLink } from "../lib/signin";

const EMOJIS = ["🦖", "🦊", "🐼", "🐯", "🦁", "🐸", "🐙", "🦄", "🐶", "🐱", "🚀", "⚽", "🏀", "🎮", "🦈", "🐲"];
const COLORS = ["#16a34a", "#2563eb", "#dc2626", "#9333ea", "#ea580c", "#0891b2", "#db2777", "#ca8a04"];

export default function Settings() {
  const { family, familyId, kids, members, me } = useFamily();
  const parents = members.filter((m) => m.role === "parent");
  const [editingKid, setEditingKid] = useState<Member | "new" | null>(null);
  const [linkFor, setLinkFor] = useState<(NewKid & { isNew?: boolean }) | null>(null);
  const [inviting, setInviting] = useState(false);
  const [invitingPartner, setInvitingPartner] = useState(false);
  const partnerInvites = usePendingPartnerInvites();
  const pendingInvites = usePendingInvites();
  const [error, setError] = useState<string | null>(null);

  const updateFamily = (patch: Record<string, unknown>) =>
    updateDoc(doc(db, `families/${familyId}`), patch).then(() => api.syncPeriod({})).catch((e) => setError(errorMessage(e)));

  return (
    <div className="stack">
      <section className="card">
        <h2>Kids</h2>
        {kids.length === 0 && !pendingInvites?.length && (
          <p className="muted">Invite each of your kids with their Gmail address. They sign in with it on their tablet, and that's it.</p>
        )}
        {kids.map((k) => (
          <div key={k.id} className="kid-row-wrap">
            <button className="list-row" onClick={() => setEditingKid(k)}>
              <Avatar member={k} />
              <span className="grow">
                <b>{k.name}</b>
                <span className="muted small"> · {signInText(k)}</span>
              </span>
              <span>{formatMoney(k.allowance ?? 0, family.currency)}/{family.period}</span>
            </button>
            {!k.googleUid && (
              <button className="btn secondary small" onClick={() => setLinkFor({ id: k.id, name: k.name, googleEmail: k.googleEmail })}>🔗 Sign-in link</button>
            )}
          </div>
        ))}
        {pendingInvites?.map((i) => (
          <div key={i.id} className="kid-row-wrap">
            <div className="list-row static">
              <span className="avatar-placeholder">✉️</span>
              <span className="grow">
                <b>{i.email}</b>
                <span className="muted small"> · invited, waiting for them to tap the link</span>
              </span>
            </div>
            <button
              className="btn secondary small"
              onClick={() => sendMagicLink(i.email!, undefined, false, i.id).then(() => alert(`Sent again to ${i.email}.`), () => { window.location.href = inviteMailto(i.email!, i.id); })}
            >
              Resend
            </button>
            <button className="btn link small" onClick={() => api.cancelKidInvite({ code: i.id }).catch((e) => setError(errorMessage(e)))}>Cancel</button>
          </div>
        ))}
        <button className="btn" onClick={() => setInviting(true)}>✉️ Invite a kid</button>
        <p className="muted small">
          Or your kid can ask to join: on their tablet, <b>I'm a kid</b> → sign in with Google → type your email. You tap Approve.{" "}
          No Google account? <button className="btn link inline" onClick={() => setEditingKid("new")}>Add a kid with a PIN instead</button>.
        </p>
      </section>

      <section className="card">
        <h2>Parents</h2>
        {parents.map((p) => (
          <div key={p.id} className="kid-row-wrap">
            <div className="list-row static">
              <Avatar member={p} />
              <span className="grow"><b>{p.name}</b>{p.id === me.id && <span className="muted small"> (you)</span>}</span>
            </div>
            <button
              className="btn link small"
              onClick={() => {
                const name = window.prompt("What do the kids call them?", p.name)?.trim();
                if (name && name !== p.name) updateDoc(doc(db, `families/${familyId}/members/${p.id}`), { name: name.slice(0, 40) }).catch((e) => setError(errorMessage(e)));
              }}
            >
              Rename
            </button>
          </div>
        ))}
        {partnerInvites?.map((i) => (
          <div key={i.id} className="kid-row-wrap">
            <div className="list-row static">
              <span className="avatar-placeholder">✉️</span>
              <span className="grow">
                <b>{i.name ? `${i.name} (${i.email})` : i.email}</b>
                <span className="muted small"> · invited, waiting for them to click the link</span>
              </span>
            </div>
            <button className="btn secondary small" onClick={() => sendMagicLink(i.email!, i.id, false).then(() => alert(`Sent again to ${i.email}.`), (e) => setError(errorMessage(e)))}>
              Resend
            </button>
            <button className="btn link small" onClick={() => api.cancelParentInvite({ code: i.id }).catch((e) => setError(errorMessage(e)))}>Cancel</button>
          </div>
        ))}
        {parents.length < 2 && !partnerInvites?.length && (
          <button className="btn secondary" onClick={() => setInvitingPartner(true)}>✉️ Invite your partner</button>
        )}
        <ErrorText error={error} />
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

      {invitingPartner && <InvitePartnerSheet onClose={() => setInvitingPartner(false)} />}
      {inviting && <InviteKidSheet onClose={() => setInviting(false)} />}
      {linkFor && <KidLinkSheet kid={linkFor} isNew={linkFor.isNew} onClose={() => setLinkFor(null)} />}
      {editingKid && <KidEditor kid={editingKid === "new" ? null : editingKid} onClose={(added) => {
            setEditingKid(null);
            if (added) setLinkFor({ ...added, isNew: true });
          }} />}
    </div>
  );
}

function signInText(k: Member) {
  const ways = [k.googleEmail && `Google (${k.googleEmail}${k.googleUid ? "" : ", not signed in yet"})`, k.username && `PIN as “${k.username}”`].filter(Boolean);
  return ways.length ? `signs in with ${ways.join(" or ")}` : "not signed in yet: tap 🔗";
}

function inviteMailto(email: string, code: string) {
  const link = kidInviteUrl(code);
  const body = `Hi! Open this link on your tablet and sign in with your Google account (${email}) to see your chores:\n\n${link}\n\nOr just open ${window.location.origin}, tap "I'm a kid", and sign in with ${email}.`;
  return `mailto:${email}?subject=${encodeURIComponent("Join our family on Chores")}&body=${encodeURIComponent(body)}`;
}

/**
 * Invite a partner by email: Firebase emails them a sign-in link, and clicking it
 * makes them a parent here. If Firebase can't send it, the parent sends the link.
 */
function InvitePartnerSheet({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [result, setResult] = useState<{ email: string; code: string; sent: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const to = email.trim().toLowerCase();
      const { code } = await api.inviteParentByEmail({ email: to, ...(name.trim() ? { name: name.trim() } : {}) });
      const sent = await sendMagicLink(to, code, false).then(() => true, (err) => {
        console.warn("magic link failed", err);
        return false;
      });
      setResult({ email: to, code, sent });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    const link = parentInviteUrl(result.code);
    const mailto = `mailto:${result.email}?subject=${encodeURIComponent("Help me run our family's Chores app")}&body=${encodeURIComponent(`Tap this to join as a parent:\n\n${link}`)}`;
    return (
      <Modal title="Invite your partner" onClose={onClose}>
        <div className="stack">
          {result.sent ? (
            <p>
              <b>Sent! 📬</b> {result.email} will get an email with a sign-in link. When they tap it, they're in as a
              parent. (Ask them to check spam if it doesn't show up in a minute.)
            </p>
          ) : (
            <p>
              <b>Almost.</b> The app couldn't email the link itself, so send it yourself: they tap it and sign in with Google.
            </p>
          )}
          <div className="action-row">
            {!result.sent && <a className="btn" href={mailto}>✉️ Email it to {result.email}</a>}
            <button className={result.sent ? "btn" : "btn secondary"} onClick={onClose}>Done</button>
          </div>
          <p className="muted small">They can also just open the app and sign in with Google as {result.email}.</p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Invite your partner" onClose={onClose}>
      <form className="stack" onSubmit={send}>
        <label>
          Their email address
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" autoCapitalize="none" autoFocus required />
        </label>
        <label>
          What the kids call them <span className="muted small">(optional)</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Mom, Papa…" maxLength={40} />
        </label>
        <ErrorText error={error} />
        <button className="btn big" disabled={busy || !email.trim()}>{busy ? "Sending…" : "✉️ Send invite"}</button>
      </form>
    </Modal>
  );
}

/** Invite a kid with just their Gmail address. Their name comes from their Google account. */
function InviteKidSheet({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<{ email: string; code: string; emailed: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const to = email.trim().toLowerCase();
      const { code } = await api.inviteKidByEmail({ email: to });
      // Firebase emails them a sign-in link; if it can't, the parent sends the link from their own email.
      const emailed = await sendMagicLink(to, undefined, false, code).then(() => true, (err) => {
        console.warn("magic link failed", err);
        return false;
      });
      setSent({ email: to, code, emailed });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Invite a kid" onClose={onClose}>
      {sent ? (
        <div className="stack">
          {sent.emailed ? (
            <p>
              <b>Sent! 📬</b> {sent.email} will get an email with a sign-in link. When they tap it on their tablet,
              they're in. (Ask them to check spam if it doesn't show up in a minute.)
            </p>
          ) : (
            <p>
              <b>Almost.</b> The app couldn't email the link itself, so send it from your email:
            </p>
          )}
          <p>
            On their tablet they open the link, or just open the app, tap <b>I'm a kid</b>, and sign in with {sent.email}.
            They show up under Kids with the name on their Google account, and get the chores your other kids share.
          </p>
          <div className="action-row">
            {!sent.emailed && <a className="btn" href={inviteMailto(sent.email, sent.code)}>✉️ Email it to {sent.email}</a>}
            <button className={sent.emailed ? "btn" : "btn secondary"} onClick={onClose}>Done</button>
          </div>
        </div>
      ) : (
        <form className="stack" onSubmit={send}>
          <label>
            Their Gmail address
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" autoCapitalize="none" autoFocus required />
          </label>
          <ErrorText error={error} />
          <button className="btn big" disabled={busy || !email.trim()}>{busy ? "Sending…" : "✉️ Send invite"}</button>
          <p className="muted small">That's all. You can set their allowance and chores after they join.</p>
        </form>
      )}
    </Modal>
  );
}

type NewKid = { id: string; name: string; googleEmail?: string };

/**
 * Gets a kid signed in: emails (or otherwise sends) a one-time link. Opening it and
 * signing in with Google joins that Google account to the family as this kid.
 */
function KidLinkSheet({ kid, isNew, onClose }: { kid: NewKid; isNew?: boolean; onClose: () => void }) {
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator.share === "function";

  useEffect(() => {
    api.createKidInvite({ memberId: kid.id }).then((r) => setLink(kidInviteUrl(r.code))).catch((e) => setError(errorMessage(e)));
  }, [kid.id]);

  const message = link
    ? `Hi ${kid.name}! Open this link on your tablet and sign in with your Google account${kid.googleEmail ? ` (${kid.googleEmail})` : ""} to see your chores:\n\n${link}\n\nThe link works once, within 7 days.`
    : "";
  const mailto = kid.googleEmail
    ? `mailto:${kid.googleEmail}?subject=${encodeURIComponent("Your Chores sign-in link")}&body=${encodeURIComponent(message)}`
    : null;

  const share = async () => {
    if (!link) return;
    if (canShare) {
      await navigator.share({ title: "Your Chores sign-in link", text: message.replace(link, "").trim(), url: link }).catch(() => undefined);
    } else {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    }
  };

  return (
    <Modal title={isNew ? `${kid.name} is added! ✅` : `Get ${kid.name} signed in`} onClose={onClose}>
      <div className="stack">
        <p>
          Send {kid.name} this sign-in link. On their tablet they open it in Chrome and tap <b>Sign in with my Google
          account</b>. That's all: they join your family as {kid.name} and stay signed in.
        </p>
        <ErrorText error={error} />
        {link ? (
          <>
            <div className="action-row">
              {mailto && <a className="btn" href={mailto}>✉️ Email it to {kid.googleEmail}</a>}
              <button className={mailto ? "btn secondary" : "btn"} onClick={share}>
                {canShare ? "Send another way…" : copied ? "Copied ✓" : "Copy link"}
              </button>
            </div>
            <input readOnly value={link} onFocus={(e) => e.target.select()} />
            <p className="muted small">
              The link works once, within 7 days.
              {kid.googleEmail && <> {kid.name} can also just open the app, tap <b>I'm a kid</b>, and sign in with {kid.googleEmail}.</>}
            </p>
          </>
        ) : (
          !error && <p className="muted">Making a link…</p>
        )}
      </div>
    </Modal>
  );
}

function KidEditor({ kid, onClose }: { kid: Member | null; onClose: (added?: NewKid) => void }) {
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

  const run = async (fn: () => Promise<NewKid | void>) => {
    setBusy(true);
    setError(null);
    try {
      const added = await fn();
      onClose(added ?? undefined);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const checkPin = () => {
    if (!pin) return;
    if (!PIN_RE.test(pin)) throw new Error("PIN must be 4-8 digits.");
    const u = normalizeUsername(username || name).replace(/[^a-z0-9]/g, "");
    if (!kid?.username && !USERNAME_RE.test(u)) throw new Error("Username: 2-20 letters or numbers, no spaces.");
    return u;
  };

  const save = () =>
    run(async () => {
      const amount = Math.max(0, Number(allowance) || 0);
      const ageNum = age ? Number(age) : undefined;
      const email = googleEmail.trim().toLowerCase();
      const u = checkPin();
      if (!kid) {
        const { memberId } = await api.createKid({ name: name.trim(), allowance: amount, age: ageNum, emoji, color, ...(u ? { pin, username: u } : {}) });
        if (email) await api.setKidGoogleEmail({ memberId, email });
        await api.syncPeriod({});
        return { id: memberId, name: name.trim(), googleEmail: email || undefined };
      }
      await updateDoc(doc(db, `families/${familyId}/members/${kid.id}`), {
        name: name.trim(),
        allowance: amount,
        emoji,
        color,
        ...(ageNum ? { age: ageNum } : {}),
      });
      if (u) await api.setKidPin({ memberId: kid.id, pin, username: u });
      if (email !== (kid.googleEmail ?? "")) await api.setKidGoogleEmail({ memberId: kid.id, email });
    });

  return (
    <Modal title={kid ? `Edit ${kid.name}` : "Add a kid"} onClose={() => onClose()}>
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
        <label>
          Their Google (Gmail) address <span className="muted small">(they sign in with it)</span>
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
        <details className="more" open={!!kid?.username}>
          <summary>Backup sign-in with a PIN <span className="muted small">(optional)</span></summary>
          <div className="stack">
            {!kid?.username && (
              <label>
                Username
                <input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9]/g, ""))} placeholder={normalizeUsername(name).replace(/[^a-z0-9]/g, "")} maxLength={20} autoCapitalize="none" />
              </label>
            )}
            <label>
              {kid?.username ? `New PIN for “${kid.username}” (leave blank to keep)` : "PIN (4-8 digits)"}
              <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} inputMode="numeric" maxLength={8} />
            </label>
            <span className="muted small">For a tablet without a Google account: tap I'm a kid, then family code {family.familyCode}, username and PIN.</span>
          </div>
        </details>
        <ErrorText error={error} />
        <div className="action-row">
          <button className="btn" disabled={busy || !name.trim()} onClick={save}>{busy ? "Saving…" : "Save"}</button>
          {kid && (
            <button
              className="btn link danger"
              disabled={busy}
              onClick={() => confirm(`Remove ${kid.name}? Their login is deleted; past records stay.`) && run(async () => { await api.removeKid({ memberId: kid.id }); })}
            >
              Remove
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
