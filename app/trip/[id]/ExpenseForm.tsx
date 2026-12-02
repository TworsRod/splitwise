"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { itemSubtotals, splitByWeights } from "@/lib/money";
import { convertMinor, digits, fetchRate, toMinor } from "@/lib/format";
import { shrinkImage } from "@/lib/image";
import { CATEGORIES } from "@/lib/categories";
import type { ExpenseRow, Member } from "@/lib/types";
import { parseReceipt } from "@/lib/receiptParse";
import { addToOutbox, isNetworkError } from "@/lib/outbox";

const loadDefaults = (tripId: string): { paidBy?: string; who?: string[] } => {
  try { return JSON.parse(localStorage.getItem(`defaults:${tripId}`) ?? "{}"); } catch { return {}; }
};
const saveDefaults = (tripId: string, d: { paidBy: string; who: string[] }) => {
  try { localStorage.setItem(`defaults:${tripId}`, JSON.stringify(d)); } catch { /* private mode: skip */ }
};

const MODES = [
  ["equal", "Equally"], ["exact", "Exact amounts"], ["percent", "Percentages"], ["shares", "Shares"],
  ["itemised", "By item (with tax and tip)"],
] as const;

type ItemRow = { name: string; amount: string; people: Record<string, boolean> };
type Saved = { items: { name: string; cents: number; people: string[] }[]; tax: number; tip: number };

export default function ExpenseForm({ tripId, tripCurrency, localCurrency, members, meId, editing, onDone }: {
  tripId: string; tripCurrency: string; localCurrency: string | null; members: Member[]; meId: string;
  editing: ExpenseRow | null; onDone: () => void;
}) {
  const e = editing;
  const [desc, setDesc] = useState(e?.description ?? "");
  const [amount, setAmount] = useState(e ? String(e.amount_cents / 10 ** digits(e.currency)) : "");
  const [currency, setCurrency] = useState(e?.currency ?? localCurrency ?? tripCurrency);
  const [rate, setRate] = useState(e ? String(e.rate) : (localCurrency ?? tripCurrency) === tripCurrency ? "1" : ""); // empty until the live rate arrives, so a foreign amount is never saved at 1:1
  const mem = useMemo(() => loadDefaults(tripId), [tripId]);
  const [spentOn, setSpentOn] = useState(e?.spent_on ?? new Date().toISOString().slice(0, 10));
  const [paidBy, setPaidBy] = useState(e?.paid_by ?? (members.some((m) => m.id === mem.paidBy) ? mem.paidBy! : meId));
  const saved = (e?.items ?? null) as Saved | null;
  const [mode, setMode] = useState<(typeof MODES)[number][0]>(saved ? "itemised" : (e?.split_mode ?? "equal"));
  const blank = (): ItemRow => ({ name: "", amount: "", people: Object.fromEntries(members.map((m) => [m.id, true])) });
  const [rows, setRows] = useState<ItemRow[]>(
    saved
      ? saved.items.map((i) => ({ name: i.name, amount: String(i.cents / 10 ** digits(e!.currency)), people: Object.fromEntries(members.map((m) => [m.id, i.people.includes(m.id)])) }))
      : [blank()],
  );
  const [rateNote, setRateNote] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState("");
  // Reads a receipt photo on this phone (nothing is uploaded). The reader is loaded only when someone taps scan.
  async function scan(f: File) {
    setScanning(true); setScanMsg("Reading the receipt… the first time this downloads the reader (about 10 MB).");
    try {
      const { recognize } = await import("tesseract.js");
      const { data } = await recognize(await shrinkImage(f), "eng");
      const r = parseReceipt(data.text);
      if (r.items.length === 0) { setScanMsg("Couldn't find any prices. Try a flatter, brighter photo, or type the items in."); return; }
      setRows(r.items.map((i) => ({ ...blank(), name: i.name, amount: i.amount })));
      if (r.tax) setTax(r.tax);
      setScanMsg(`Found ${r.items.length} items. Check each one against the receipt before saving.`);
    } catch { setScanMsg("Scanning didn't work (it needs a connection the first time). You can still type the items in."); }
    finally { setScanning(false); }
  }
  const [tax, setTax] = useState(saved && saved.tax ? String(saved.tax / 10 ** digits(e!.currency)) : "");
  const [tip, setTip] = useState(saved && saved.tip ? String(saved.tip / 10 ** digits(e!.currency)) : "");
  const [inc, setInc] = useState<Record<string, boolean>>(
    Object.fromEntries(members.map((m) => [m.id, e ? e.expense_shares.some((s) => s.member_id === m.id) : (mem.who ? mem.who.includes(m.id) : true)])),
  );
  // exact amounts / percentages / shares typed per person (a fresh edit starts blank)
  const [w, setW] = useState<Record<string, string>>({});
  const [category, setCategory] = useState(e?.category ?? "food");
  const [note, setNote] = useState(e?.note ?? "");
  const [repeat, setRepeat] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  // the rate follows the date of the expense; editing an old expense keeps its saved rate until you change the date or currency
  useEffect(() => {
    if (currency.length !== 3 || (editing && currency === editing.currency && spentOn === editing.spent_on)) return;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the rate while the new one loads
    setRate(currency === tripCurrency ? "1" : "");
    setRateNote("Looking up today's rate…");
    fetchRate(currency, tripCurrency, spentOn).then((r) => {
      if (!live) return;
      if (r) { setRate(String(r)); setRateNote(""); } else setRateNote(`Couldn't look up ${currency} to ${tripCurrency} (no connection, or an unknown currency). Type the rate you got.`);
    });
    return () => { live = false; };
  }, [currency, tripCurrency, editing, spentOn]);

  const itemMinor = rows.reduce((a, r) => a + (toMinor(r.amount, currency) ?? 0), 0);
  const optMinor = (t: string) => (t.trim() === "" ? 0 : toMinor(t, currency));
  const itemisedTotal = itemMinor + (optMinor(tax) ?? 0) + (optMinor(tip) ?? 0);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setErr("");
    const itemised = mode === "itemised";
    const minor = itemised ? itemisedTotal : toMinor(amount, currency);
    const r = Number(rate);
    if (!minor) return setErr(itemised ? "Add at least one item with an amount." : "Enter an amount above zero.");
    if (!(r > 0)) return setErr("Enter a valid exchange rate.");
    let who = members.filter((m) => inc[m.id]);
    let itemsJson: Saved | null = null;
    let weights: number[] = [];
    if (itemised) {
      const taxM = optMinor(tax), tipM = optMinor(tip);
      if (taxM === null || tipM === null) return setErr("Tax and tip must be amounts (or left empty).");
      const items = [];
      for (const row of rows) {
        const cents = toMinor(row.amount, currency);
        const people = members.filter((m) => row.people[m.id]).map((m) => m.id);
        if (!cents) return setErr("Every item needs an amount.");
        if (people.length === 0) return setErr(`Pick who had "${row.name || "an item"}".`);
        items.push({ name: row.name.trim(), cents, people });
      }
      const sub = itemSubtotals(items, members.map((m) => m.id));
      who = members.filter((m) => sub[m.id] > 0);
      weights = who.map((m) => sub[m.id]);
      itemsJson = { items, tax: taxM, tip: tipM };
    }
    if (who.length === 0) return setErr("Pick at least one person.");
    const totalTrip = convertMinor(minor, currency, tripCurrency, r);
    if (itemised) { /* weights already set from item subtotals */ }
    else if (mode === "equal") weights = who.map(() => 1);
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
    const ref = crypto.randomUUID(); // lets a retried save return the same expense instead of a duplicate
    const args = {
      p_id: e?.id ?? null, p_trip: tripId, p_description: desc, p_paid_by: paidBy, p_amount_cents: minor,
      p_currency: currency, p_rate: r, p_amount_trip_cents: totalTrip, p_mode: itemised ? "exact" : mode,
      p_date: spentOn, p_shares: shares,
      p_category: category, p_note: note, p_items: itemsJson,
    };
    let res: { data: string | null; error: { message: string } | null };
    try { res = await supabase.rpc("save_expense_v3", { ...args, p_ref: ref }); } catch (x) { res = { data: null, error: { message: (x as Error).message } }; }
    const { data: newId, error } = res;
    if (error && isNetworkError(error.message)) {
      if (e) { setBusy(false); return setErr("You're offline. New expenses can wait until you're back online, but edits need a connection."); }
      // new expense with no signal: keep it on this phone and send it when the connection returns
      addToOutbox(localStorage, { ref, tripId, queuedAt: new Date().toISOString(), args });
      saveDefaults(tripId, { paidBy, who: who.map((m) => m.id) });
      setBusy(false);
      return onDone();
    }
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
    if (repeat && !e) {
      const rec = await supabase.rpc("make_recurring", { p_expense: newId, p_frequency: repeat, p_ends: null });
      if (rec.error) { setBusy(false); return setErr(`Expense saved, but repeating failed: ${rec.error.message}`); }
    }
    saveDefaults(tripId, { paidBy, who: who.map((m) => m.id) });
    setBusy(false);
    onDone();
  }

  const input = "w-full rounded border p-2";
  return (
    <form onSubmit={submit} className="space-y-3 rounded border p-3">
      <h2 className="font-semibold">{e ? "Edit expense" : "Add expense"}</h2>
      <label className="block text-sm">What for?
        <input className={input} placeholder="e.g. Dinner" required value={desc} onChange={(x) => setDesc(x.target.value)} />
      </label>
      <div className="grid grid-cols-4 gap-1">
        {CATEGORIES.map(([k, l]) => (
          <button type="button" key={k} onClick={() => setCategory(k)}
            className={`rounded border px-1 py-1.5 text-xs ${category === k ? "bg-primary text-on-primary" : ""}`}>{l}</button>
        ))}
      </div>
      <div className="flex items-end gap-2">
        {mode === "itemised"
          ? <div className={`${input} bg-muted`}>Total {itemisedTotal ? (itemisedTotal / 10 ** digits(currency)).toFixed(digits(currency)) : "0"}</div>
          : <label className="block flex-1 text-sm">Amount
            <input className={input} inputMode="decimal" placeholder="0.00" required value={amount} onChange={(x) => setAmount(x.target.value)} />
          </label>}
        <label className="block w-24 text-sm">Currency
          <input className={`${input} uppercase`} maxLength={3} minLength={3} required value={currency} onChange={(x) => setCurrency(x.target.value.toUpperCase())} />
        </label>
      </div>
      {currency !== tripCurrency && (
        <label className="block text-sm">1 {currency} = <input className="w-28 rounded border p-1" inputMode="decimal" value={rate} onChange={(x) => setRate(x.target.value)} /> {tripCurrency}
          <span className="opacity-60"> (filled in automatically, change if your card rate differed)</span>
          {rateNote && <span role="status" className="mt-1 block text-notice-fg rounded bg-notice p-2">{rateNote}</span>}</label>
      )}
      <label className="block text-sm">Date
        <input className={input} type="date" required value={spentOn} onChange={(x) => setSpentOn(x.target.value)} />
      </label>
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
      {mode === "itemised" && (
        <div className="space-y-2">
          <label className="block rounded border border-dashed p-2 text-center text-sm">
            {scanning ? "Reading…" : "📷 Scan a receipt (beta)"}
            <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={scanning}
              onChange={(x) => { const f = x.target.files?.[0]; x.target.value = ""; if (f) scan(f); }} />
          </label>
          {scanMsg && <p role="status" className="text-xs opacity-70">{scanMsg}</p>}
          {rows.map((row, i) => (
            <div key={i} className="space-y-1 rounded border p-2">
              <div className="flex gap-2">
                <input className={input} placeholder="Item (e.g. Pizza)" value={row.name} onChange={(x) => setRows(rows.map((r, j) => (j === i ? { ...r, name: x.target.value } : r)))} />
                <input className={`${input} w-28`} inputMode="decimal" placeholder="Price" value={row.amount} onChange={(x) => setRows(rows.map((r, j) => (j === i ? { ...r, amount: x.target.value } : r)))} />
              </div>
              <div className="flex flex-wrap gap-1">
                {members.map((m) => (
                  <button type="button" key={m.id}
                    onClick={() => setRows(rows.map((r, j) => (j === i ? { ...r, people: { ...r.people, [m.id]: !r.people[m.id] } } : r)))}
                    className={`rounded-full border px-2 py-0.5 text-xs ${row.people[m.id] ? "bg-primary text-on-primary" : ""}`}>{m.name}</button>
                ))}
                {rows.length > 1 && <button type="button" className="ml-auto text-xs underline" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>}
              </div>
            </div>
          ))}
          <button type="button" className="w-full rounded border p-1.5 text-sm" onClick={() => setRows([...rows, blank()])}>+ Add item</button>
          <div className="flex gap-2">
            <input className={input} inputMode="decimal" placeholder="Tax / service charge" value={tax} onChange={(x) => setTax(x.target.value)} />
            <input className={input} inputMode="decimal" placeholder="Tip" value={tip} onChange={(x) => setTip(x.target.value)} />
          </div>
          <p className="text-xs opacity-60">Tax and tip are shared in proportion to what each person ordered. Tap a name to add or remove them from an item.</p>
        </div>
      )}
      <ul className={mode === "itemised" ? "hidden" : "space-y-1"}>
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
      {!e && (
        <label className="block text-sm">Repeat
          <select className={input} value={repeat} onChange={(x) => setRepeat(x.target.value)}>
            <option value="">Doesn&apos;t repeat</option>
            <option value="daily">Every day</option>
            <option value="weekly">Every week</option>
            <option value="monthly">Every month</option>
          </select>
        </label>
      )}
      {err && <p className="text-sm text-negative">{err}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="flex-1 rounded bg-primary p-2 text-on-primary disabled:opacity-50">Save</button>
        <button type="button" className="rounded border p-2" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
