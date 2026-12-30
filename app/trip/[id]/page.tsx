"use client";
import { initial } from "@/lib/avatar";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import { balances, directDebts, settleUp } from "@/lib/money";
import { fmt } from "@/lib/format";
import Avatar from "../../Avatar";
import ErrorCard from "../../ErrorCard";
import { flushOutbox, hiddenByQueue, isNetworkError, loadOutbox, pendingToExpense, plain, removeFromOutbox, setOutboxError, type Pending } from "@/lib/outbox";
import type { CommentRow, ExpenseRow, Member, RecurringRow, SettlementRow, Trip } from "@/lib/types";
import Account from "../../Account";
import Group from "../../Group";
import PlayCard from "../../PlayCard";
import { isLaunch, setLast } from "@/lib/lastTrip";
import { between, dayLabel, nextToPay, settledBefore, toMoney } from "@/lib/expenseView";
import { missingMigrations } from "@/lib/schema";
import { coverColour, dateRange } from "@/lib/tripLook";
import PullToRefresh from "../../PullToRefresh";
import Notifications from "../../Notifications";
import Tour from "../../Tour";
import StorageMeter from "../../StorageMeter";
import EmailSignIn from "../../EmailSignIn";
import dynamic from "next/dynamic";
const Qr = dynamic(() => import("../../Qr"), { loading: () => <div className="skeleton size-48" aria-hidden /> });
import ExpenseForm from "./ExpenseForm";
import CountUp from "../../CountUp";
import { part } from "./tripQueries";
import { useLiveTrip } from "./useLiveTrip";
import { parseCustom, setCustomCategories } from "@/lib/categories";
import { buildEvents, myRefs } from "@/lib/activity";
import ExpenseList from "./ExpenseList";
import SettleUp from "./SettleUp";
const Settings = dynamic(() => import("./Settings"), { loading: () => <div className="skeleton h-40" aria-hidden /> });
const Stats = dynamic(() => import("./Stats"), { loading: () => <div className="skeleton h-40" aria-hidden /> });
import Sheet from "../../Sheet";
import { useConfirm } from "../../Confirm";
import Refused from "./Refused";
import InstallSteps from "../../InstallSteps";
const Why = dynamic(() => import("./Why"), { loading: () => <div className="skeleton h-40" aria-hidden /> });

// Has the database had every change this version needs? Asked once per visit; only a clear answer counts.
let schema: PromiseLike<string[]> | undefined;
const behind = () => (schema ??= supabase.rpc("schema_version").then(({ data, error }) => (error && error.code !== "PGRST202" ? [] : missingMigrations(error ? null : (data as number)))));

// the Home Screen icon shows how many changes haven't been looked at (where the phone can do that)
function Badge({ n }: { n: number }) {
  useEffect(() => { (n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.())?.catch(() => {}); }, [n]);
  return null;
}

type Tab = "balances" | "expenses" | "stats" | "activity" | "more";
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "balances", label: "Balances", icon: "M3 7h18v12H3zM3 7l3-3h12l3 3M16 13h2" },
  { id: "expenses", label: "Expenses", icon: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" },
  { id: "stats", label: "Insights", icon: "M5 20V10M12 20V4M19 20v-7" },
  { id: "activity", label: "Activity", icon: "M3 12h4l3-8 4 16 3-8h4" },
  { id: "more", label: "More", icon: "M5 12h.01M12 12h.01M19 12h.01" },
];

const GONE = "Trip not found, or you're no longer part of it.";

function AddPerson({ tripId, members, onAdded }: { tripId: string; members: Member[]; onAdded: () => void }) {
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  const adding = useRef(false);
  const waiting = members.filter((m) => m.is_placeholder);
  if (!open) return (
    <button className="w-full rounded-2xl bg-surface p-4 text-left text-sm shadow-sm" onClick={() => setOpen(true)}>
      Add someone who hasn&apos;t joined yet{waiting.length ? ` (${waiting.map((m) => m.name).join(", ")} waiting)` : ""}
    </button>
  );
  return (
    <form className="space-y-2 rounded-2xl bg-surface p-4 text-sm shadow-sm" onSubmit={async (e) => {
      e.preventDefault();
      if (adding.current) return; // a slow connection mustn't add them twice
      adding.current = true;
      const { error } = await supabase.rpc("add_placeholder", { p_trip: tripId, p_name: name });
      adding.current = false;
      if (error) return setErr(plain(error.message));
      setName(""); setErr(""); onAdded();
    }}>
      <p>Add them by name so you can split costs with them now. When they open the invite link they pick their name and take over.</p>
      <div className="flex gap-2">
        <input className="min-w-0 flex-1 rounded-xl border p-2" required placeholder="Friend's name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="rounded-xl bg-primary px-3 text-on-primary">Add</button>
        <button type="button" className="rounded-xl border px-3" onClick={() => setOpen(false)}>Done</button>
      </div>
      {err && <p className="text-negative">{err}</p>}
    </form>
  );
}

// The queries for each part of a trip, so a live change can refetch just the part that changed.
export default function TripPage() {
  const { id } = useParams<{ id: string }>();
  const [aq, setAq] = useState(""); // activity search
  const [shown, setShown] = useState(60); // activity entries on screen
  const [focus, setFocus] = useState<string | undefined>(); // an expense tapped in Activity
  const [trip, setTrip] = useState<Trip | null>(null);
  const [allMembers, setAllMembers] = useState<Member[]>([]);
  const [allExpenses, setAllExpenses] = useState<ExpenseRow[]>([]);
  const [settlements, setSettlements] = useState<SettlementRow[]>([]);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [recurring, setRecurring] = useState<RecurringRow[]>([]);
  const [meId, setMeId] = useState("");
  const [myUid, setMyUid] = useState("");
  // ref: the form is fixing something the server refused (and `gone` when the expense it was changing has moved on)
  const [form, setForm] = useState<{ editing: ExpenseRow | null; duplicate?: boolean; keepDate?: boolean; seriesOn?: boolean; ref?: string; gone?: boolean } | null>(null);
  const dirty = useRef(false); // the open expense form has something typed in it
  const [ask, askUi] = useConfirm();
  const closeForm = async () => { if (!dirty.current || await ask("Discard what you've typed?", "Discard")) setForm(null); };
  const [why, setWhy] = useState(""); // whose balance is being explained
  const [joined, setJoined] = useState(false); // just came from the invite page
  const [missing, setMissing] = useState<string[]>([]);
  const [dbBal, setDbBal] = useState<{ e: ExpenseRow[]; s: SettlementRow[]; bal: Record<string, number> } | null>(null);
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
    setCustomCategories(d.trip.custom_categories);
    setTrip(d.trip); setMyUid(d.uid);
    setLast(d.trip.archived_at ? "home" : id); // reopen here next time
    setAllMembers(d.members);
    setMeId(d.members.find((x) => x.user_id === d.uid)?.id ?? "");
    setAllExpenses(d.expenses); setSettlements(d.settlements); setComments(d.comments); setRecurring(d.recurring);
  }, [id]);

  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current; // a slower, older refresh must not overwrite a newer one
    try {
      const user = await ensureSignedIn();
      setAnon(!!user.is_anonymous || !user.email);
      // expenses added offline go up first, so the list we load next already includes them
      const flushed = user.is_anonymous ? { rejected: [] as string[], needsSignIn: loadOutbox(localStorage, id).length > 0 }
        : await flushOutbox(localStorage, id, async (p) => p.op === "delete" ? supabase.rpc("delete_expense", { p_id: p.args.p_id })
          // the waiting payment also carries a description, which record_settlement doesn't take
          : p.op === "settle" ? supabase.rpc("record_settlement", { p_trip: p.args.p_trip, p_from: p.args.p_from, p_to: p.args.p_to, p_cents: p.args.p_cents, p_ref: p.ref })
          : supabase.rpc("save_expense_v4", { ...p.args, p_ref: p.ref }));
      if (flushed.needsSignIn) setNotice("Some expenses are waiting on this phone. Sign in with your email below and they'll be sent.");
      if (flushed.rejected.length) setNotice(`Couldn't delete: ${flushed.rejected.join("; ")}`);
      const q = part(id);
      // one round trip, not two: the trip and everything in it are asked for together
      const [t, m, e, st, c, r, b] = await Promise.all([q.trip(), q.members(), q.expenses(), q.settlements(), q.comments(), q.recurring(), q.balances()]);
      if (mine !== seq.current) return;
      if (t.error?.code === "PGRST116") throw new Error(GONE); // no such row for us: deleted, or we were removed
      const failed = [t, m, e, st, c, r].find((x) => x.error);
      if (failed?.error) throw new Error(failed.error.message);
      if (!t.data) throw new Error(GONE);
      // repeating expenses are added in the background; the list refreshes itself if any appeared
      if (!caught.current && !user.is_anonymous && !t.data.locked_at && (r.data ?? []).some((x) => !x.stopped_at)) {
        caught.current = true;
        // refetch only when something was actually added
        supabase.rpc("catch_up_recurring", { p_trip: id }).then((c) => (c.data ? part(id).expenses() : null)).then((x) => { if (x?.data) { setAllExpenses(x.data as ExpenseRow[]); try { const s = JSON.parse(localStorage.getItem(`snap:${id}`) ?? "null"); if (s) { s.expenses = x.data; localStorage.setItem(`snap:${id}`, JSON.stringify(s)); } } catch { /* offline copy just won't update */ } } }, () => {});
      }
      const snap: Snap = { trip: { ...t.data, custom_categories: parseCustom(t.data.custom_categories) }, members: m.data ?? [], expenses: (e.data as ExpenseRow[]) ?? [], settlements: st.data ?? [],
        comments: c.data ?? [], recurring: r.data ?? [], uid: user.id };
      apply(snap);
      setPending(loadOutbox(localStorage, id)); // only now: what was just sent stays on screen until the fresh list has it
      setDbBal(b.data ? { e: snap.expenses, s: snap.settlements, bal: b.data as Record<string, number> } : null); // none on a database before 0030
      setOffline(false); setError("");
      try { localStorage.setItem(`snap:${id}`, JSON.stringify(snap)); } catch { /* storage full or blocked: offline copy just won't update */ }
    } catch (err) {
      if (mine !== seq.current) return;
      const msg = (err as Error).message;
      let saved: Snap | null = null;
      try { saved = JSON.parse(localStorage.getItem(`snap:${id}`) ?? "null"); } catch { /* unreadable copy */ }
      // anything but "not yours" (no signal, a server hiccup) keeps the saved copy on screen
      if (saved && msg !== GONE) {
        apply(saved); setPending(loadOutbox(localStorage, id));
        if (isNetworkError(msg) || !navigator.onLine) setOffline(true); else setNotice("Couldn't refresh just now. This is the copy saved on this phone.");
        return;
      }
      if (msg === GONE) setLast("home"); // don't send them back here
      setError(msg === GONE ? GONE : isNetworkError(msg) ? "No connection, and this trip hasn't been opened on this phone before." : `Couldn't load this trip: ${msg}`);
    }
  }, [id, apply]);

  useEffect(() => {
    isLaunch(); // opened straight on a trip, so "back" to the home page stays there
    navigator.serviceWorker?.controller?.postMessage({ type: "warm", urls: [location.pathname] }); // so this page opens with no signal too
  }, [id]);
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
    const params = new URLSearchParams(location.search), go = params.get("go"), isNew = params.has("joined");
    if (!go && !isNew) return;
    history.replaceState(null, "", location.pathname);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- runs once, when the trip first loads
    if (isNew) setJoined(true);
    if (go === "add" && !trip.locked_at) setForm({ editing: null }); else if (go === "settle") setTab("balances");
  }, [trip]);
  useEffect(() => { if (myUid) behind().then(setMissing, () => {}); }, [myUid]);
  // only the trip's creator is told (the person who looks after the database), and it goes in the nightly email too
  const stale = !!trip && !!myUid && trip.owner_user === myUid ? missing.join(", ") : "";
  useEffect(() => {
    if (stale) supabase.rpc("report_error", { p_message: `The database is behind the app. Run ${stale}`, p_detail: "", p_page: "/trip", p_agent: navigator.userAgent.slice(0, 200) }).then(() => {}, () => {});
  }, [stale]);
  // the first visit counts as a look, so a new joiner isn't told the whole trip is news
  useEffect(() => {
    let at = localStorage.getItem(`seen:${id}`);
    if (!at) { at = new Date().toISOString(); try { localStorage.setItem(`seen:${id}`, at); } catch { /* storage full */ } }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
    setSeenAt(at);
  }, [id]);

  useLiveTrip(id, load, { setAllExpenses, setSettlements, setComments });

  if (error) {
    const offline = error.startsWith("No connection");
    return (
      <main className="mx-auto w-full max-w-md space-y-3 p-4">
        <ErrorCard title={offline ? "You're offline" : "Can't open this trip"} hint={error} home onRetry={error === GONE ? undefined : () => { setError(""); load(); }} />
        {error === GONE && anon && <EmailSignIn reason="Been here before? Sign in with the same email" />}
      </main>
    );
  }
  if (!trip) return (
    <main className="mx-auto w-full max-w-md space-y-3 p-4" aria-busy="true" aria-label="Loading trip">
      <div className="skeleton h-10 w-40" /><div className="skeleton h-36" /><div className="skeleton h-40" /><div className="skeleton h-16" />
    </main>
  );

  const members = allMembers.filter((m) => !m.removed_at);
  const arrived = new Set([...allExpenses, ...settlements].map((x) => x.client_ref)); // saved already, even if this phone hasn't heard back
  const queued = pending.filter((p) => !p.error && !arrived.has(p.ref)); // refused ones don't count until they are fixed
  const waiting = queued.filter((p) => !p.op).map(pendingToExpense);
  const replaced = hiddenByQueue(queued); // old versions of expenses with an edit or delete waiting
  const expenses = [...waiting, ...allExpenses.filter((x) => !x.deleted_at && !replaced.has(x.id))];
  // payments marked while offline count straight away; they're sent when the connection is back
  const waitingPayments: SettlementRow[] = queued.filter((p) => p.op === "settle").map((p) => ({
    id: `pending:${p.ref}`, from_member: p.args.p_from as string, to_member: p.args.p_to as string, cents: p.args.p_cents as number, created_at: p.queuedAt, undone_at: null }));
  const liveSettlements = [...waitingPayments, ...settlements.filter((s) => !s.undone_at)];
  const cur = trip.currency;
  const added = balances(
    allMembers.map((m) => m.id),
    expenses.map(toMoney),
    liveSettlements.map((s) => ({ from: s.from_member, to: s.to_member, cents: s.cents })),
  );
  // the database adds them up (trip_balances); the phone's own sum covers what that hasn't seen: offline, unsent items, a live update
  const bal = dbBal && dbBal.e === allExpenses && dbBal.s === settlements && queued.length === 0 ? { ...added, ...dbBal.bal } : added;
  const liveShares = expenses.map(toMoney);
  const plan = direct
    ? directDebts(liveShares, liveSettlements.map((s) => ({ from: s.from_member, to: s.to_member, cents: s.cents })))
    : settleUp(bal);
  const link = `${location.origin}/join#${trip.invite_code}`; // after the #, the code isn't sent to any server
  const nameOf = (mid: string) => allMembers.find((m) => m.id === mid)?.name ?? "?";
  const whoUid = (uid: string) => allMembers.find((m) => m.user_id === uid)?.name ?? "Someone";

  const events = buildEvents({ expenses: allExpenses, settlements, comments, meId, myUid, myRefs: myRefs(localStorage, id), byUid: whoUid, byMember: nameOf, money: (c) => fmt(c, cur) });
  const fresh = seenAt ? events.filter((e) => !e.mine && e.at > seenAt) : [];

  const cutoff = settledBefore(plan.length, expenses.length, liveSettlements.map((s) => s.created_at));
  const myBal = meId ? bal[meId] ?? 0 : 0;
  const total = expenses.reduce((a, e) => a + e.amount_trip_cents, 0);
  const people = members.filter((m) => !m.is_placeholder).length;
  // an edit still lists anyone since removed, or saving would quietly move their share to other people
  const formMembers = (x: ExpenseRow | null) => {
    const on = new Set(x ? [x.paid_by, ...x.expense_shares.map((s) => s.member_id), ...(x.expense_payers ?? []).map((p) => p.member_id)] : []);
    return allMembers.filter((m) => !m.removed_at || on.has(m.id));
  };
  const card = "rounded-2xl bg-surface p-4 shadow-sm";
  const canAdd = !anon && !trip.locked_at;
  const next = members.length > 1 && expenses.length > 0 ? nextToPay(members.map((m) => m.id), bal, expenses) : "";
  const requeued = () => setPending(loadOutbox(localStorage, id));
  const retry = (p: Pending) => { setOutboxError(localStorage, id, p.ref, undefined); requeued(); load(); };
  // open what was refused in the form again: as an edit if the expense it changed is still there, otherwise as a new one
  const fix = (p: Pending) => {
    const was = allExpenses.find((x) => x.id === p.args.p_id && !x.deleted_at);
    const row = pendingToExpense(p);
    setForm(was ? { editing: { ...row, id: was.id, root_id: was.root_id, recurring_id: was.recurring_id, receipt_path: was.receipt_path, receipt_paths: was.receipt_paths }, ref: p.ref }
      : { editing: row, duplicate: true, keepDate: true, ref: p.ref, gone: !!p.args.p_id });
  };
  const series = form?.editing && !form.duplicate ? recurring.find((r) => r.id === form.editing!.recurring_id && !r.stopped_at) ?? null : null;

  return (
    <main data-hue={trip.hue ?? undefined} style={trip.hue !== null && trip.hue !== undefined ? ({ "--hue": trip.hue } as React.CSSProperties) : undefined} className="mx-auto w-full max-w-md space-y-4 px-4 pb-28 pt-4 lg:max-w-5xl">
      <PullToRefresh onRefresh={load} />
      <Badge n={fresh.length} />
      <header className="flex items-center gap-3">
        <Link aria-label="Back to my trips" href="/" className="grid size-10 shrink-0 place-items-center rounded-full bg-surface text-xl shadow-sm">‹</Link>
        {(trip.emoji || trip.hue !== null) && <span className="grid size-10 shrink-0 place-items-center rounded-full text-xl text-white" style={{ background: coverColour(trip.hue) }} aria-hidden>{trip.emoji || initial(trip.name)}</span>}
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold leading-tight">{trip.name}</h1>
          <p className="text-sm text-subtle">{dateRange(trip.start_on, trip.end_on) && <>{dateRange(trip.start_on, trip.end_on)}<br /></>}{members.length} {members.length === 1 ? "person" : "people"} · {cur}</p>
        </div>
      </header>

      {trip.archived_at && <p className={`${card} text-sm`}>This trip is archived. Restore it under More.</p>}
      {offline && <p role="status" className="rounded-2xl bg-notice p-3 text-sm text-notice-fg">You&apos;re offline. New expenses, expense edits, deletes and Mark paid wait on this phone and send when you&apos;re back. Changing or undoing a payment, restoring, comments, photos and settings need a connection.</p>}
      {notice && <p role="alert" className="rounded-2xl bg-notice p-3 text-sm text-notice-fg">{notice} <button className="underline" onClick={() => setNotice("")}>Dismiss</button></p>}
      {trip.locked_at && <p role="status" className="rounded-2xl bg-muted-strong p-3 text-sm">🔒 Locked: everyone is settled up. The trip creator can unlock it under More.</p>}
      {anon && <EmailSignIn reason="Sign in with your email to add or change anything" invite={trip.invite_code} folded />}
      {stale && <p role="alert" className="rounded-2xl bg-notice p-3 text-sm text-notice-fg [overflow-wrap:anywhere]">The database is behind the app, so some things won&apos;t work yet. In Supabase, open the SQL editor and run <b>{stale}</b> from supabase/migrations.</p>}
      {joined && <InstallSteps onClose={() => setJoined(false)} />}
      <Refused items={pending.filter((p) => p.error)} onRetry={retry} onEdit={fix} onDiscard={(p) => { removeFromOutbox(localStorage, id, p.ref); requeued(); }} />

      {fresh.length > 0 && (
        <div role="status" className="rounded-2xl bg-muted p-3 text-sm">
          <p className="font-semibold">{fresh.length === 1 ? "1 change since you last looked" : `${fresh.length} changes since you last looked`}</p>
          <ul className="mt-1 space-y-0.5 text-subtle [overflow-wrap:anywhere]">{fresh.slice(0, 3).map((e, i) => <li key={i}>{e.text}</li>)}{fresh.length > 3 && <li>and {fresh.length - 3} more (see Activity)</li>}</ul>
          <button className="mt-1 font-semibold underline" onClick={() => { const now = new Date().toISOString(); localStorage.setItem(`seen:${id}`, now); setSeenAt(now); }}>Mark as seen</button>
        </div>
      )}

      {tab === "balances" && <Tour from={1} />}
      {(tab === "balances" || tab === "expenses") && (
        <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
          {(tab === "balances" || wide) && <div className="space-y-4">
            <section className="rounded-3xl bg-primary p-5 text-on-primary" aria-label="Your balance">
              <p className="text-sm">{!meId ? "Trip total" : myBal === 0 ? "You're all settled up" : (() => {
                const mine = plan.filter((p) => (myBal < 0 ? p.from : p.to) === meId);
                // name the one person only when that payment is the whole balance ("who owes whom" can net differently)
                if (mine.length === 1 && mine[0].cents === Math.abs(myBal)) return myBal < 0 ? `You owe ${nameOf(mine[0].to)}` : `${nameOf(mine[0].from)} owes you`;
                return myBal < 0 ? "You owe in total" : "You're owed in total";
              })()}</p>
              <p className="mt-1 text-4xl font-bold leading-[1.1]" style={{ fontSize: "min(2.25rem, 9vw)" }}><CountUp cents={meId ? Math.abs(myBal) : total} cur={cur} /></p>
              <p className="mt-2 text-sm opacity-90">{expenses.length === 0 ? "No spending yet" : <>{fmt(total, cur)} spent across {expenses.length} expense{expenses.length === 1 ? "" : "s"}</>}</p>
              {meId && expenses.length > 0 && <button type="button" onClick={() => setWhy(meId)} className="mt-3 min-h-[44px] rounded-xl border border-on-primary px-4 text-sm font-medium">See why</button>}
            </section>
  
            {expenses.length === 0 ? (
              <section className={`${card} text-center`}>
                <p className="font-semibold">Nothing spent yet</p>
                <p className="mt-1 text-sm text-subtle">Add the first expense and everyone&apos;s balance will show up here.</p>
              </section>
            ) : (
              <><SettleUp direct={direct} onDirect={setDirect} plan={plan} settlements={liveSettlements} members={allMembers} meId={meId} cur={cur} tripId={id} tripName={trip.name} onChange={() => { setPending(loadOutbox(localStorage, id)); return load(); }} /></>
            )}
  
            {expenses.length > 0 && (
              <section className={card}>
                <h2 className="mb-2 font-semibold">Who owes what</h2>
                {next && <p className="mb-1 text-sm text-subtle [overflow-wrap:anywhere]">Who pays next? <b className="text-foreground">{next === meId ? "You" : nameOf(next)}</b>, {(bal[next] ?? 0) < 0 ? `furthest behind on ${next === meId ? "your" : "their"} share` : `who ${next === meId ? "have" : "has"} paid least so far`}.</p>}
                <p className="text-sm text-subtle">Tap a name to see what makes up their balance.</p>
                <ul className="divide-y divide-line">
                  {/* someone who left but still has money outstanding stays listed, or their balance would seem to vanish */}
                  {allMembers.filter((m) => !m.removed_at || bal[m.id]).map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => setWhy(m.id)} className="flex w-full items-center gap-3 py-2.5 text-left">
                      <Avatar id={m.id} name={m.name} />
                      {/* an amount that doesn't fit beside the name drops under it, instead of squeezing the name into pieces */}
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 [&>:last-child]:ml-auto">
                      <span className="min-w-0 [overflow-wrap:anywhere]">{m.name}{m.id === meId && <span className="text-subtle"> (you)</span>}{m.removed_at ? <span className="text-xs text-subtle"> · left the trip</span> : m.is_placeholder && <span className="text-xs text-subtle"> · not joined yet</span>}</span>
                      {(() => {
                        const d = m.id === meId ? 0 : between(plan, meId, m.id);
                        if (d > 0) return <span className="text-right tabular-nums text-positive"><span className="block text-xs">owes you</span>{fmt(d, cur)}</span>;
                        if (d < 0) return <span className="text-right tabular-nums text-negative"><span className="block text-xs">you owe</span>{fmt(-d, cur)}</span>;
                        const b = bal[m.id];
                        return <span className="text-right text-sm tabular-nums text-subtle">{b === 0 ? "settled up" : b > 0 ? `is owed ${fmt(b, cur)}` : `owes ${fmt(-b, cur)}`}</span>;
                      })()}
                      </div>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
  </div>}
          {(tab === "expenses" || wide) && <div>

        <ExpenseList expenses={expenses} allRows={allExpenses} readOnly={!!trip.locked_at} canAdd={canAdd} members={allMembers} comments={comments} meId={meId} cur={cur} tripId={id} settledBefore={cutoff} startOn={trip.start_on} focus={focus}
          onEdit={(x) => setForm({ editing: x })} onDuplicate={(x) => setForm({ editing: x, duplicate: true })} onChange={load} />
          </div>}
        </div>
      )}

      {tab === "stats" && (
        <>
          <Stats expenses={expenses} members={allMembers} cur={cur} budget={trip.budget_cents} startOn={trip.start_on} endOn={trip.end_on} />
          {expenses.length === 0 && <section className={`${card} text-center text-sm text-subtle`}>Charts show up once there are expenses.</section>}
        </>
      )}

      {tab === "activity" && (
        <section className={card}>
          <h2 className="mb-3 font-semibold">Activity</h2>
          {events.length === 0 ? <div className="rounded-2xl bg-surface p-6 text-center shadow-sm"><p className="font-semibold">No activity yet</p><p className="mt-1 text-sm text-subtle">Adds, edits, payments and comments show up here.</p></div> : (() => {
            const q = aq.trim().toLowerCase();
            const hits = q ? events.filter((h) => h.text.toLowerCase().includes(q)) : events;
            return (
              <>
                <input className="mb-3 w-full rounded-xl border bg-input-bg p-3" type="search" placeholder="Search activity" aria-label="Search activity" value={aq} onChange={(e) => setAq(e.target.value)} />
                {hits.length === 0 ? <p className="text-sm text-subtle">Nothing matches &quot;{aq.trim()}&quot;.</p> : (
                  <ul className="text-sm [overflow-wrap:anywhere]">
                    {hits.slice(0, q ? 200 : shown).map((h, i, all) => {
                      const day = new Date(h.at).toLocaleDateString("en-CA"), prev = i ? new Date(all[i - 1].at).toLocaleDateString("en-CA") : "";
                      const body = <><span className="block">{h.text}</span><span className="text-xs text-subtle">{new Date(h.at).toLocaleTimeString([], { timeStyle: "short" })}</span></>;
                      return (
                        <Fragment key={i}>
                          {day !== prev && <li className="pb-1 pt-3 text-xs font-semibold text-subtle">{dayLabel(day)}</li>}
                          <li className="border-b border-line">{h.open
                            ? <button type="button" className="flex min-h-[44px] w-full items-center gap-2 py-2 text-left" onClick={() => { setFocus(h.open); setTab("expenses"); }}><span className="min-w-0 flex-1">{body}</span><span className="opacity-40" aria-hidden>›</span></button>
                            : <div className="py-2">{body}</div>}</li>
                        </Fragment>
                      );
                    })}
                  </ul>
                )}
                {!q && hits.length > shown && <button type="button" className="mt-3 min-h-[44px] w-full rounded-xl border p-2 text-sm" onClick={() => setShown(shown + 60)}>Show more</button>}
              </>
            );
          })()}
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
          {!anon && <Settings personal={<Notifications />} storage={<StorageMeter />} tripId={id} trip={trip} members={members} allMembers={allMembers} expenses={expenses} settlements={liveSettlements}
            recurring={recurring} meId={meId} onChange={load} onEditSeries={(x) => setForm({ editing: x, seriesOn: true })} />}
          {!anon && <Group title="Account"><Account /></Group>}
          <PlayCard />
        </>
      )}

      <nav aria-label="Trip sections" className="fixed inset-x-0 bottom-0 z-30 border-t bg-surface pb-[env(safe-area-inset-bottom)]">
        <ul className={`mx-auto grid max-w-md ${canAdd ? "grid-cols-6" : "grid-cols-5"}`}>
          {TABS.map((t, i) => (
            <Fragment key={t.id}>
              {i === 2 && canAdd && (
                <li className="grid place-items-center">
                  <button onClick={() => setForm({ editing: null })} aria-label="Add expense" className="grid size-12 place-items-center rounded-full bg-primary text-on-primary shadow">
                    <svg aria-hidden viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                  </button>
                </li>
              )}
              <li>
                <button onClick={() => { setTab(t.id); setFocus(undefined); window.scrollTo({ top: 0 }); }} aria-current={tab === t.id ? "page" : undefined}
                  className={`flex w-full flex-col items-center gap-0.5 py-2 text-[11px] font-medium min-[360px]:text-xs ${tab === t.id ? "text-primary" : "text-subtle"}`}>
                  <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={t.icon} /></svg>
                  {t.label}
                </button>
              </li>
            </Fragment>
          ))}
        </ul>
      </nav>

      {why && (
        <Sheet title={why === meId ? "Your balance" : `${nameOf(why)}'s balance`} onClose={() => setWhy("")} tall>
          <Why member={why} you={why === meId} expenses={expenses} settlements={liveSettlements} balance={bal[why] ?? 0} name={nameOf} cur={cur} />
        </Sheet>
      )}

      {form && (
        <Sheet title={form.ref ? "Fix expense" : form.duplicate ? "Duplicate expense" : form.editing ? "Edit expense" : "Add expense"} onClose={closeForm} tall>
          {form.gone && <p role="status" className="mb-3 rounded-xl bg-notice p-2 text-sm text-notice-fg">The expense this was changing has since been changed or removed, so this saves as a new one. Check the list first.</p>}
          <ExpenseForm key={`${form.duplicate ? "dup:" : ""}${form.editing?.id ?? "new"}`} tripId={id} tripCurrency={cur} localCurrency={trip.local_currency} localRate={trip.local_rate} tripStart={trip.start_on} tripEnd={trip.end_on} members={formMembers(form.duplicate ? null : form.editing)} meId={meId} myUid={myUid}
            editing={form.editing} duplicate={form.duplicate} keepDate={form.keepDate} series={series} seriesOn={form.seriesOn} history={allExpenses}
            onStored={() => { if (form.ref) { removeFromOutbox(localStorage, id, form.ref); requeued(); } }}
            onDone={() => { setForm(null); requeued(); load(); }} onDirty={(d) => { dirty.current = d; }} />
          {askUi}
        </Sheet>
      )}
    </main>
  );
}
