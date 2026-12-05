import { signOut, type User } from "firebase/auth";
import { useEffect, useState } from "react";
import { WEEKDAY_NAMES } from "../../shared/dates";
import { ErrorText, Spinner } from "./components";
import { api, auth, errorMessage } from "./firebase";
import { clearKidInvite, clearParentInvite, pendingKidInvite, pendingParentInvite, setSignInAs, signInAs } from "./lib/signin";

/**
 * Signed in, but not part of a family yet. In order:
 * 1. They opened a kid sign-in link: join that kid's profile.
 * 2. A parent added this Google email to a kid's profile: join it.
 * 3. They said they're a kid: tell them to ask a parent. Kids never set up a family.
 * 4. Otherwise it's a parent: start a family or join their partner.
 */
export default function Onboarding({ user }: { user: User }) {
  const [view, setView] = useState<"checking" | "kid" | "parent">("checking");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const notLinked = (e?: unknown) => {
      if (cancelled) return;
      if (e) setError(errorMessage(e));
      setView(signInAs() === "parent" && !e ? "parent" : "kid");
    };
    setView("checking");
    const parentInvite = pendingParentInvite();
    const invite = pendingKidInvite();
    // On success, users/{uid} now exists and App moves on to the family.
    // Forget the link before using it: the family can load the moment it works.
    if (parentInvite) clearParentInvite();
    if (invite) clearKidInvite();
    const done = parentInvite
      ? api.joinFamily({ inviteCode: parentInvite }).catch((e) => {
          if (cancelled) return;
          setError(errorMessage(e));
          setView("parent");
        })
      : invite
      ? api.redeemKidInvite({ code: invite }).catch(notLinked)
      : api.claimKidAccount({}).then((r) => !r.linked && notLinked(), () => notLinked());
    void done;
    return () => {
      cancelled = true;
    };
  }, [user.uid, attempt]);

  if (view === "checking") return <Spinner label="Signing you in…" />;
  if (view === "parent") return <ParentOnboarding user={user} initialError={error} onKid={() => setView("kid")} />;
  return (
    <KidNotLinked
      user={user}
      error={error}
      onRetry={() => {
        setError(null);
        setAttempt((n) => n + 1);
      }}
      onParent={() => {
        setSignInAs("parent");
        setView("parent");
      }}
    />
  );
}

function KidNotLinked({ user, error, onRetry, onParent }: { user: User; error: string | null; onRetry: () => void; onParent: () => void }) {
  const [parentEmail, setParentEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setSendError(null);
    try {
      await api.requestToJoin({ parentEmail: parentEmail.trim() });
      setSent(parentEmail.trim());
    } catch (err) {
      setSendError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="login-card">
        <div className="logo">🧒</div>
        <h1>Almost there!</h1>
        {error && <ErrorText error={error} />}
        <p>
          You're signed in as <b>{user.email}</b>, but you're not in a family yet.
        </p>
        {sent ? (
          <div className="howto">
            <b>Request sent! 🎉</b>
            <p>
              Ask your parent to open the Chores app. They'll see that you want to join and tap <b>Approve</b>. If they
              don't see it, check that <b>{sent}</b> is the email they sign in with.
            </p>
            <p className="muted small">This screen moves on by itself once they approve.</p>
          </div>
        ) : (
          <form className="stack" onSubmit={send}>
            <b>Ask your parent to add you</b>
            <label>
              Your parent's email
              <input type="email" value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} placeholder="the one they use for Chores" autoCapitalize="none" required />
            </label>
            <ErrorText error={sendError} />
            <button className="btn big kid-btn" disabled={busy || !parentEmail.trim()}>{busy ? "Sending…" : "Send request"}</button>
          </form>
        )}
        <p className="muted small">Or your parent can invite <b>{user.email}</b> from their app.</p>
        <button className="btn link" onClick={onRetry}>Check again</button>
        <button className="btn link" onClick={() => signOut(auth)}>Sign out</button>
        <button className="btn link small muted" onClick={onParent}>I'm a parent setting up a family</button>
      </div>
    </div>
  );
}

function ParentOnboarding({ user, initialError, onKid }: { user: User; initialError?: string | null; onKid: () => void }) {
  const [mode, setMode] = useState<"create" | "join">("create");
  const [name, setName] = useState(user.displayName?.split(" ")[0] ?? "");
  const [familyName, setFamilyName] = useState(user.displayName ? `The ${user.displayName.split(" ").slice(-1)[0]} Family` : "");
  const [period, setPeriod] = useState<"week" | "month">("week");
  const [weekStartsOn, setWeekStartsOn] = useState(1);
  const [invite, setInvite] = useState("");
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
      // users/{uid} now exists; App's live subscription moves us forward.
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="login-card wide">
        <h1>Welcome!</h1>
        <div className="segmented">
          <button className={mode === "create" ? "on" : ""} onClick={() => setMode("create")}>Start a new family</button>
          <button className={mode === "join" ? "on" : ""} onClick={() => setMode("join")}>Join my partner</button>
        </div>

        <label>
          Your name (what the kids call you)
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Dad, Mom, Papa…" />
        </label>

        {mode === "create" ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              run(() =>
                api.createFamily({
                  familyName,
                  parentName: name,
                  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                  period,
                  weekStartsOn,
                  currency: "USD",
                }),
              );
            }}
          >
            <label>
              Family name
              <input value={familyName} onChange={(e) => setFamilyName(e.target.value)} required />
            </label>
            <label>
              Allowance is paid every…
              <select value={period} onChange={(e) => setPeriod(e.target.value as "week" | "month")}>
                <option value="week">Week</option>
                <option value="month">Month</option>
              </select>
            </label>
            {period === "week" && (
              <label>
                Weeks start on
                <select value={weekStartsOn} onChange={(e) => setWeekStartsOn(Number(e.target.value))}>
                  {WEEKDAY_NAMES.map((day, i) => <option key={day} value={i}>{day}</option>)}
                </select>
              </label>
            )}
            <ErrorText error={error} />
            <button className="btn big" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create family"}</button>
          </form>
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => api.joinFamily({ inviteCode: invite, name }));
            }}
          >
            <label>
              Invite code from your partner
              <input value={invite} onChange={(e) => setInvite(e.target.value.toUpperCase())} maxLength={8} autoCapitalize="characters" required />
            </label>
            <p className="small muted">Your partner can make one under Settings → Parents → Invite.</p>
            <ErrorText error={error} />
            <button className="btn big" disabled={busy || !name.trim()}>{busy ? "Joining…" : "Join family"}</button>
          </form>
        )}

        <button className="btn link" onClick={() => signOut(auth)}>Sign out ({user.email})</button>
        <button className="btn link small muted" onClick={onKid}>I'm a kid</button>
      </div>
    </div>
  );
}
