import { useConfirm } from "../../Confirm";
import { fmt } from "@/lib/format";
import type { Pending } from "@/lib/outbox";

// What the server wouldn't take: it stays on this phone, out of the totals, until it is retried, edited or discarded.
export default function Refused({ items, onRetry, onEdit, onDiscard }: { items: Pending[]; onRetry: (p: Pending) => void; onEdit: (p: Pending) => void; onDiscard: (p: Pending) => void }) {
  const [ask, askUi] = useConfirm();
  if (items.length === 0) return null;
  const btn = "min-h-[44px] rounded-xl border px-4 font-medium";
  return (
    <section aria-label="Not saved" className="space-y-2 rounded-2xl border-2 border-negative bg-surface p-3 text-sm">
      <p role="alert" className="font-semibold text-negative">{items.length === 1 ? "1 thing couldn't be saved" : `${items.length} things couldn't be saved`}</p>
      <ul className="space-y-3">
        {items.map((p) => (
          <li key={p.ref} className="space-y-2">
            <p className="[overflow-wrap:anywhere]">
              <b>{String(p.args.p_description)}</b>
              {p.op !== "settle" && ` · ${fmt(p.args.p_amount_cents as number, p.args.p_currency as string)}`}
              <span className="block text-subtle">{p.error}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btn} onClick={() => onRetry(p)}>Retry</button>
              {p.op !== "settle" && <button type="button" className={btn} onClick={() => onEdit(p)}>Edit</button>}
              <button type="button" className={btn} onClick={async () => { if (await ask(`Discard "${p.args.p_description}"? It was never saved.`, "Discard")) onDiscard(p); }}>Discard</button>
            </div>
          </li>
        ))}
      </ul>
      {askUi}
    </section>
  );
}
