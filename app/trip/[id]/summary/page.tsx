"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import { balances, settleUp } from "@/lib/money";
import { daysSoFar, stats } from "@/lib/stats";
import { categoryName, setCustomCategories } from "@/lib/categories";
import CatIcon from "../../../CatIcon";
import { dateRange } from "@/lib/tripLook";
import { allRows } from "@/lib/rows";
import { plain } from "@/lib/outbox";
import { fmt } from "@/lib/format";
import { dayLabel, paidLabel, toMoney } from "@/lib/expenseView";
import type { ExpenseRow, Member, SettlementRow, Trip } from "@/lib/types";

// A clean one-page recap. Use the browser's Print, then "Save as PDF", to keep or share it.
export default function Summary() {
  const { id } = useParams<{ id: string }>();
  const [trip, setTrip] = useState<Trip | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [settlements, setSettlements] = useState<SettlementRow[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      await ensureSignedIn();
      const t = await supabase.from("trips").select("name,currency,invite_code,archived_at,budget_cents,local_currency,locked_at,start_on,end_on,emoji,hue").eq("id", id).single();
      // "no such row" is the only answer that means it isn't yours: no signal mustn't say the trip is gone
      if (t.error) throw new Error(t.error.code === "PGRST116" ? "Trip not found, or you're not part of it." : `Couldn't load the summary: ${plain(t.error.message)}`);
      const cc = await supabase.from("trips").select("custom_categories").eq("id", id).single(); // missing column just means no custom categories
      setCustomCategories(cc.data?.custom_categories);
      setTrip(t.data);
      const [m, e, s] = await Promise.all([
        supabase.from("members").select("id,name,user_id,is_placeholder,removed_at,paynow").eq("trip_id", id).order("created_at"),
        allRows((a, b) => supabase.from("expenses").select("*, expense_shares(member_id,cents), expense_payers(member_id,cents)", { count: "exact" }).eq("trip_id", id).is("deleted_at", null).order("spent_on").order("created_at").order("id").range(a, b)),
        allRows((a, b) => supabase.from("settlements").select("id,from_member,to_member,cents,created_at,undone_at", { count: "exact" }).eq("trip_id", id).is("undone_at", null).order("created_at").order("id").range(a, b)),
      ]);
      // a failed query must not print as a trip with nothing spent
      const failed = [m, e, s].find((x) => x.error);
      if (failed?.error) throw new Error(`Couldn't load the summary: ${plain(failed.error.message)}`);
      setMembers(m.data ?? []); setExpenses((e.data as ExpenseRow[]) ?? []); setSettlements(s.data ?? []);
    })().catch((x) => setError(plain(x.message)));
  }, [id]);

  // the Home Screen app has no browser back button, so every state needs its own
  const back = <Link className="rounded-xl border px-3 py-2" href={`/trip/${id}`}>← Back</Link>;
  if (error || !trip) return (
    <main className="mx-auto w-full max-w-2xl space-y-3 p-4">
      <div className="flex">{back}</div>
      {error ? <p role="alert" className="text-negative">{error}</p> : <p>Loading…</p>}
    </main>
  );

  const cur = trip.currency;
  const name = (mid: string) => members.find((m) => m.id === mid)?.name ?? "?";
  const s = stats(expenses);
  const bal = balances(members.map((m) => m.id),
    expenses.map(toMoney),
    settlements.map((x) => ({ from: x.from_member, to: x.to_member, cents: x.cents })));
  const plan = settleUp(bal);
  const days = Object.keys(s.byDay).sort();
  // the same dates and day count as the trip header and Insights
  const run = days.length ? daysSoFar(days, trip.start_on, trip.end_on, new Date().toLocaleDateString("en-CA")) : 0;
  const when = dateRange(trip.start_on, trip.end_on) || (days.length ? dateRange(days[0], days[days.length - 1]) : "");
  const people = members.filter((m) => !m.removed_at || s.paid[m.id] || s.share[m.id]); // someone who left still shows if they spent
  const row = "flex justify-between gap-2 border-b py-1 [&>span:first-child]:min-w-[7rem] [&>span:first-child]:[overflow-wrap:anywhere]";

  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 p-4">
      <div className="no-print flex gap-2">
        {back}
        <button className="rounded-xl bg-primary px-3 py-2 text-on-primary" onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <header>
        <h1 className="text-3xl font-bold [overflow-wrap:anywhere]">{trip.name}</h1>
        <p className="text-subtle">{when ? `${when} · ` : ""}{people.length} {people.length === 1 ? "person" : "people"} · all amounts in {cur}</p>
      </header>

      <section>
        <h2 className="text-xl font-semibold">Total spent: {fmt(s.total, cur)}</h2>
        {trip.budget_cents && <p>{s.total > trip.budget_cents ? `${fmt(s.total - trip.budget_cents, cur)} over` : `${fmt(trip.budget_cents - s.total, cur)} under`} the {fmt(trip.budget_cents, cur)} budget</p>}
        {run > 0 && <p>About {fmt(Math.round(s.total / run), cur)} a day, averaged over {run} day{run > 1 ? "s" : ""}</p>}
      </section>

      <section><h2 className="mb-1 text-lg font-semibold">By category</h2>
        {Object.entries(s.byCategory).sort((a, b) => b[1] - a[1]).map(([k, v]) => <div key={k} className={row}><span className="flex items-center gap-1.5"><CatIcon k={k} className="size-4" />{categoryName(k)}</span><span>{fmt(v, cur)}</span></div>)}</section>

      <section><h2 className="mb-1 text-lg font-semibold">By person</h2>
        <div className={`${row} font-medium`}><span>Person</span><span>Paid · Their share</span></div>
        {people.map((m) => <div key={m.id} className={row}><span>{m.name}</span><span>{fmt(s.paid[m.id] ?? 0, cur)} · {fmt(s.share[m.id] ?? 0, cur)}</span></div>)}</section>

      <section><h2 className="mb-1 text-lg font-semibold">{plan.length ? "Still to settle" : "Settled"}</h2>
        {plan.length === 0 && <p>Everyone is all square.</p>}
        {plan.map((p, i) => <div key={i} className={row}><span>{name(p.from)} pays {name(p.to)}</span><span>{fmt(p.cents, cur)}</span></div>)}</section>

      {settlements.length > 0 && <section><h2 className="mb-1 text-lg font-semibold">Payments made</h2>
        {settlements.map((x) => <div key={x.id} className={row}><span>{dayLabel(new Date(x.created_at).toLocaleDateString("en-CA"))} · {name(x.from_member)} paid {name(x.to_member)}</span><span>{fmt(x.cents, cur)}</span></div>)}</section>}

      <section><h2 className="mb-1 text-lg font-semibold">All expenses</h2>
        {expenses.map((e) => <div key={e.id} className={row}><span>{dayLabel(e.spent_on)} · {e.description} ({paidLabel(e, name)})</span><span>{fmt(e.amount_trip_cents, cur)}</span></div>)}</section>
    </main>
  );
}
