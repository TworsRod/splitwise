import { daysLeft, daysSoFar, stats } from "@/lib/stats";
import { categoryName } from "@/lib/categories";
import CatIcon from "../../CatIcon";
import Money from "../../Money";
import { fmt } from "@/lib/format";
import { dayLabel } from "@/lib/expenseView";
import type { ExpenseRow, Member } from "@/lib/types";

// each category gets its own colour in the bar, in a fixed order so it doesn't shuffle when numbers change
const HUES = [190, 25, 270, 150, 320, 220, 50, 0, 100, 290, 170, 340];
const swatch = (i: number) => `hsl(${HUES[i % HUES.length]} 55% 48%)`;

function Bars({ rows, cur, extra }: { rows: [string, number][]; cur: string; extra?: (v: number) => string }) {
  const max = Math.max(1, ...rows.map(([, v]) => v));
  return (
    <ul className="space-y-1">
      {rows.map(([k, v]) => (
        <li key={k}>
          <div className="flex justify-between gap-2"><span className="min-w-0 [overflow-wrap:anywhere]">{k}</span><span className="shrink-0 text-right">{fmt(v, cur)}{extra && <span className="text-subtle"> · {extra(v)}</span>}</span></div>
          <div className="h-2 rounded-xl bg-muted-strong"><div className="h-2 rounded-xl bg-primary" style={{ width: `${(v / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

export default function Stats({ expenses, members, cur, budget, startOn, endOn }: { expenses: ExpenseRow[]; members: Member[]; cur: string; budget: number | null; startOn?: string | null; endOn?: string | null }) {
  if (expenses.length === 0) return null;
  const s = stats(expenses);
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? "?";
  const today = new Date().toLocaleDateString("en-CA"); // yyyy-mm-dd in the phone's own time zone
  const days = daysSoFar(expenses.map((x) => x.spent_on), startOn ?? null, endOn ?? null, today);
  const left = daysLeft(endOn ?? null, today);
  const perDay = Math.round(s.total / days);
  return (
    <div className="space-y-3 text-sm">
      <h2 className="sr-only">Insights</h2>
      <p className="rounded-2xl bg-surface p-4 text-base shadow-sm"><span className="text-subtle">Total spent</span><br /><Money cents={s.total} cur={cur} className="text-2xl font-bold" /></p>
      <div className="space-y-3">
        {budget && (
          <div className="rounded-2xl bg-surface p-4 shadow-sm">
            <h3 className="mb-2 font-semibold">Budget</h3>
            <div className="flex justify-between"><span>{fmt(s.total, cur)} of {fmt(budget, cur)}</span>
              <span className={s.total > budget ? "text-negative" : ""}>{s.total > budget ? `${fmt(s.total - budget, cur)} over` : `${fmt(budget - s.total, cur)} left`}</span></div>
            <div className="h-2 rounded-xl bg-muted-strong"><div className={`h-2 rounded ${s.total > budget ? "bg-negative" : "bg-primary"}`} style={{ width: `${Math.min(100, (s.total / budget) * 100)}%` }} /></div>
          </div>
        )}
        <div className="rounded-2xl bg-surface p-4 shadow-sm">
          <h3 className="mb-2 font-semibold">Per day</h3>
          <div className="flex justify-between"><span>Average over {days} day{days === 1 ? "" : "s"}</span><span className="tabular-nums">{fmt(perDay, cur)} a day</span></div>
          {budget && left > 0 && budget > s.total && (
            <div className="flex justify-between"><span>Budget left over {left} day{left === 1 ? "" : "s"} to go</span><span className="tabular-nums">{fmt(Math.round((budget - s.total) / left), cur)} a day</span></div>
          )}
        </div>
        {(() => {
          const cats = Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]);
          return (
            <div className="rounded-2xl bg-surface p-4 shadow-sm">
              <h3 className="mb-3 font-semibold">By category</h3>
              <div className="mb-3 flex h-3 overflow-hidden rounded-full bg-muted-strong" role="img" aria-label={`Spending by category: ${cats.map(([k, v]) => `${categoryName(k)} ${s.total ? Math.round((v / s.total) * 100) : 0}%`).join(", ")}`}>
                {cats.map(([k, v], i) => <span key={k} style={{ width: `${s.total ? (v / s.total) * 100 : 0}%`, background: swatch(i) }} />)}
              </div>
              <ul className="divide-y divide-line">
                {cats.map(([k, v], i) => {
                  const items = expenses.filter((x) => x.category === k).sort((a, b) => b.spent_on.localeCompare(a.spent_on));
                  const pct = s.total ? Math.round((v / s.total) * 100) : 0;
                  return (
                    <li key={k}>
                      <details className="group">
                        <summary className="flex cursor-pointer list-none items-center gap-3 py-1">
                          <span className="size-3 shrink-0 rounded-full" style={{ background: swatch(i) }} aria-hidden />
                          <span className="min-w-0 flex-1"><span className="flex items-center gap-1.5 font-semibold"><span className="text-subtle"><CatIcon k={k} className="size-4" /></span><span className="min-w-0 [overflow-wrap:anywhere]">{categoryName(k)}</span></span><span className="block text-xs text-subtle">{pct}% · {items.length} expense{items.length === 1 ? "" : "s"}</span></span>
                          <Money cents={v} cur={cur} className="font-semibold" />
                          <span className="opacity-40 transition-transform group-open:rotate-90" aria-hidden>›</span>
                        </summary>
                        <ul className="mb-2 mt-1 divide-y divide-line border-t">
                          {items.map((x) => (
                            <li key={x.id} className="flex justify-between gap-2 py-2"><span className="flex min-w-0"><span className="truncate">{x.description}</span><span className="ml-1 shrink-0 text-subtle">· {dayLabel(x.spent_on)}</span></span><span className="shrink-0 tabular-nums">{fmt(x.amount_trip_cents, cur)}</span></li>
                          ))}
                        </ul>
                      </details>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })()}
        <div className="rounded-2xl bg-surface p-4 shadow-sm"><h3 className="mb-2 font-semibold">Each person&apos;s share of the costs</h3>
          <Bars cur={cur} extra={(v) => `${fmt(Math.round(v / days), cur)} a day`} rows={members.filter((m) => !m.removed_at || s.share[m.id]).map((m) => [m.name, s.share[m.id] ?? 0] as [string, number]).sort((a, b) => b[1] - a[1])} /></div>
        <div className="rounded-2xl bg-surface p-4 shadow-sm"><h3 className="mb-2 font-semibold">Paid out of pocket</h3>
          <Bars cur={cur} rows={Object.entries(s.paid).sort((a, b) => b[1] - a[1]).map(([k, v]) => [name(k), v])} /></div>
        <div className="rounded-2xl bg-surface p-4 shadow-sm"><h3 className="mb-2 font-semibold">By day</h3>
          <Bars cur={cur} rows={Object.entries(s.byDay).sort().map(([d, v]) => [dayLabel(d), v])} /></div>
      </div>
    </div>
  );
}
