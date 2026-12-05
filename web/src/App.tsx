import { signOut } from "firebase/auth";
import { useEffect, useState } from "react";
import type { UserDoc } from "../../shared/types";
import { Spinner } from "./components";
import { FamilyProvider, useAuthUser, useDoc, useFamily } from "./data";
import { auth, firebaseConfigured } from "./firebase";
import { clearKidInvite, clearParentInvite, emailLinkSignIn, pendingKidInvite, pendingParentInvite } from "./lib/signin";
import KidApp from "./kid/KidApp";
import Login from "./Login";
import Onboarding from "./Onboarding";
import ParentApp from "./parent/ParentApp";

export default function App() {
  if (!firebaseConfigured) {
    return (
      <div className="center-screen narrow">
        <h1>Almost there</h1>
        <p>
          Firebase isn't configured yet. Copy <code>web/.env.example</code> to <code>web/.env</code>, fill in your
          Firebase web app settings, and restart. See the README for step-by-step setup.
        </p>
      </div>
    );
  }
  return <AuthGate />;
}

function AuthGate() {
  const user = useAuthUser();
  const userDoc = useDoc<UserDoc>(user ? `users/${user.uid}` : null);
  // A magic sign-in link in the address bar finishes signing in first.
  const [linkDone, setLinkDone] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  useEffect(() => {
    emailLinkSignIn.then((err) => {
      setLinkError(err);
      setLinkDone(true);
    });
  }, []);

  if (user === undefined || !linkDone) return <Spinner label="Signing you in…" />;
  if (!user) return <Login linkError={linkError} />;
  if (userDoc === undefined) return <Spinner />;
  if (userDoc === null) return <Onboarding user={user} />;
  if (pendingKidInvite() || pendingParentInvite()) return <InviteWhileSignedIn email={user.email} />;

  return (
    <FamilyProvider user={user} userDoc={userDoc} loading={<Spinner label="Loading your family…" />}>
      <RoleRouter />
    </FamilyProvider>
  );
}

function RoleRouter() {
  const { me } = useFamily();
  return me.role === "parent" ? <ParentApp /> : <KidApp />;
}

/** A kid sign-in link opened on a device that's already signed in to a family. */
function InviteWhileSignedIn({ email }: { email: string | null }) {
  const [, rerender] = useState(0);
  return (
    <div className="login">
      <div className="login-card">
        <div className="logo">🔗</div>
        <h1>That's an invite link</h1>
        <p>This device is already signed in{email ? ` as ${email}` : ""}. Open the link on the other person's phone or tablet instead.</p>
        <button className="btn big" onClick={() => { clearKidInvite(); clearParentInvite(); rerender((n) => n + 1); }}>Keep me signed in</button>
        <button className="btn link" onClick={() => signOut(auth)}>Sign out and use the link on this device</button>
      </div>
    </div>
  );
}
