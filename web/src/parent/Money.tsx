import { Avatar } from "../components";
import { useFamily } from "../data";
import MoneyHistory from "../MoneyHistory";

export default function Money() {
  const { kids, family } = useFamily();
  if (kids.length === 0) return <p className="muted">Add a kid in Settings first.</p>;
  return (
    <div className="stack">
      <p className="muted small">
        Earnings for the last few {family.period}s. Mark a {family.period} paid once you've handed over the money.
      </p>
      {kids.map((k) => (
        <section key={k.id} className="card">
          <div className="row">
            <Avatar member={k} />
            <h2 className="grow">{k.name}</h2>
          </div>
          <MoneyHistory kid={k} />
        </section>
      ))}
    </div>
  );
}
