import { useState } from "react";
import { useFamily, useSubmitted } from "../data";
import Board from "./Board";
import JoinRequests from "./JoinRequests";
import NoChoresNudge from "./NoChoresNudge";
import ChoresAdmin from "./ChoresAdmin";
import Money from "./Money";
import Review from "./Review";
import Settings from "./Settings";

type Tab = "review" | "kids" | "chores" | "money" | "settings";

export default function ParentApp() {
  const { family, kids } = useFamily();
  const submitted = useSubmitted();
  const [tab, setTab] = useState<Tab>(() => (kids.length === 0 ? "settings" : "review"));
  const pending = submitted?.length ?? 0;

  const tabs: Array<{ id: Tab; label: string; icon: string; badge?: number }> = [
    { id: "review", label: "To check", icon: "🔍", badge: pending },
    { id: "kids", label: "Kids", icon: "🧒" },
    { id: "chores", label: "Chores", icon: "📋" },
    { id: "money", label: "Money", icon: "💰" },
    { id: "settings", label: "Settings", icon: "⚙️" },
  ];

  return (
    <div className="parent-app">
      <header className="parent-header">
        <h1>{family.name}</h1>
      </header>
      <main className="parent-main">
        <JoinRequests />
        <NoChoresNudge onAddChores={() => setTab("chores")} />
        {tab === "review" && <Review submitted={submitted} />}
        {tab === "kids" && <Board />}
        {tab === "chores" && <ChoresAdmin />}
        {tab === "money" && <Money />}
        {tab === "settings" && <Settings />}
      </main>
      <nav className="tabbar">
        {tabs.map((t) => (
          <button key={t.id} className={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)}>
            <span className="tab-icon">
              {t.icon}
              {!!t.badge && <span className="tab-badge">{t.badge}</span>}
            </span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
