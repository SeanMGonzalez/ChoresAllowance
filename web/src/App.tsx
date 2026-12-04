import type { UserDoc } from "../../shared/types";
import { Spinner } from "./components";
import { FamilyProvider, useAuthUser, useDoc, useFamily } from "./data";
import { firebaseConfigured } from "./firebase";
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

  if (user === undefined) return <Spinner />;
  if (!user) return <Login />;
  if (userDoc === undefined) return <Spinner />;
  if (userDoc === null) return <Onboarding user={user} />;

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
