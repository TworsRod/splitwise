"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { digits, fmt, toMinor } from "@/lib/format";
import type { Settlement } from "@/lib/money";
import type { Member, SettlementRow } from "@/lib/types";

// One plan for the whole trip. Nobody pays per purchase: everything is added up and the
// fewest possible payments clear it. It recalculates whenever anything changes, for everyone.
export default function SettleUp({ plan, settlements, members, meId, cur, tripId, onChange }: {
  plan: Settlement[]; settlements: SettlementRow[]; members: Member[]; meId: string; cur: string;
  tripId: string; onChange: () => void;
}) {
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? "?";
  const [err, setErr] = useState("");

  async function run(p: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await p;
    if (error) setErr(error.message); else { setErr(""); onChange(); }
  }

  if (plan.length === 0 && settlements.length === 0) return null;
  const mine = plan.filter((p) => p.from === meId || p.to === meId);

  return (
    <section className="space-y-3 rounded-lg border-2 border-black p-3">
      <div>
        <h2 className="text-lg font-bold">Settle up</h2>
        {plan.length === 0 ? (
          <p className="text-sm text-green-700">Everyone is all square. 🎉</p>
        ) : (
          <p className="text-sm opacity-70">
            You don&apos;t pay for each purchase. Everything is added up and just {plan.length} payment{plan.length > 1 ? "s" : ""} will clear it for the whole group. This updates live as expenses change.
          </p>
        )}
      </div>

      {mine.length > 0 && (
        <ul className="space-y-1">
          {mine.map((p, i) => (
            <li key={i} className="rounded bg-black/5 p-2 font-medium">
              {p.from === meId ? `You pay ${name(p.to)} ${fmt(p.cents, cur)}` : `${name(p.from)} pays you ${fmt(p.cents, cur)}`}
            </li>
          ))}
        </ul>
      )}

      {plan.length > 0 && (
        <details open={mine.length === 0} className="text-sm">
          <summary className="cursor-pointer">Everyone&apos;s payments ({plan.length})</summary>
          <ul className="mt-2 space-y-1">
            {plan.map((p, i) => (
              <li key={i} className="flex items-center justify-between gap-2">
                <span>{name(p.from)} → {name(p.to)} <b>{fmt(p.cents, cur)}</b></span>
                <MarkPaid p={p} cur={cur} onPay={(cents) => run(supabase.rpc("record_settlement", { p_trip: tripId, p_from: p.from, p_to: p.to, p_cents: cents }))} />
              </li>
            ))}
          </ul>
        </details>
      )}
      {err && <p className="text-sm text-red-600">{err}</p>}

      {settlements.length > 0 && (
        <div className="text-sm">
          <h3 className="mb-1 font-medium">Payments made</h3>
          <ul className="space-y-1">
            {settlements.map((s) => (
              <PaymentRow key={s.id} s={s} cur={cur} text={`${name(s.from_member)} paid ${name(s.to_member)}`}
                onSave={(cents) => run(supabase.rpc("edit_settlement", { p_id: s.id, p_cents: cents }))}
                onUndo={() => run(supabase.rpc("undo_settlement", { p_id: s.id }))} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function MarkPaid({ p, cur, onPay }: { p: Settlement; cur: string; onPay: (cents: number) => void }) {
  const [open, setOpen] = useState(false);
  const [amt, setAmt] = useState(String(p.cents / 10 ** digits(cur)));
  if (!open) return <button className="shrink-0 rounded border px-3 py-1.5" onClick={() => setOpen(true)}>Mark paid</button>;
  return (
    <form className="flex shrink-0 items-center gap-1" onSubmit={(e) => {
      e.preventDefault();
      const c = toMinor(amt, cur);
      if (c) { onPay(c); setOpen(false); }
    }}>
      <input className="w-20 rounded border p-1" inputMode="decimal" aria-label="Amount paid" value={amt} onChange={(e) => setAmt(e.target.value)} />
      <button className="rounded bg-black px-2 py-1 text-white">OK</button>
      <button type="button" className="px-1" aria-label="Cancel" onClick={() => setOpen(false)}>✕</button>
    </form>
  );
}

function PaymentRow({ s, cur, text, onSave, onUndo }: {
  s: SettlementRow; cur: string; text: string; onSave: (cents: number) => void; onUndo: () => void;
}) {
  const [edit, setEdit] = useState(false);
  const [amt, setAmt] = useState(String(s.cents / 10 ** digits(cur)));
  if (edit) {
    return (
      <li className="flex items-center justify-between gap-2">
        <span>{text}</span>
        <form className="flex items-center gap-1" onSubmit={(e) => {
          e.preventDefault();
          const c = toMinor(amt, cur);
          if (c) { onSave(c); setEdit(false); }
        }}>
          <input className="w-20 rounded border p-1" inputMode="decimal" aria-label="Amount" value={amt} onChange={(e) => setAmt(e.target.value)} />
          <button className="rounded bg-black px-2 py-1 text-white">Save</button>
        </form>
      </li>
    );
  }
  return (
    <li className="flex items-center justify-between gap-2">
      <span>{text} {fmt(s.cents, cur)}</span>
      <span className="flex gap-2">
        <button className="underline" onClick={() => setEdit(true)}>Edit</button>
        <button className="underline" onClick={onUndo}>Undo</button>
      </span>
    </li>
  );
}
