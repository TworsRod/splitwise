"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import { balances, directDebts, settleUp } from "@/lib/money";
import { fmt } from "@/lib/format";
import Avatar from "../../Avatar";
import ErrorCard from "../../ErrorCard";
import { flushOutbox, hiddenByQueue, isNetworkError, loadOutbox, pendingToExpense, type Pending } from "@/lib/outbox";
import type { CommentRow, ExpenseRow, Member, RecurringRow, SettlementRow, Trip } from "@/lib/types";
import Account from "../../Account";
import { setLast } from "@/lib/lastTrip";
import SummaryStrip from "../../SummaryStrip";
import { between, settledBefore, summary, toMoney } from "@/lib/expenseView";
import { coverColour, dateRange } from "@/lib/tripLook";
import PullToRefresh from "../../PullToRefresh";
import Notifications from "../../Notifications";
import EmailSignIn from "../../EmailSignIn";
import dynamic from "next/dynamic";
const Qr = dynamic(() => import("../../Qr"), { loading: () => <div className="skeleton size-48" aria-hidden /> });
import ExpenseForm from "./ExpenseForm";
import ExpenseList from "./ExpenseList";
import SettleUp from "./SettleUp";
const Settings = dynamic(() => import("./Settings"), { loading: () => <div className="skeleton h-40" aria-hidden /> });
const Stats = dynamic(() => import("./Stats"), { loading: () => <div className="skeleton h-40" aria-hidden /> });
import Sheet from "../../Sheet";

type Tab = "balances" | "expenses" | "stats" | "activity" | "more";
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "balances", label: "Balances", icon: "M3 7h18v12H3zM3 7l3-3h12l3 3M16 13h2" },
  { id: "expenses", label: "Expenses", icon: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" },
  { id: "stats", label: "Insights", icon: "M5 20V10M12 20V4M19 20v-7" },
  { id: "activity", label: "Activity", icon: "M3 12h4l3-8 4 16 3-8h4" },
  { id: "more", label: "More", icon: "M5 12h.01M12 12h.01M19 12h.01" },
];

function AddPerson({ tripId, members, onAdded }: { tripId: string; members: Member[]; onAdded: () => void }) {
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  const waiting = members.filter((m) => m.is_placeholder);
  if (!open) return (
    <button className="w-full rounded-2xl bg-surface p-4 text-left text-sm shadow-sm" onClick={() => setOpen(true)}>
      Add someone who hasn&apos;t joined yet{waiting.length ? ` (${waiting.map((m) => m.name).join(", ")} waiting)` : ""}
    </button>
  );
  return (
    <form className="space-y-2 rounded-2xl bg-surface p-4 text-sm shadow-sm" onSubmit={async (e) => {
      e.preventDefault();
      const { error } = await supabase.rpc("add_placeholder", { p_trip: tripId, p_name: name });
      if (error) return setErr(error.message);
      setName(""); setErr(""); onAdded();
    }}>
      <p>Add them by name so you can split costs with them now. When they open the invite link they pick their name and take over.</p>
      <div className="flex gap-2">
        <input className="flex-1 rounded-xl border p-2" required placeholder="Friend's name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="rounded-xl bg-primary px-3 text-on-primary">Add</button>
        <button type="button" className="rounded-xl border px-3" onClick={() => setOpen(false)}>Done</button>
      </div>
      {err && <p className="text-negative">{err}</p>}
    </form>
  );
}

// The queries for each part of a trip, so a live change can refetch just the part that changed.
const TRIP_COLS = "name,currency,invite_code,archived_at,budget_cents,local_currency,locked_at,start_on,end_on,emoji,hue";
const part = (id: string) => ({
  members: () => supabase.from("members").select("id,name,user_id,is_placeholder,removed_at,paynow").eq("trip_id", id).order("created_at"),
  expenses: () => supabase.from("expenses").select("*, expense_shares(member_id,cents), expense_payers(member_id,cents)").eq("trip_id", id).order("spent_on", { ascending: false }).order("created_at", { ascending: false }),
  settlements: () => supabase.from("settlements").select("id,from_member,to_member,cents,created_at,undone_at").eq("trip_id", id).order("created_at", { ascending: false }),
  comments: () => supabase.from("expense_comments").select("id,root_id,member_id,body,created_at,removed_at").eq("trip_id", id).order("created_at"),
  recurring: () => supabase.from("recurring_expenses").select("id,description,frequency,next_on,ends_on,stopped_at,amount_cents,currency").eq("trip_id", id),
  trip: () => supabase.from("trips").select(TRIP_COLS).eq("id", id).single(),
});

export default function TripPage() {
  const { id } = useParams<{ id: string }>();
  const [trip, setTrip] = useState<Trip | null>(null);
  const [allMembers, setAllMembers] = useState<Member[]>([]);
  const [allExpenses, setAllExpenses] = useState<ExpenseRow[]>([]);
  const [settlements, setSettlements] = useState<SettlementRow[]>([]);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [recurring, setRecurring] = useState<RecurringRow[]>([]);
  const [meId, setMeId] = useState("");
  const [myUid, setMyUid] = useState("");
  const [form, setForm] = useState<{ editing: ExpenseRow | null; duplicate?: boolean } | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const caught = useRef(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [offline, setOffline] = useState(false);
  const [anon, setAnon] = useState(false);
  const [tab, setTab] = useState<Tab>("balances");
  const [wide, setWide] = useState(false); // two columns on a wide screen: balances beside the expense list
  useEffect(() => {
    const q = matchMedia("(min-width: 1024px)");
    const on = () => setWide(q.matches);
    on(); q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  const [direct, setDirectState] = useState(false); // "who owes whom" instead of the fewest payments
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
  useEffect(() => { try { setDirectState(localStorage.getItem(`plan:${id}`) === "direct"); } catch { /* optional */ } }, [id]);
  const setDirect = (v: boolean) => { setDirectState(v); try { localStorage.setItem(`plan:${id}`, v ? "direct" : "simple"); } catch { /* optional */ } };
  const [notice, setNotice] = useState("");

  type Snap = { trip: Trip; members: Member[]; expenses: ExpenseRow[]; settlements: SettlementRow[]; comments: CommentRow[]; recurring: RecurringRow[]; uid: string };
  const apply = useCallback((d: Snap) => {
    setTrip(d.trip); setMyUid(d.uid);
    setLast(d.trip.archived_at ? "home" : id); // reopen here next time
    setAllMembers(d.members);
    setMeId(d.members.find((x) => x.user_id === d.uid)?.id ?? "");
    setAllExpenses(d.expenses); setSettlements(d.settlements); setComments(d.comments); setRecurring(d.recurring);
  }, [id]);

  const load = useCallback(async () => {
    try {
      const user = await ensureSignedIn();
      setAnon(!!user.is_anonymous || !user.email);
      // expenses added offline go up first, so the list we load next already includes them
      const flushed = user.is_anonymous ? { rejected: [] as string[], needsSignIn: loadOutbox(localStorage, id).length > 0 }
        : await flushOutbox(localStorage, id, async (p) => p.op === "delete" ? supabase.rpc("delete_expense", { p_id: p.args.p_id })
          : p.op === "settle" ? supabase.rpc("record_settlement", { ...p.args, p_ref: p.ref })
          : supabase.rpc("save_expense_v4", { ...p.args, p_ref: p.ref }));
      if (flushed.needsSignIn) setNotice("Some expenses are waiting on this phone. Sign in with your email below and they'll be sent.");
      if (flushed.rejected.length) setNotice(`Couldn't save: ${flushed.rejected.join("; ")}`);
      setPending(loadOutbox(localStorage, id));
      const q = part(id);
      // one round trip, not two: the trip and everything in it are asked for together
      const [t, m, e, st, c, r] = await Promise.all([q.trip(), q.members(), q.expenses(), q.settlements(), q.comments(), q.recurring()]);
      const failed = [t, m, e, st, c, r].find((x) => x.error);
      if (failed?.error) throw new Error(failed.error.message);
      if (!t.data) throw new Error("Trip not found");
      // repeating expenses are added in the background; the list refreshes itself if any appeared
      if (!caught.current && !user.is_anonymous && !t.data.locked_at && (r.data ?? []).some((x) => !x.stopped_at)) {
        caught.current = true;
        supabase.rpc("catch_up_recurring", { p_trip: id }).then(() => part(id).expenses()).then((x) => { if (x.data) { setAllExpenses(x.data as ExpenseRow[]); try { const s = JSON.parse(localStorage.getItem(`snap:${id}`) ?? "null"); if (s) { s.expenses = x.data; localStorage.setItem(`snap:${id}`, JSON.stringify(s)); } } catch { /* offline copy just won't update */ } } }, () => {});
      }
      const snap: Snap = { trip: t.data, members: m.data ?? [], expenses: (e.data as ExpenseRow[]) ?? [], settlements: st.data ?? [],
        comments: c.data ?? [], recurring: r.data ?? [], uid: user.id };
      apply(snap);
      setOffline(false); setError("");
      try { localStorage.setItem(`snap:${id}`, JSON.stringify(snap)); } catch { /* storage full or blocked: offline copy just won't update */ }
    } catch (err) {
      const msg = (err as Error).message;
      let saved: Snap | null = null;
      try { saved = JSON.parse(localStorage.getItem(`snap:${id}`) ?? "null"); } catch { /* unreadable copy */ }
      if (saved && (isNetworkError(msg) || !navigator.onLine)) { apply(saved); setOffline(true); setPending(loadOutbox(localStorage, id)); return; }
      if (!isNetworkError(msg)) setLast("home"); // no longer reachable: don't send them back here
      setError(isNetworkError(msg) ? "No connection, and this trip hasn't been opened on this phone before." : "Trip not found, or you're no longer part of it.");
    }
  }, [id, apply]);

  // coming back to the app (iPhone Home Screen apps are paused in the background): refresh if it's been a while
  useEffect(() => {
    let hiddenAt = 0;
    const on = () => {
      if (document.hidden) { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > 15000) load();
    };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [load]);
  // coming back online: send anything that was waiting and refresh
  useEffect(() => {
    window.addEventListener("online", load);
    return () => window.removeEventListener("online", load);
  }, [load]);

  // The copy saved on this phone shows straight away; the fresh data replaces it a moment later.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data from the saved copy
    try { const saved = JSON.parse(localStorage.getItem(`snap:${id}`) ?? "null"); if (saved?.trip && saved.uid) { apply(saved); setPending(loadOutbox(localStorage, id)); } } catch { /* unreadable copy: wait for the network */ }
    load();
  }, [load, apply, id]);
  // The heavier screens are fetched in the background so the first tap on them doesn't wait.
  useEffect(() => {
    const warm = () => { import("./Stats"); import("./Settings"); import("../../Qr"); };
    const idle = (window as unknown as { requestIdleCallback?: (f: () => void) => number }).requestIdleCallback;
    if (idle) idle(warm); else setTimeout(warm, 1500);
  }, []);
  // a Home Screen shortcut (?go=add or ?go=settle) lands straight on the job
  const shortcut = useRef(false);
  useEffect(() => {
    if (!trip || shortcut.current) return;
    shortcut.current = true;
    const go = new URLSearchParams(location.search).get("go");
    if (!go) return;
    history.replaceState(null, "", location.pathname);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- runs once, when the trip first loads
    if (go === "add" && !trip.locked_at) setForm({ editing: null }); else if (go === "settle") setTab("balances");
  }, [trip]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
  useEffect(() => { setSeenAt(localStorage.getItem(`seen:${id}`) ?? new Date(0).toISOString()); }, [id]);

  // live updates: anyone changing anything refreshes everyone's screen
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const changed = new Set<string>();
    // refetch only what changed (not the whole trip), and keep the offline copy in step
    const patch = (key: string, value: unknown) => {
      try { const snap = JSON.parse(localStorage.getItem(`snap:${id}`) ?? "null"); if (snap) { snap[key] = value; localStorage.setItem(`snap:${id}`, JSON.stringify(snap)); } } catch { /* offline copy just won't update */ }
    };
    const run = async () => {
      const parts = [...changed]; changed.clear();
      const q = part(id);
      try {
        await Promise.all(parts.map(async (name) => {
          if (name === "expenses") { const r = await q.expenses(); if (r.error) throw r.error; setAllExpenses(r.data as ExpenseRow[]); patch("expenses", r.data); }
          else if (name === "settlements") { const r = await q.settlements(); if (r.error) throw r.error; setSettlements(r.data ?? []); patch("settlements", r.data); }
          else if (name === "expense_comments") { const r = await q.comments(); if (r.error) throw r.error; setComments(r.data ?? []); patch("comments", r.data); }
          else { throw new Error("whole trip"); } // people joined or left, or the trip itself changed (name, lock, archive): reload everything
        }));
      } catch { load(); }
    };
    const refresh = (name: string) => { changed.add(name); clearTimeout(timer); timer = setTimeout(run, 250); };
    const ch = supabase.channel(`trip-${id}`);
    for (const [table, filter] of [["expenses", `trip_id=eq.${id}`], ["settlements", `trip_id=eq.${id}`], ["members", `trip_id=eq.${id}`],
      ["expense_comments", `trip_id=eq.${id}`], ["trips", `id=eq.${id}`]] as const) {
      ch.on("postgres_changes", { event: "*", schema: "public", table, filter }, () => refresh(table));
    }
    ch.subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(ch); };
  }, [id, load]);

  if (error) {
    const offline = error.startsWith("No connection");
    return (
      <main className="mx-auto w-full max-w-md p-4">
        <ErrorCard title={offline ? "You're offline" : "Can't open this trip"} hint={error} home onRetry={offline ? () => { setError(""); load(); } : undefined} />
      </main>
    );
  }
  if (!trip) return (
    <main className="mx-auto max-w-md space-y-3 p-4" aria-busy="true" aria-label="Loading trip">
      <div className="skeleton h-10 w-40" /><div className="skeleton h-36" /><div className="skeleton h-40" /><div className="skeleton h-16" />
    </main>
  );

  const members = allMembers.filter((m) => !m.removed_at);
  const waiting = pending.filter((p) => !p.op).map(pendingToExpense);
  const replaced = hiddenByQueue(pending); // old versions of expenses with an edit or delete waiting
  const expenses = [...waiting, ...allExpenses.filter((x) => !x.deleted_at && !replaced.has(x.id))];
  // payments marked while offline count straight away; they're sent when the connection is back
  const waitingPayments: SettlementRow[] = pending.filter((p) => p.op === "settle").map((p) => ({
    id: `pending:${p.ref}`, from_member: p.args.p_from as string, to_member: p.args.p_to as string, cents: p.args.p_cents as number, created_at: p.queuedAt, undone_at: null }));
  const liveSettlements = [...waitingPayments, ...settlements.filter((s) => !s.undone_at)];
  const cur = trip.currency;
  const bal = balances(
    allMembers.map((m) => m.id),
    expenses.map(toMoney),
    liveSettlements.map((s) => ({ from: s.from_member, to: s.to_member, cents: s.cents })),
  );
  const liveShares = expenses.map(toMoney);
  const plan = direct
    ? directDebts(liveShares, liveSettlements.map((s) => ({ from: s.from_member, to: s.to_member, cents: s.cents })))
    : settleUp(bal);
  const link = `${location.origin}/join/${trip.invite_code}`;
  const nameOf = (mid: string) => allMembers.find((m) => m.id === mid)?.name ?? "?";
  const whoUid = (uid: string) => allMembers.find((m) => m.user_id === uid)?.name ?? "Someone";

  type Ev = { at: string; text: string; mine: boolean };
  const families = new Map<string, ExpenseRow[]>(); // versions of each expense, oldest first
  for (const y of [...allExpenses].sort((a, b) => a.created_at.localeCompare(b.created_at))) { const k = y.root_id ?? y.id; families.set(k, [...(families.get(k) ?? []), y]); }
  const events: Ev[] = [
    ...allExpenses.flatMap((x): Ev[] => [
      { at: x.created_at, text: `${whoUid(x.created_by)} added "${x.description}"`, mine: x.created_by === myUid },
      ...(x.deleted_at ? [(() => {
        // an edit leaves the old version deleted and a newer one in the same family; with no newer one it was deleted
        const fam = x.root_id ?? x.id;
        const next = (families.get(fam) ?? []).find((y) => y.id !== x.id && y.created_at >= x.created_at);
        return next ? { at: x.deleted_at, text: `${whoUid(next.created_by)} edited "${x.description}"`, mine: next.created_by === myUid } : { at: x.deleted_at, text: `"${x.description}" was removed`, mine: false };
      })()] : []),
    ]),
    ...settlements.map((s): Ev => ({ at: s.created_at, text: `${nameOf(s.from_member)} paid ${nameOf(s.to_member)} ${fmt(s.cents, cur)}`, mine: s.from_member === meId })),
    ...comments.map((c): Ev => ({ at: c.created_at, text: `${nameOf(c.member_id)} commented: "${c.body}"`, mine: c.member_id === meId })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const fresh = seenAt ? events.filter((e) => !e.mine && e.at > seenAt) : [];

  const sum = summary(plan, meId);
  const cutoff = settledBefore(plan.length, expenses.length, liveSettlements.map((s) => s.created_at));
  const myBal = meId ? bal[meId] ?? 0 : 0;
  const total = expenses.reduce((a, e) => a + e.amount_trip_cents, 0);
  const people = members.filter((m) => !m.is_placeholder).length;
  const card = "rounded-2xl bg-surface p-4 shadow-sm";
  const openAdd = () => { setForm({ editing: null }); };
  const addButton = !anon && !trip.locked_at && (
    <button onClick={openAdd} className="fixed bottom-[4.75rem] left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full bg-primary px-6 py-3.5 text-base font-semibold text-on-primary shadow-lg">
      <span className="text-2xl leading-none" aria-hidden>+</span> Add expense
    </button>
  );

  return (
    <main className="mx-auto w-full max-w-md space-y-4 px-4 pb-40 pt-4 lg:max-w-5xl">
      <PullToRefresh onRefresh={load} />
      <header className="flex items-center gap-3">
        <Link aria-label="Back to my trips" href="/" className="grid size-10 shrink-0 place-items-center rounded-full bg-surface text-xl shadow-sm">‹</Link>
        {(trip.emoji || trip.hue !== null) && <span className="grid size-10 shrink-0 place-items-center rounded-full text-xl text-white" style={{ background: coverColour(trip.hue) }} aria-hidden>{trip.emoji || trip.name.trim().charAt(0).toUpperCase()}</span>}
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold leading-tight">{trip.name}</h1>
          <p className="text-sm text-subtle">{dateRange(trip.start_on, trip.end_on) && `${dateRange(trip.start_on, trip.end_on)} · `}{people} {people === 1 ? "person" : "people"} · balances in {cur}{trip.local_currency && trip.local_currency !== cur ? ` · spending in ${trip.local_currency}` : ""}</p>
        </div>
      </header>

      {trip.archived_at && <p className={`${card} text-sm`}>This trip is archived. Restore it under More.</p>}
      {offline && <p role="status" className="rounded-2xl bg-notice p-3 text-sm text-notice-fg">You&apos;re offline. You can still look around and add expenses; they&apos;ll be sent when you&apos;re back online. Editing, deleting and settling need a connection.</p>}
      {notice && <p role="alert" className="rounded-2xl bg-notice p-3 text-sm text-notice-fg">{notice} <button className="underline" onClick={() => setNotice("")}>Dismiss</button></p>}
      {trip.locked_at && <p role="status" className="rounded-2xl bg-muted-strong p-3 text-sm">🔒 This trip is locked because everyone is settled up. Nothing can be changed until the trip creator unlocks it (More, Lock this trip).</p>}
      {anon && <EmailSignIn reason="Sign in with your email to add or change anything" />}

      {fresh.length > 0 && (
        <div className="rounded-2xl bg-notice p-3 text-sm text-notice-fg">
          <p className="font-medium">{fresh.length} new since you last looked</p>
          <ul className="mt-1 space-y-0.5">{fresh.slice(0, 5).map((e, i) => <li key={i}>{e.text}</li>)}</ul>
          <button className="mt-2 underline" onClick={() => { const now = new Date().toISOString(); localStorage.setItem(`seen:${id}`, now); setSeenAt(now); }}>Got it</button>
        </div>
      )}

      {(tab === "balances" || tab === "expenses") && (
        <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
          {(tab === "balances" || wide) && <div className="space-y-4">
            <section className="rounded-3xl bg-primary p-5 text-on-primary" aria-label="Your balance">
              <p className="text-sm">{!meId ? "Trip total" : myBal > 0 ? "You're owed" : myBal < 0 ? "You owe" : "You're all settled up"}</p>
              <p className="mt-1 text-4xl font-bold tabular-nums">{fmt(meId ? Math.abs(myBal) : total, cur)}</p>
              <p className="mt-2 text-sm">{expenses.length === 0 ? "No spending yet" : `${fmt(total, cur)} spent across ${expenses.length} expense${expenses.length === 1 ? "" : "s"}`}</p>
            </section>
  
            {expenses.length === 0 ? (
              <section className={`${card} text-center`}>
                <p className="font-semibold">Nothing spent yet</p>
                <p className="mt-1 text-sm text-subtle">Add the first expense and everyone&apos;s balance will show up here.</p>
              </section>
            ) : (
              <><SummaryStrip {...sum} cur={cur} /><SettleUp direct={direct} onDirect={setDirect} plan={plan} settlements={liveSettlements} members={allMembers} meId={meId} cur={cur} tripId={id} onChange={() => { setPending(loadOutbox(localStorage, id)); load(); }} /></>
            )}
  
            {expenses.length > 0 && (
              <section className={card}>
                <h2 className="mb-2 font-semibold">Who owes what</h2>
                <ul className="divide-y divide-line">
                  {members.map((m) => (
                    <li key={m.id} className="flex items-center gap-3 py-2.5">
                      <Avatar id={m.id} name={m.name} />
                      <span className="flex-1">{m.name}{m.id === meId && <span className="text-subtle"> (you)</span>}{m.is_placeholder && <span className="text-xs text-subtle"> · not joined yet</span>}</span>
                      {(() => {
                        const d = m.id === meId ? 0 : between(plan, meId, m.id);
                        if (d > 0) return <span className="text-right tabular-nums text-positive"><span className="block text-xs">owes you</span>{fmt(d, cur)}</span>;
                        if (d < 0) return <span className="text-right tabular-nums text-negative"><span className="block text-xs">you owe</span>{fmt(-d, cur)}</span>;
                        const b = bal[m.id];
                        return <span className="text-right text-sm tabular-nums text-subtle">{b === 0 ? "settled up" : b > 0 ? `is owed ${fmt(b, cur)}` : `owes ${fmt(-b, cur)}`}</span>;
                      })()}
                    </li>
                  ))}
                </ul>
              </section>
            )}
  </div>}
          {(tab === "expenses" || wide) && <div>

        <ExpenseList expenses={expenses} allRows={allExpenses} readOnly={!!trip.locked_at} members={allMembers} comments={comments} meId={meId} cur={cur} tripId={id} settledBefore={cutoff} startOn={trip.start_on}
          onEdit={(x) => setForm({ editing: x })} onDuplicate={(x) => setForm({ editing: x, duplicate: true })} onChange={load} />
          </div>}
        </div>
      )}

      {tab === "stats" && (
        <>
          <Stats expenses={expenses} members={allMembers} cur={cur} budget={trip.budget_cents} />
          {expenses.length === 0 && <section className={`${card} text-center text-sm text-subtle`}>Charts show up once there are expenses.</section>}
        </>
      )}

      {tab === "activity" && (
        <section className={card}>
          <h2 className="mb-3 font-semibold">Activity</h2>
          {events.length === 0 ? <div className="rounded-2xl bg-surface p-6 text-center shadow-sm"><p className="font-semibold">No activity yet</p><p className="mt-1 text-sm text-subtle">Adds, edits, payments and comments show up here.</p></div> : (
            <ul className="space-y-3 text-sm">
              {events.slice(0, 60).map((h, i) => <li key={i}><span className="text-xs text-subtle">{new Date(h.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span><br />{h.text}</li>)}
            </ul>
          )}
        </section>
      )}

      {tab === "more" && (
        <>
          <section className={`${card} space-y-3`}>
            <h2 className="font-semibold">Invite friends</h2>
            <p className="text-sm text-subtle">{people} joined. Send them this link; they sign in with their email and pick their name.</p>
            <button className="w-full rounded-xl bg-primary p-3 font-semibold text-on-primary" onClick={async () => {
              if (navigator.share) await navigator.share({ title: trip.name, url: link }).catch(() => {});
              else { await navigator.clipboard.writeText(link); setCopied(true); }
            }}>{copied ? "Link copied!" : "Share invite link"}</button>
            <button className="w-full rounded-xl border p-3 text-sm" onClick={() => setShowQr(!showQr)}>{showQr ? "Hide QR code" : "Show QR code to join"}</button>
            {showQr && (
              <div className="flex flex-col items-center gap-1">
                <Qr text={link} label={`QR code to join ${trip.name}`} size={240} />
                <p className="text-sm text-subtle">Friends scan this with their camera to join.</p>
              </div>
            )}
          </section>
          {!anon && !trip.locked_at && <AddPerson tripId={id} onAdded={load} members={members} />}
          {!anon && <Notifications />}
          {!anon && <Settings tripId={id} trip={trip} members={members} allMembers={allMembers} expenses={expenses} allRows={allExpenses} settlements={liveSettlements}
            recurring={recurring} meId={meId} onChange={load} />}
          {!anon && <Account />}
        </>
      )}

      {(tab === "balances" || tab === "expenses") && addButton}

      <nav aria-label="Trip sections" className="fixed inset-x-0 bottom-0 z-30 border-t bg-surface/95 pb-[env(safe-area-inset-bottom)]">
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {TABS.map((t) => (
            <li key={t.id}>
              <button onClick={() => { setTab(t.id); window.scrollTo({ top: 0 }); }} aria-current={tab === t.id ? "page" : undefined}
                className={`flex w-full flex-col items-center gap-0.5 py-2 text-xs font-medium ${tab === t.id ? "text-primary" : "text-subtle"}`}>
                <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={t.icon} /></svg>
                {t.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {form && (
        <Sheet title={form.duplicate ? "Duplicate expense" : form.editing ? "Edit expense" : "Add expense"} onClose={() => setForm(null)} tall>
          <ExpenseForm key={`${form.duplicate ? "dup:" : ""}${form.editing?.id ?? "new"}`} tripId={id} tripCurrency={cur} localCurrency={trip.local_currency} tripStart={trip.start_on} tripEnd={trip.end_on} members={members} meId={meId}
            editing={form.editing} duplicate={form.duplicate} history={allExpenses} onDone={() => { setForm(null); setPending(loadOutbox(localStorage, id)); load(); }} />
        </Sheet>
      )}
    </main>
  );
}
