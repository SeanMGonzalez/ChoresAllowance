import { signOut, type User } from "firebase/auth";
import { useEffect, useState } from "react";
import { WEEKDAY_NAMES } from "../../shared/dates";
import { ErrorText, Spinner } from "./components";
import { api, auth, errorMessage } from "./firebase";

export default function Onboarding({ user }: { user: User }) {
  // A kid whose Google account a parent linked lands here on first sign-in.
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    let cancelled = false;
    api
      .claimKidAccount({})
      .then((r) => !r.linked && !cancelled && setChecking(false))
      .catch(() => !cancelled && setChecking(false));
    return () => {
      cancelled = true;
    };
  }, [user.uid]);
  if (checking) return <Spinner label="Signing you in…" />;
  return <ParentOnboarding user={user} />;
}

function ParentOnboarding({ user }: { user: User }) {
  const [mode, setMode] = useState<"create" | "join">("create");
  const [name, setName] = useState(user.displayName?.split(" ")[0] ?? "");
  const [familyName, setFamilyName] = useState(user.displayName ? `The ${user.displayName.split(" ").slice(-1)[0]} Family` : "");
  const [period, setPeriod] = useState<"week" | "month">("week");
  const [weekStartsOn, setWeekStartsOn] = useState(1);
  const [invite, setInvite] = useState("");
  const [error, setError] = useState<string | null>(null);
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
        <p className="hint small">
          🧒 <b>Kids:</b> if you see this, a parent still needs to add <b>{user.email}</b> to your profile in Settings.
          Sign out below and use your name and PIN for now.
        </p>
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
      </div>
    </div>
  );
}
