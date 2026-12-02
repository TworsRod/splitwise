"use client";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import { balances, settleUp } from "@/lib/money";
import { fmt } from "@/lib/format";
import type { ExpenseRow, Member, SettlementRow } from "@/lib/types";
import ExpenseForm from "./ExpenseForm";
import Account from "../../Account";
import Stats from "./Stats";
import { categoryLabel } from "@/lib/categories";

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
        <button className="rounded bg-black px-3 text-white">Add</button>
        <button type="button" className="rounded border px-3" onClick={() => setOpen(false)}>Done</button>
      </div>
      {err && <p className="text-red-600">{err}</p>}
    </form>
  );
}

type Trip = { name: string; currency: string; invite_code: string };

export default function TripPage() {
  const { id } = useParams<{ id: string }>();
  const [trip, setTrip] = useState<Trip | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [allExpenses, setAllExpenses] = useState<ExpenseRow[]>([]);
  const [settlements, setSettlements] = useState<SettlementRow[]>([]);
  const [meId, setMeId] = useState("");
  const [form, setForm] = useState<{ editing: ExpenseRow | null } | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const user = await ensureSignedIn();
      const t = await supabase.from("trips").select("name,currency,invite_code").eq("id", id).single();
      if (t.error) throw new Error("Trip not found, or you haven't joined it.");
      setTrip(t.data);
      const m = await supabase.from("members").select("id,name,user_id,is_placeholder").eq("trip_id", id).order("created_at");
      setMembers(m.data ?? []);
      setMeId(m.data?.find((x) => x.user_id === user.id)?.id ?? "");
      const e = await supabase.from("expenses").select("*, expense_shares(member_id,cents)")
        .eq("trip_id", id).order("spent_on", { ascending: false }).order("created_at", { ascending: false });
      setAllExpenses((e.data as ExpenseRow[]) ?? []);
      const st = await supabase.from("settlements").select("id,from_member,to_member,cents,created_at")
        .eq("trip_id", id).is("undone_at", null).order("created_at", { ascending: false });
      setSettlements(st.data ?? []);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [id]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
  useEffect(() => { load(); }, [load]);

  if (error) return <main className="p-4 text-red-600">{error}</main>;
  if (!trip) return <main className="p-4">Loading…</main>;

  const expenses = allExpenses.filter((x) => !x.deleted_at);
  const who = (uid: string) => members.find((m) => m.user_id === uid)?.name ?? "Someone";
  const history = allExpenses
    .flatMap((x) => [
      { at: x.created_at, text: `${who(x.created_by)} added "${x.description}"` },
      ...(x.deleted_at ? [{ at: x.deleted_at, text: `"${x.description}" was removed or edited` }] : []),
    ])
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 15);
  const name = (mid: string) => members.find((m) => m.id === mid)?.name ?? "?";
  const bal = balances(
    members.map((m) => m.id),
    expenses.map((e) => ({ paidBy: e.paid_by, shares: Object.fromEntries(e.expense_shares.map((s) => [s.member_id, s.cents])) })),
    settlements.map((s) => ({ from: s.from_member, to: s.to_member, cents: s.cents })),
  );
  const pay = settleUp(bal);
  const link = `${location.origin}/join/${trip.invite_code}`;
  const cur = trip.currency;

  return (
    <main className="mx-auto max-w-md space-y-5 p-4">
      <h1 className="text-2xl font-bold">{trip.name} <span className="text-base opacity-60">({cur})</span></h1>
      <button className="w-full rounded border p-2" onClick={async () => {
        if (navigator.share) await navigator.share({ title: trip.name, url: link }).catch(() => {});
        else { await navigator.clipboard.writeText(link); setCopied(true); }
      }}>{copied ? "Link copied!" : `Invite friends (${members.length} in so far)`}</button>

      <AddPerson tripId={id} onAdded={load} members={members} />

      {form ? (
        <ExpenseForm key={form.editing?.id ?? "new"} tripId={id} tripCurrency={cur} members={members} meId={meId}
          editing={form.editing} onDone={() => { setForm(null); load(); }} />
      ) : (
        <button className="w-full rounded bg-black p-2 text-white" onClick={() => setForm({ editing: null })}>Add expense</button>
      )}

      <section>
        <h2 className="mb-1 font-semibold">Who owes what</h2>
        <ul className="space-y-1">
          {members.map((m) => (
            <li key={m.id} className="flex justify-between">
              <span>{m.name}{m.is_placeholder && <span className="text-xs opacity-60"> (not joined yet)</span>}</span>
              <span className={bal[m.id] < 0 ? "text-red-600" : "text-green-700"}>
                {bal[m.id] === 0 ? "settled" : bal[m.id] > 0 ? `is owed ${fmt(bal[m.id], cur)}` : `owes ${fmt(-bal[m.id], cur)}`}
              </span>
            </li>
          ))}
        </ul>
        {pay.length > 0 && (
          <div className="mt-2 rounded bg-black/5 p-2 text-sm">
            <p className="font-medium">To settle up:</p>
            {pay.map((p, i) => (
              <p key={i} className="flex items-center justify-between gap-2 py-0.5">
                <span>{name(p.from)} pays {name(p.to)} {fmt(p.cents, cur)}</span>
                <button className="rounded border px-2 py-0.5" onClick={async () => {
                  if (!confirm(`Record that ${name(p.from)} paid ${name(p.to)} ${fmt(p.cents, cur)}?`)) return;
                  await supabase.rpc("record_settlement", { p_trip: id, p_from: p.from, p_to: p.to, p_cents: p.cents });
                  load();
                }}>Mark paid</button>
              </p>
            ))}
          </div>
        )}
      </section>

      {settlements.length > 0 && (
        <section>
          <h2 className="mb-1 font-semibold">Payments made</h2>
          <ul className="space-y-1 text-sm">
            {settlements.map((s) => (
              <li key={s.id} className="flex justify-between">
                <span>{name(s.from_member)} paid {name(s.to_member)} {fmt(s.cents, cur)}</span>
                <button className="underline" onClick={async () => { await supabase.rpc("undo_settlement", { p_id: s.id }); load(); }}>Undo</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Stats expenses={expenses} members={members} cur={cur} />

      <section>
        <h2 className="mb-1 font-semibold">Expenses</h2>
        {expenses.length === 0 && <p className="text-sm opacity-60">Nothing yet. Add the first one!</p>}
        <ul className="space-y-2">
          {expenses.map((x) => (
            <li key={x.id} className="rounded border p-2">
              <div className="flex justify-between">
                <span className="font-medium">{categoryLabel(x.category).split(" ")[0]} {x.description}</span>
                <span>{fmt(x.amount_cents, x.currency)}</span>
              </div>
              <p className="text-sm opacity-60">
                {name(x.paid_by)} paid · {x.spent_on}
                {x.currency !== cur && ` · ${fmt(x.amount_trip_cents, cur)}`}
              </p>
              {x.note && <p className="mt-1 text-sm">{x.note}</p>}
              <div className="mt-2 flex gap-2 text-sm">
                {x.receipt_path && (
                  <button className="rounded border px-3 py-1" onClick={async () => {
                    const r = await supabase.storage.from("receipts").createSignedUrl(x.receipt_path!, 120);
                    if (r.data) window.open(r.data.signedUrl, "_blank");
                  }}>Receipt</button>
                )}
                <button className="rounded border px-3 py-1" onClick={() => setForm({ editing: x })}>Edit</button>
                <button className="rounded border px-3 py-1" onClick={async () => {
                  if (!confirm(`Delete "${x.description}"?`)) return;
                  await supabase.rpc("delete_expense", { p_id: x.id });
                  load();
                }}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      {history.length > 0 && (
        <section>
          <h2 className="mb-1 font-semibold">Activity</h2>
          <ul className="space-y-1 text-sm opacity-70">
            {history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString()} · {h.text}</li>)}
          </ul>
        </section>
      )}
      <Account />
    </main>
  );
}
