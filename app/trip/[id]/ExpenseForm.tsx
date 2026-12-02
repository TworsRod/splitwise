"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { splitByWeights } from "@/lib/money";
import { convertMinor, digits, fetchRate, toMinor } from "@/lib/format";
import { shrinkImage } from "@/lib/image";
import { CATEGORIES } from "@/lib/categories";
import type { ExpenseRow, Member } from "@/lib/types";

const MODES = [
  ["equal", "Equally"], ["exact", "Exact amounts"], ["percent", "Percentages"], ["shares", "Shares"],
] as const;

export default function ExpenseForm({ tripId, tripCurrency, members, meId, editing, onDone }: {
  tripId: string; tripCurrency: string; members: Member[]; meId: string;
  editing: ExpenseRow | null; onDone: () => void;
}) {
  const e = editing;
  const [desc, setDesc] = useState(e?.description ?? "");
  const [amount, setAmount] = useState(e ? String(e.amount_cents / 10 ** digits(e.currency)) : "");
  const [currency, setCurrency] = useState(e?.currency ?? tripCurrency);
  const [rate, setRate] = useState(e ? String(e.rate) : "1");
  const [paidBy, setPaidBy] = useState(e?.paid_by ?? meId);
  const [mode, setMode] = useState<(typeof MODES)[number][0]>(e?.split_mode ?? "equal");
  const [inc, setInc] = useState<Record<string, boolean>>(
    Object.fromEntries(members.map((m) => [m.id, e ? e.expense_shares.some((s) => s.member_id === m.id) : true])),
  );
  // exact amounts / percentages / shares typed per person (a fresh edit starts blank)
  const [w, setW] = useState<Record<string, string>>({});
  const [category, setCategory] = useState(e?.category ?? "food");
  const [note, setNote] = useState(e?.note ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (currency.length !== 3 || editing) return;
    let live = true;
    fetchRate(currency, tripCurrency).then((r) => live && r && setRate(String(r)));
    return () => { live = false; };
  }, [currency, tripCurrency, editing]);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setErr("");
    const minor = toMinor(amount, currency);
    const r = Number(rate);
    if (!minor) return setErr("Enter an amount above zero.");
    if (!(r > 0)) return setErr("Enter a valid exchange rate.");
    const who = members.filter((m) => inc[m.id]);
    if (who.length === 0) return setErr("Pick at least one person.");
    const totalTrip = convertMinor(minor, currency, tripCurrency, r);
    let weights: number[];
    if (mode === "equal") weights = who.map(() => 1);
    else {
      weights = who.map((m) => Number(w[m.id] || 0));
      if (weights.some((x) => !(x >= 0)) || weights.every((x) => x === 0)) return setErr("Fill in the split for each person.");
      if (mode === "exact" && Math.abs(weights.reduce((a, b) => a + b, 0) - minor / 10 ** digits(currency)) > 0.005)
        return setErr("The exact amounts must add up to the total.");
      if (mode === "percent" && Math.abs(weights.reduce((a, b) => a + b, 0) - 100) > 0.005)
        return setErr("Percentages must add up to 100.");
    }
    const cents = splitByWeights(totalTrip, weights);
    const shares = Object.fromEntries(who.map((m, i) => [m.id, cents[i]]));
    setBusy(true);
    const { data: newId, error } = await supabase.rpc("save_expense_v2", {
      p_id: e?.id ?? null, p_trip: tripId, p_description: desc, p_paid_by: paidBy, p_amount_cents: minor,
      p_currency: currency, p_rate: r, p_amount_trip_cents: totalTrip, p_mode: mode,
      p_date: e?.spent_on ?? null, p_shares: shares,
      p_category: category, p_note: note, p_items: null,
    });
    if (error) { setBusy(false); return setErr(error.message); }
    try {
      let path = e?.receipt_path ?? null; // an edit keeps the old receipt unless a new one is chosen
      if (file) {
        path = `${tripId}/${crypto.randomUUID()}.jpg`;
        const up = await supabase.storage.from("receipts").upload(path, await shrinkImage(file), { contentType: "image/jpeg" });
        if (up.error) throw up.error;
      }
      if (path) await supabase.rpc("set_receipt", { p_expense: newId, p_path: path });
    } catch (x) {
      setBusy(false);
      return setErr(`Expense saved, but the receipt didn't upload: ${(x as Error).message}`);
    }
    setBusy(false);
    onDone();
  }

  const input = "w-full rounded border p-2";
  return (
    <form onSubmit={submit} className="space-y-3 rounded border p-3">
      <h2 className="font-semibold">{e ? "Edit expense" : "Add expense"}</h2>
      <input className={input} placeholder="What for? (e.g. Dinner)" required value={desc} onChange={(x) => setDesc(x.target.value)} />
      <div className="grid grid-cols-4 gap-1">
        {CATEGORIES.map(([k, l]) => (
          <button type="button" key={k} onClick={() => setCategory(k)}
            className={`rounded border px-1 py-1.5 text-xs ${category === k ? "bg-black text-white" : ""}`}>{l}</button>
        ))}
      </div>
      <div className="flex gap-2">
        <input className={input} inputMode="decimal" placeholder="Amount" required value={amount} onChange={(x) => setAmount(x.target.value)} />
        <input className={`${input} w-24 uppercase`} maxLength={3} minLength={3} required value={currency} onChange={(x) => setCurrency(x.target.value.toUpperCase())} />
      </div>
      {currency !== tripCurrency && (
        <label className="block text-sm">1 {currency} = <input className="w-28 rounded border p-1" inputMode="decimal" value={rate} onChange={(x) => setRate(x.target.value)} /> {tripCurrency}
          <span className="opacity-60"> (filled in automatically, change if your card rate differed)</span></label>
      )}
      <label className="block text-sm">Paid by
        <select className={input} value={paidBy} onChange={(x) => setPaidBy(x.target.value)}>
          {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
      </label>
      <label className="block text-sm">Split
        <select className={input} value={mode} onChange={(x) => setMode(x.target.value as typeof mode)}>
          {MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <ul className="space-y-1">
        {members.map((m) => (
          <li key={m.id} className="flex items-center gap-2">
            <input type="checkbox" checked={inc[m.id]} onChange={(x) => setInc({ ...inc, [m.id]: x.target.checked })} />
            <span className="flex-1">{m.name}</span>
            {mode !== "equal" && inc[m.id] && (
              <input className="w-24 rounded border p-1" inputMode="decimal" placeholder={mode === "percent" ? "%" : mode === "shares" ? "shares" : currency}
                value={w[m.id] ?? ""} onChange={(x) => setW({ ...w, [m.id]: x.target.value })} />
            )}
          </li>
        ))}
      </ul>
      <textarea className={input} rows={2} maxLength={500} placeholder="Note (optional)" value={note} onChange={(x) => setNote(x.target.value)} />
      <label className="block text-sm">Receipt photo {e?.receipt_path && "(already has one)"}
        <input className="block w-full text-sm" type="file" accept="image/*" onChange={(x) => setFile(x.target.files?.[0] ?? null)} />
      </label>
      {err && <p className="text-sm text-red-600">{err}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="flex-1 rounded bg-black p-2 text-white disabled:opacity-50">Save</button>
        <button type="button" className="rounded border p-2" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
