import { stats } from "@/lib/stats";
import { categoryLabel } from "@/lib/categories";
import { fmt } from "@/lib/format";
import type { ExpenseRow, Member } from "@/lib/types";

// A ring showing what share of all spending this category is.
function Ring({ pct }: { pct: number }) {
  const r = 16, c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 40 40" className="size-11 shrink-0 -rotate-90" aria-hidden>
      <circle cx="20" cy="20" r={r} fill="none" strokeWidth="5" className="stroke-muted-strong" />
      <circle cx="20" cy="20" r={r} fill="none" strokeWidth="5" strokeLinecap="round" className="stroke-primary" strokeDasharray={`${(pct / 100) * c} ${c}`} />
    </svg>
  );
}

function Bars({ rows, cur }: { rows: [string, number][]; cur: string }) {
  const max = Math.max(1, ...rows.map(([, v]) => v));
  return (
    <ul className="space-y-1">
      {rows.map(([k, v]) => (
        <li key={k}>
          <div className="flex justify-between"><span>{k}</span><span>{fmt(v, cur)}</span></div>
          <div className="h-2 rounded-xl bg-muted-strong"><div className="h-2 rounded-xl bg-primary" style={{ width: `${(v / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

export default function Stats({ expenses, members, cur, budget }: { expenses: ExpenseRow[]; members: Member[]; cur: string; budget: number | null }) {
  if (expenses.length === 0) return null;
  const s = stats(expenses);
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? "?";
  return (
    <div className="space-y-3 text-sm">
      <p className="rounded-2xl bg-surface p-4 text-base shadow-sm"><span className="text-subtle">Total spent</span><br /><b className="text-2xl tabular-nums">{fmt(s.total, cur)}</b></p>
      <div className="space-y-3">
        {budget && (
          <div className="rounded-2xl bg-surface p-4 shadow-sm">
            <h3 className="mb-2 font-semibold">Budget</h3>
            <div className="flex justify-between"><span>{fmt(s.total, cur)} of {fmt(budget, cur)}</span>
              <span className={s.total > budget ? "text-negative" : ""}>{s.total > budget ? `${fmt(s.total - budget, cur)} over` : `${fmt(budget - s.total, cur)} left`}</span></div>
            <div className="h-2 rounded-xl bg-muted-strong"><div className={`h-2 rounded ${s.total > budget ? "bg-negative" : "bg-primary"}`} style={{ width: `${Math.min(100, (s.total / budget) * 100)}%` }} /></div>
          </div>
        )}
        <div className="space-y-2">
          <h3 className="px-1 font-semibold">By category</h3>
          {Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
            const items = expenses.filter((x) => x.category === k).sort((a, b) => b.spent_on.localeCompare(a.spent_on));
            const pct = s.total ? Math.round((v / s.total) * 100) : 0;
            return (
              <details key={k} className="group rounded-2xl bg-surface p-4 shadow-sm">
                <summary className="flex cursor-pointer list-none items-center gap-3">
                  <Ring pct={pct} />
                  <span className="min-w-0 flex-1"><span className="block font-semibold">{categoryLabel(k)}</span><span className="block text-xs text-subtle">{pct}% · {items.length} expense{items.length === 1 ? "" : "s"}</span></span>
                  <span className="font-semibold tabular-nums">{fmt(v, cur)}</span>
                  <span className="opacity-40 transition-transform group-open:rotate-90" aria-hidden>›</span>
                </summary>
                <ul className="mt-3 divide-y divide-line border-t">
                  {items.map((x) => (
                    <li key={x.id} className="flex justify-between gap-2 py-2"><span className="min-w-0 truncate">{x.description}<span className="text-subtle"> · {x.spent_on}</span></span><span className="shrink-0 tabular-nums">{fmt(x.amount_trip_cents, cur)}</span></li>
                  ))}
                </ul>
              </details>
            );
          })}
        </div>
        <div className="rounded-2xl bg-surface p-4 shadow-sm"><h3 className="mb-2 font-semibold">Each person&apos;s share of the costs</h3>
          <Bars cur={cur} rows={members.map((m) => [m.name, s.share[m.id] ?? 0] as [string, number]).sort((a, b) => b[1] - a[1])} /></div>
        <div className="rounded-2xl bg-surface p-4 shadow-sm"><h3 className="mb-2 font-semibold">Paid out of pocket</h3>
          <Bars cur={cur} rows={Object.entries(s.paid).sort((a, b) => b[1] - a[1]).map(([k, v]) => [name(k), v])} /></div>
        <div className="rounded-2xl bg-surface p-4 shadow-sm"><h3 className="mb-2 font-semibold">By day</h3>
          <Bars cur={cur} rows={Object.entries(s.byDay).sort()} /></div>
      </div>
    </div>
  );
}
