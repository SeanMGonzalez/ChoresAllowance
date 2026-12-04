import { GoogleAuthProvider, signInWithEmailAndPassword, signInWithPopup } from "firebase/auth";
import { useState } from "react";
import { kidEmail, kidPassword, normalizeFamilyCode } from "../../shared/accounts";
import { ErrorText } from "./components";
import { auth, errorMessage } from "./firebase";

const SAVED_CODE = "chores.familyCode";

async function googleSignIn(setError: (e: string | null) => void, setBusy: (b: boolean) => void) {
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

export default function Login() {
  const [mode, setMode] = useState<"pick" | "kid">(() => (localStorage.getItem(SAVED_CODE) ? "kid" : "pick"));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parentLogin = () => googleSignIn(setError, setBusy);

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
      <button type="button" className="btn big kid-btn" disabled={busy} onClick={() => googleSignIn(setError, setBusy)}>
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
