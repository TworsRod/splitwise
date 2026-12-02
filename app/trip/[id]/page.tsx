"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import { balances, settleUp } from "@/lib/money";
import { fmt } from "@/lib/format";
import { flushOutbox, isNetworkError, loadOutbox, pendingToExpense, type Pending } from "@/lib/outbox";
import type { CommentRow, ExpenseRow, Member, RecurringRow, SettlementRow, Trip } from "@/lib/types";
import Account from "../../Account";
import PullToRefresh from "../../PullToRefresh";
import Notifications from "../../Notifications";
import EmailSignIn from "../../EmailSignIn";
import Qr from "../../Qr";
import ExpenseForm from "./ExpenseForm";
import ExpenseList from "./ExpenseList";
import SettleUp from "./SettleUp";
import Settings from "./Settings";
import Stats from "./Stats";

function AddPerson({ tripId, members, onAdded }: { tripId: string; members: Member[]; onAdded: () => void }) {
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  const waiting = members.filter((m) => m.is_placeholder);
  if (!open) return (
    <button className="w-full rounded border p-2 text-sm" onClick={() => setOpen(true)}>
      Add someone who hasn&apos;t joined yet{waiting.length ? ` (${waiting.map((m) => m.name).join(", ")} waiting)` : ""}
    </button>
  );
  return (
    <form className="space-y-2 rounded border p-3 text-sm" onSubmit={async (e) => {
      e.preventDefault();
      const { error } = await supabase.rpc("add_placeholder", { p_trip: tripId, p_name: name });
      if (error) return setErr(error.message);
      setName(""); setErr(""); onAdded();
    }}>
      <p>Add them by name so you can split costs with them now. When they open the invite link they pick their name and take over.</p>
      <div className="flex gap-2">
        <input className="flex-1 rounded border p-2" required placeholder="Friend's name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="rounded bg-primary px-3 text-on-primary">Add</button>
        <button type="button" className="rounded border px-3" onClick={() => setOpen(false)}>Done</button>
      </div>
      {err && <p className="text-negative">{err}</p>}
    </form>
  );
}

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
  const [form, setForm] = useState<{ editing: ExpenseRow | null } | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const caught = useRef(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [offline, setOffline] = useState(false);
  const [anon, setAnon] = useState(false);
  const [notice, setNotice] = useState("");

  type Snap = { trip: Trip; members: Member[]; expenses: ExpenseRow[]; settlements: SettlementRow[]; comments: CommentRow[]; recurring: RecurringRow[]; uid: string };
  const apply = useCallback((d: Snap) => {
    setTrip(d.trip); setMyUid(d.uid);
    setAllMembers(d.members);
    setMeId(d.members.find((x) => x.user_id === d.uid)?.id ?? "");
    setAllExpenses(d.expenses); setSettlements(d.settlements); setComments(d.comments); setRecurring(d.recurring);
  }, []);

  const load = useCallback(async () => {
    try {
      const user = await ensureSignedIn();
      setAnon(!!user.is_anonymous || !user.email);
      // expenses added offline go up first, so the list we load next already includes them
      const flushed = user.is_anonymous ? { rejected: [] as string[], needsSignIn: loadOutbox(localStorage, id).length > 0 }
        : await flushOutbox(localStorage, id, async (p) => supabase.rpc("save_expense_v3", { ...p.args, p_ref: p.ref }));
      if (flushed.needsSignIn) setNotice("Some expenses are waiting on this phone. Sign in with your email below and they'll be sent.");
      if (flushed.rejected.length) setNotice(`Couldn't save: ${flushed.rejected.join("; ")}`);
      setPending(loadOutbox(localStorage, id));
      const t = await supabase.from("trips").select("name,currency,invite_code,archived_at,budget_cents,local_currency,locked_at").eq("id", id).single();
      if (t.error) throw new Error(t.error.message);
      if (!caught.current && !user.is_anonymous && !t.data.locked_at) { caught.current = true; await supabase.rpc("catch_up_recurring", { p_trip: id }); }
      const [m, e, st, c, r] = await Promise.all([
        supabase.from("members").select("id,name,user_id,is_placeholder,removed_at,paynow").eq("trip_id", id).order("created_at"),
        supabase.from("expenses").select("*, expense_shares(member_id,cents)").eq("trip_id", id)
          .order("spent_on", { ascending: false }).order("created_at", { ascending: false }),
        supabase.from("settlements").select("id,from_member,to_member,cents,created_at,undone_at").eq("trip_id", id).order("created_at", { ascending: false }),
        supabase.from("expense_comments").select("id,root_id,member_id,body,created_at,removed_at").eq("trip_id", id).order("created_at"),
        supabase.from("recurring_expenses").select("id,description,frequency,next_on,ends_on,stopped_at,amount_cents,currency").eq("trip_id", id),
      ]);
      const failed = [m, e, st, c, r].find((x) => x.error);
      if (failed?.error) throw new Error(failed.error.message);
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
      setError(isNetworkError(msg) ? "No connection, and this trip hasn't been opened on this phone before." : "Trip not found, or you're no longer part of it.");
    }
  }, [id, apply]);

  // coming back online: send anything that was waiting and refresh
  useEffect(() => {
    window.addEventListener("online", load);
    return () => window.removeEventListener("online", load);
  }, [load]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
  useEffect(() => { load(); }, [load]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
  useEffect(() => { setSeenAt(localStorage.getItem(`seen:${id}`) ?? new Date(0).toISOString()); }, [id]);

  // live updates: anyone changing anything refreshes everyone's screen
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => { clearTimeout(timer); timer = setTimeout(load, 250); };
    const ch = supabase.channel(`trip-${id}`);
    for (const [table, filter] of [["expenses", `trip_id=eq.${id}`], ["settlements", `trip_id=eq.${id}`], ["members", `trip_id=eq.${id}`],
      ["expense_comments", `trip_id=eq.${id}`], ["trips", `id=eq.${id}`]] as const) {
      ch.on("postgres_changes", { event: "*", schema: "public", table, filter }, refresh);
    }
    ch.subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(ch); };
  }, [id, load]);

  if (error) return <main className="p-4 space-y-2"><p className="text-negative">{error}</p><Link className="underline" href="/">Back to my trips</Link></main>;
  if (!trip) return <main className="p-4">Loading…</main>;

  const members = allMembers.filter((m) => !m.removed_at);
  const waiting = pending.map(pendingToExpense);
  const expenses = [...waiting, ...allExpenses.filter((x) => !x.deleted_at)];
  const liveSettlements = settlements.filter((s) => !s.undone_at);
  const cur = trip.currency;
  const bal = balances(
    allMembers.map((m) => m.id),
    expenses.map((e) => ({ paidBy: e.paid_by, shares: Object.fromEntries(e.expense_shares.map((s) => [s.member_id, s.cents])) })),
    liveSettlements.map((s) => ({ from: s.from_member, to: s.to_member, cents: s.cents })),
  );
  const plan = settleUp(bal);
  const link = `${location.origin}/join/${trip.invite_code}`;
  const nameOf = (mid: string) => allMembers.find((m) => m.id === mid)?.name ?? "?";
  const whoUid = (uid: string) => allMembers.find((m) => m.user_id === uid)?.name ?? "Someone";

  type Ev = { at: string; text: string; mine: boolean };
  const events: Ev[] = [
    ...allExpenses.flatMap((x): Ev[] => [
      { at: x.created_at, text: `${whoUid(x.created_by)} added "${x.description}"`, mine: x.created_by === myUid },
      ...(x.deleted_at ? [{ at: x.deleted_at, text: `"${x.description}" was removed or edited`, mine: false }] : []),
    ]),
    ...settlements.map((s): Ev => ({ at: s.created_at, text: `${nameOf(s.from_member)} paid ${nameOf(s.to_member)} ${fmt(s.cents, cur)}`, mine: s.from_member === meId })),
    ...comments.map((c): Ev => ({ at: c.created_at, text: `${nameOf(c.member_id)} commented: "${c.body}"`, mine: c.member_id === meId })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const fresh = seenAt ? events.filter((e) => !e.mine && e.at > seenAt) : [];

  return (
    <main className="mx-auto max-w-md space-y-5 p-4 pb-24">
      <PullToRefresh onRefresh={load} />
      <div>
        <Link className="text-sm underline opacity-70" href="/">← My trips</Link>
        <h1 className="text-2xl font-bold">{trip.name} <span className="text-base opacity-60">({cur})</span></h1>
        {trip.archived_at && <p className="text-sm opacity-70">This trip is archived. Open settings to restore it.</p>}
      </div>

      {offline && <p role="status" className="rounded bg-notice p-3 text-sm text-notice-fg">You&apos;re offline. You can still look around and add expenses; they&apos;ll be sent when you&apos;re back online. Editing, deleting and settling need a connection.</p>}
      {notice && <p role="alert" className="rounded bg-notice p-3 text-sm text-notice-fg">{notice} <button className="underline" onClick={() => setNotice("")}>Dismiss</button></p>}

      {trip.locked_at && <p role="status" className="rounded bg-muted p-3 text-sm">🔒 This trip is locked because everyone is settled up. Nothing can be changed until the trip creator unlocks it (Trip settings).</p>}
      {anon && <EmailSignIn reason="Sign in with your email to add or change anything" />}

      {fresh.length > 0 && (
        <div className="rounded bg-notice p-3 text-sm text-notice-fg">
          <p className="font-medium">{fresh.length} new since you last looked</p>
          <ul className="mt-1 space-y-0.5">{fresh.slice(0, 5).map((e, i) => <li key={i}>{e.text}</li>)}</ul>
          <button className="mt-2 underline" onClick={() => { const now = new Date().toISOString(); localStorage.setItem(`seen:${id}`, now); setSeenAt(now); }}>Got it</button>
        </div>
      )}

      {anon || trip.locked_at ? null : form ? (
        <ExpenseForm key={form.editing?.id ?? "new"} tripId={id} tripCurrency={cur} localCurrency={trip.local_currency} members={members} meId={meId}
          editing={form.editing} onDone={() => { setForm(null); load(); }} />
      ) : (
        <div className="fixed inset-x-0 bottom-0 z-10 border-t bg-surface/95 p-3 backdrop-blur">
          <button className="mx-auto block w-full max-w-md rounded bg-primary p-3 font-medium text-on-primary" onClick={() => { setForm({ editing: null }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>+ Add expense</button>
        </div>
      )}

      <SettleUp plan={plan} settlements={liveSettlements} members={allMembers} meId={meId} cur={cur} tripId={id} onChange={load} />

      <section>
        <h2 className="mb-1 font-semibold">Who owes what</h2>
        <ul className="space-y-1">
          {members.map((m) => (
            <li key={m.id} className="flex justify-between">
              <span>{m.name}{m.is_placeholder && <span className="text-xs opacity-60"> (not joined yet)</span>}</span>
              <span className={bal[m.id] < 0 ? "text-negative" : "text-positive"}>
                {bal[m.id] === 0 ? "settled" : bal[m.id] > 0 ? `is owed ${fmt(bal[m.id], cur)}` : `owes ${fmt(-bal[m.id], cur)}`}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <button className="w-full rounded border p-2" onClick={async () => {
        if (navigator.share) await navigator.share({ title: trip.name, url: link }).catch(() => {});
        else { await navigator.clipboard.writeText(link); setCopied(true); }
      }}>{copied ? "Link copied!" : `Invite friends (${members.filter((m) => !m.is_placeholder).length} joined)`}</button>
      <button className="w-full rounded border p-2 text-sm" onClick={() => setShowQr(!showQr)}>{showQr ? "Hide QR code" : "Show QR code to join"}</button>
      {showQr && (
        <div className="flex flex-col items-center gap-1">
          <Qr text={link} label={`QR code to join ${trip.name}`} size={240} />
          <p className="text-sm opacity-70">Friends scan this with their camera to join.</p>
        </div>
      )}
      {!anon && !trip.locked_at && <AddPerson tripId={id} onAdded={load} members={members} />}

      <Stats expenses={expenses} members={allMembers} cur={cur} budget={trip.budget_cents} />

      <ExpenseList expenses={expenses} allRows={allExpenses} offline={offline || !!trip.locked_at} members={allMembers} comments={comments} meId={meId} cur={cur} tripId={id}
        onEdit={(x) => { setForm({ editing: x }); window.scrollTo({ top: 0, behavior: "smooth" }); }} onChange={load} />

      {events.length > 0 && (
        <section>
          <h2 className="mb-1 font-semibold">Activity</h2>
          <ul className="space-y-1 text-sm opacity-70">
            {events.slice(0, 15).map((h, i) => <li key={i}>{new Date(h.at).toLocaleString()} · {h.text}</li>)}
          </ul>
        </section>
      )}

      {!anon && <Settings tripId={id} trip={trip} members={members} allMembers={allMembers} expenses={expenses} settlements={liveSettlements}
        recurring={recurring} meId={meId} onChange={load} />}
      <Notifications />
      {!anon && <Account />}
    </main>
  );
}
