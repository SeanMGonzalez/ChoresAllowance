import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { useEffect, useState } from "react";
import { kidEmail, kidPassword, normalizeFamilyCode } from "../../shared/accounts";
import { ErrorText } from "./components";
import { api, auth, errorMessage } from "./firebase";
import { clearKidInvite, clearParentInvite, pendingKidInvite, pendingParentInvite, sendMagicLink, setSignInAs } from "./lib/signin";

const SAVED_CODE = "chores.familyCode";

async function googleSignIn(as: "kid" | "parent", setError: (e: string | null) => void, setBusy: (b: boolean) => void) {
  setSignInAs(as);
  setError(null);
  setBusy(true);
  try {
    await signInWithPopup(auth, new GoogleAuthProvider().setCustomParameters({ prompt: "select_account" }));
  } catch (e) {
    setError(errorMessage(e));
  } finally {
    setBusy(false);
  }
}

export default function Login({ linkError }: { linkError?: string | null }) {
  const [invite, setInvite] = useState(pendingKidInvite);
  const [partnerInvite, setPartnerInvite] = useState(pendingParentInvite);
  const [mode, setMode] = useState<"pick" | "kid">(() => (localStorage.getItem(SAVED_CODE) ? "kid" : "pick"));
  const [error, setError] = useState<string | null>(linkError ?? null);
  const [busy, setBusy] = useState(false);
  const [emailing, setEmailing] = useState(false);

  if (partnerInvite) {
    return (
      <PartnerInviteLogin
        code={partnerInvite}
        onSkip={() => {
          clearParentInvite();
          setPartnerInvite(null);
        }}
      />
    );
  }

  if (invite) {
    return (
      <KidInviteLogin
        code={invite}
        onSkip={() => {
          clearKidInvite();
          setInvite(null);
          setMode("kid");
        }}
      />
    );
  }

  const parentLogin = () => googleSignIn("parent", setError, setBusy);

  return (
    <div className="login">
      <div className="login-card">
        <div className="logo">✅</div>
        <h1>Chores</h1>
        {mode === "pick" ? (
          <>
            <p className="muted">Who's using this device?</p>
            <button className="btn big kid-btn" onClick={() => setMode("kid")}>🧒 I'm a kid</button>
            <button className="btn big secondary" onClick={parentLogin} disabled={busy}>
              🧑 I'm a parent (sign in with Google)
            </button>
            {emailing ? (
              <>
                <div className="or">parent, with email and password</div>
                <PasswordForm mode="signin" />
                <div className="or">or</div>
                <MagicLinkForm />
              </>
            ) : (
              <button className="btn link small" onClick={() => { setSignInAs("parent"); setEmailing(true); }}>
                Parent without Google? Sign in with email
              </button>
            )}
            <ErrorText error={error} />
          </>
        ) : (
          <KidLogin onBack={() => setMode("pick")} />
        )}
      </div>
    </div>
  );
}

function KidLogin({ onBack }: { onBack: () => void }) {
  const [code, setCode] = useState(() => localStorage.getItem(SAVED_CODE) ?? "");
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, kidEmail(username, code), kidPassword(pin));
      localStorage.setItem(SAVED_CODE, normalizeFamilyCode(code));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="stack">
      <button type="button" className="btn big kid-btn" disabled={busy} onClick={() => googleSignIn("kid", setError, setBusy)}>
        Sign in with my Google account
      </button>
      <div className="or">or use your family code and PIN</div>
      <label>
        Family code
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={6} autoCapitalize="characters" autoComplete="off" required />
      </label>
      <label>
        Your name
        <input value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoComplete="username" required />
      </label>
      <label>
        Secret PIN
        <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} inputMode="numeric" type="password" maxLength={8} autoComplete="current-password" required />
      </label>
      <ErrorText error={error} />
      <button className="btn big secondary" disabled={busy}>{busy ? "Checking…" : "Let's go! 🚀"}</button>
      <button type="button" className="btn link" onClick={onBack}>← Back</button>
    </form>
  );
}

/** A kid opened the sign-in link a parent sent: one button, no family setup. */
function KidInviteLogin({ code, onSkip }: { code: string; onSkip: () => void }) {
  const [info, setInfo] = useState<{ valid: boolean; kidName?: string; familyName?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.peekKidInvite({ code }).then(setInfo).catch(() => setInfo({ valid: false }));
  }, [code]);

  return (
    <div className="login">
      <div className="login-card">
        <div className="logo">✅</div>
        {!info ? (
          <p className="muted">Checking your link…</p>
        ) : info.valid ? (
          <>
            <h1>Hi{info.kidName ? ` ${info.kidName}` : " there"}! 👋</h1>
            <p>Sign in with your Google account to join <b>{info.familyName}</b>.</p>
            <button className="btn big kid-btn" disabled={busy} onClick={() => googleSignIn("kid", setError, setBusy)}>
              Sign in with my Google account
            </button>
            <ErrorText error={error} />
          </>
        ) : (
          <>
            <h1>Oops!</h1>
            <p>This sign-in link was already used or has expired. Ask your parent to send you a new one.</p>
          </>
        )}
        <button className="btn link" onClick={onSkip}>Use my family code and PIN instead</button>
      </div>
    </div>
  );
}

/** Firebase emails a link; opening it signs you in. */
function MagicLinkForm({ email: preset, joinCode }: { email?: string; joinCode?: string }) {
  const [email, setEmail] = useState(preset ?? "");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (sent) {
    return (
      <p className="howto">
        📬 Check <b>{email}</b> for an email with a sign-in link, and tap it on this device. (It may take a minute, and
        can land in spam.)
      </p>
    );
  }
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await sendMagicLink(email.trim().toLowerCase(), joinCode);
          setSent(true);
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoCapitalize="none" required />
      <ErrorText error={error} />
      <button className="btn secondary" disabled={busy || !email.trim()}>{busy ? "Sending…" : "Email me a sign-in link"}</button>
    </form>
  );
}

/** Opened a partner invite on a device that isn't signed in. */
function PartnerInviteLogin({ code, onSkip }: { code: string; onSkip: () => void }) {
  const [usePassword, setUsePassword] = useState(false);
  const [info, setInfo] = useState<{ valid: boolean; familyName?: string; invitedBy?: string | null; email?: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.peekParentInvite({ code }).then(setInfo).catch(() => setInfo({ valid: false }));
  }, [code]);
  return (
    <div className="login">
      <div className="login-card">
        <div className="logo">✅</div>
        {!info ? (
          <p className="muted">Checking your invite…</p>
        ) : info.valid ? (
          <>
            <h1>Welcome! 👋</h1>
            <p>
              {info.invitedBy ?? "Your partner"} invited you to help run <b>{info.familyName}</b> as a parent.
            </p>
            <button className="btn big" disabled={busy} onClick={() => googleSignIn("parent", setError, setBusy)}>
              Sign in with Google
            </button>
            <ErrorText error={error} />
            {usePassword ? (
              <>
                <div className="or">or make a password (your iPhone or browser can save it)</div>
                <PasswordForm mode="create" email={info.email ?? undefined} />
                <div className="or">or</div>
                <MagicLinkForm email={info.email ?? undefined} joinCode={code} />
              </>
            ) : (
              <button className="btn big secondary" onClick={() => { setSignInAs("parent"); setUsePassword(true); }}>
                Use email and a password instead
              </button>
            )}
          </>
        ) : (
          <>
            <h1>Oops!</h1>
            <p>This invite was already used or has expired. Ask your partner to send a new one.</p>
          </>
        )}
        <button className="btn link" onClick={onSkip}>Back</button>
      </div>
    </div>
  );
}

const authCode = (e: unknown) => String((e as { code?: string })?.code ?? "");

/**
 * Parent email + password. "create" (from a partner invite) makes the account, or
 * signs in if it already exists; "signin" is for later visits. Field names and
 * autocomplete hints let Safari / iCloud Keychain and Chrome suggest and save it.
 */
function PasswordForm({ mode, email: preset }: { mode: "create" | "signin"; email?: string }) {
  const [email, setEmail] = useState(preset ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNote(null);
    setSignInAs("parent");
    const addr = email.trim().toLowerCase();
    try {
      if (mode === "create") {
        try {
          await createUserWithEmailAndPassword(auth, addr, password);
        } catch (err) {
          if (authCode(err) !== "auth/email-already-in-use") throw err;
          await signInWithEmailAndPassword(auth, addr, password); // they made one before
        }
      } else {
        await signInWithEmailAndPassword(auth, addr, password);
      }
    } catch (err) {
      const code = authCode(err);
      if (code === "auth/weak-password") setError("Use at least 6 characters.");
      else if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
        setError(mode === "create"
          ? "There's already an account with this email, with a different password. Enter that password, or tap Forgot password."
          : "That email and password don't match. Try again, or tap Forgot password.");
      } else setError(errorMessage(err));
      setBusy(false);
    }
  };

  const forgot = async () => {
    setError(null);
    const addr = email.trim().toLowerCase();
    if (!addr) return setError("Type your email first.");
    try {
      await sendPasswordResetEmail(auth, addr);
      setNote(`📬 If there's an account for ${addr}, an email to reset the password is on its way.`);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <form className="stack" onSubmit={submit}>
      <input type="email" name="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoCapitalize="none" required />
      <input
        type="password"
        name="password"
        autoComplete={mode === "create" ? "new-password" : "current-password"}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder={mode === "create" ? "Make a password" : "Password"}
        minLength={6}
        required
      />
      <ErrorText error={error} />
      {note && <p className="small">{note}</p>}
      <button className="btn" disabled={busy || !email.trim() || !password}>{busy ? "Signing in…" : mode === "create" ? "Join with this password" : "Sign in"}</button>
      <button type="button" className="btn link small" onClick={forgot}>Forgot password?</button>
    </form>
  );
}
