"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import { balances, settleUp } from "@/lib/money";
import { dayLabel, paidLabel, toMoney } from "@/lib/expenseView";
import { fmt } from "@/lib/format";
import { plain } from "@/lib/outbox";
import type { ExpenseRow, SettlementRow } from "@/lib/types";

type TripLine = { id: string; name: string; currency: string; created_at: string; archived_at: string | null; people: string[]; expenses: number; total: number };
type Detail = { trip: { name: string; currency: string }; members: { id: string; name: string }[]; expenses: ExpenseRow[]; settlements: SettlementRow[] };

// Every trip, for the app's admin only. View only; the database refuses everyone else.
export default function Admin() {
  const [trips, setTrips] = useState<TripLine[] | null>(null);
  const [open, setOpen] = useState<Detail | null>(null);
  const [error, setError] = useState("");

  async function ask<T>(fn: "admin_trips" | "admin_trip", args?: { p_trip: string }): Promise<T | null> {
    setError("");
    const r = await ensureSignedIn().then(() => supabase.rpc(fn, args)).catch((e) => ({ data: null, error: e as Error }));
    if (r.error) setError(r.error.message === "not allowed" ? "Only the app's admin can see this page." : plain(r.error.message));
    return r.error ? null : (r.data as T);
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load once
  useEffect(() => { ask<TripLine[]>("admin_trips").then(setTrips); }, []);

  const row = "flex justify-between gap-3 border-b py-2 [&>span:first-child]:[overflow-wrap:anywhere] [&>span:last-child]:text-right";
  const name = (id: string) => open?.members.find((m) => m.id === id)?.name ?? "?";
  const cur = open?.trip.currency ?? "";
  const plan = open ? settleUp(balances(open.members.map((m) => m.id), open.expenses.map(toMoney),
    open.settlements.map((s) => ({ from: s.from_member, to: s.to_member, cents: s.cents })))) : [];

  return (
    <main className="mx-auto w-full max-w-md space-y-4 p-4">
      {open
        ? <button className="min-h-[44px] rounded-xl border px-3" onClick={() => setOpen(null)}>← All trips</button>
        : <Link className="inline-flex min-h-[44px] items-center rounded-xl border px-3" href="/">← My trips</Link>}
      <h1 className="text-3xl font-bold [overflow-wrap:anywhere]">{open ? open.trip.name : "All trips"}</h1>
      <p className="text-sm text-subtle">Admin, view only.</p>
      {error && <p role="alert" className="text-negative">{error}</p>}
      {!open && !error && !trips && <p>Loading…</p>}
      {!open && trips && (
        <ul className="space-y-2">
          {trips.map((t) => (
            <li key={t.id}>
              <button className="w-full rounded-2xl bg-surface p-4 text-left shadow-sm [overflow-wrap:anywhere]" onClick={() => ask<Detail>("admin_trip", { p_trip: t.id }).then(setOpen)}>
                <span className="block font-semibold">{t.name}{t.archived_at && " (archived)"}</span>
                <span className="block text-sm text-subtle">{t.people.join(", ")}</span>
                <span className="block text-sm text-subtle">{t.expenses} expense{t.expenses === 1 ? "" : "s"} · {fmt(t.total, t.currency)} · started {dayLabel(t.created_at.slice(0, 10))}</span>
              </button>
            </li>
          ))}
          {trips.length === 0 && <li className="text-subtle">No trips yet.</li>}
        </ul>
      )}
      {open && (
        <>
          <section>
            <h2 className="text-lg font-semibold">To settle up</h2>
            {plan.map((p) => <div key={p.from + p.to} className={row}><span>{name(p.from)} pays {name(p.to)}</span><span>{fmt(p.cents, cur)}</span></div>)}
            {plan.length === 0 && <p className="text-subtle">All square.</p>}
          </section>
          <section>
            <h2 className="text-lg font-semibold">Expenses</h2>
            {open.expenses.map((e) => (
              <div key={e.id} className={row}>
                <span>{e.description}<span className="block text-sm text-subtle">{dayLabel(e.spent_on)} · {paidLabel(e, name)} paid</span></span>
                <span>{fmt(e.amount_cents, e.currency)}</span>
              </div>
            ))}
            {open.expenses.length === 0 && <p className="text-subtle">None yet.</p>}
          </section>
          {open.settlements.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold">Payments made</h2>
              {open.settlements.map((s) => <div key={s.id} className={row}><span>{name(s.from_member)} paid {name(s.to_member)}</span><span>{fmt(s.cents, cur)}</span></div>)}
            </section>
          )}
        </>
      )}
    </main>
  );
}
