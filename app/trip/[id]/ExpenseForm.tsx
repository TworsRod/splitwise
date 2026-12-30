"use client";
import CatIcon from "../../CatIcon";
import { useReceiptPhotos } from "./useReceiptPhotos";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { itemSubtotals, splitByWeights, splitToWeights } from "@/lib/money";
import { convertMinor, cashDigits, digits, fetchRateCached, fmt, parseAmount, parseMoney, toMinor } from "@/lib/format";
import { shrinkImage } from "@/lib/image";
import { allCategories, QUICK, categoryLabel } from "@/lib/categories";
import { addZeros, cleanTyped, groupDigits, zerosKey } from "@/lib/amountInput";
import { buildHistory, quickPicks, suggest, type Hist } from "@/lib/suggest";
import CurrencyPicker from "../../CurrencyPicker";
import { haptic } from "@/lib/haptics";
import type { ExpenseRow, Member, RecurringRow } from "@/lib/types";
import { dayLabel, sameBill } from "@/lib/expenseView";
import { checkTotal, parseReceipt } from "@/lib/receiptParse";
import { addToOutbox, isNetworkError, plain } from "@/lib/outbox";
import { clampDay, parseTag } from "@/lib/tripLook";

// the people left out last time are remembered (not the people included), so someone who joins later starts ticked
const loadDefaults = (tripId: string): { paidBy?: string; skip?: string[]; who?: string[]; mode?: string } => {
  try { return JSON.parse(localStorage.getItem(`defaults:${tripId}`) ?? "{}"); } catch { return {}; }
};
const saveDefaults = (tripId: string, d: { paidBy: string; skip?: string[]; mode?: string }) => {
  try { localStorage.setItem(`defaults:${tripId}`, JSON.stringify(d)); } catch { /* private mode: skip */ }
};

const HIST_KEY = "descHist";
const loadHist = (): Hist[] => { try { return JSON.parse(localStorage.getItem(HIST_KEY) ?? "[]"); } catch { return []; } };
const saveHist = (rows: { description: string; category: string }[]) => {
  try { localStorage.setItem(HIST_KEY, JSON.stringify(buildHistory(rows, loadHist()).sort((a, b) => b.n - a.n).slice(0, 200))); } catch { /* optional */ }
};
const RECENT_KEY = "recentAdds";
const recentSig = (sig: string) => { try { return (JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as { s: string; t: number }[]).some((x) => x.s === sig && Date.now() - x.t < 120000); } catch { return false; } };
const noteSig = (sig: string) => { try { const l = (JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as { s: string; t: number }[]).filter((x) => Date.now() - x.t < 120000); localStorage.setItem(RECENT_KEY, JSON.stringify([...l, { s: sig, t: Date.now() }])); } catch { /* optional */ } };
// today's date on this phone (not UTC, which is yesterday for part of the morning in Asia)
const dayIso = (back = 0) => new Date(Date.now() - back * 864e5).toLocaleDateString("en-CA");

const MODES = [
  ["equal", "Equally"], ["exact", "Exact amounts"], ["percent", "Percentages"], ["shares", "Shares"],
  ["itemised", "By item"],
] as const;

type ItemRow = { name: string; amount: string; people: Record<string, boolean> };
type Saved = { items: { name: string; cents: number; people: string[] }[]; tax: number; tip: number; sc?: number; gst?: number };

export default function ExpenseForm({ tripId, tripCurrency, localCurrency, localRate, tripStart, tripEnd, members, meId, myUid, editing, duplicate, keepDate, series, seriesOn, history, onStored, onDone, onDirty }: {
  tripId: string; tripCurrency: string; localCurrency: string | null; localRate?: number | null; tripStart: string | null; tripEnd: string | null; members: Member[]; meId: string; myUid: string;
  editing: ExpenseRow | null; duplicate?: boolean; keepDate?: boolean; history: ExpenseRow[]; onStored: () => void; onDone: () => void; onDirty: (dirty: boolean) => void;
  series?: RecurringRow | null; // the repeat this expense belongs to, while it is still running
  seriesOn?: boolean; // opened from the Repeating list, so "future repeats too" starts ticked
}) {
  const src = editing; // what the form starts from
  const e = duplicate ? null : editing; // what is being changed: a copy saves as a brand-new expense
  const [desc, setDesc] = useState(src?.description ?? "");
  const [amount, setAmount] = useState(src ? String(src.amount_cents / 10 ** digits(src.currency)) : "");
  const [currency, setCurrency] = useState(src?.currency ?? localCurrency ?? tripCurrency);
  const [rate, setRate] = useState(src ? String(src.rate) : (localCurrency ?? tripCurrency) === tripCurrency ? "1" : ""); // empty until the live rate arrives, so a foreign amount is never saved at 1:1
  const mem = useMemo(() => loadDefaults(tripId), [tripId]);
  const [spentOn, setSpentOn] = useState(e?.spent_on ?? (keepDate ? src?.spent_on : null) ?? clampDay(dayIso(), tripStart, tripEnd)); // a new expense starts inside the trip dates
  const [paidBy, setPaidBy] = useState(members.some((m) => m.id === src?.paid_by) ? src!.paid_by : members.some((m) => m.id === mem.paidBy) ? mem.paidBy! : meId);
  // several people paid: each puts in an amount (in this expense's currency); they must add up to the total
  const srcPayers = src?.expense_payers && src.expense_payers.length > 1 ? src.expense_payers : null;
  const [several, setSeveral] = useState(!!srcPayers);
  const [pay, setPay] = useState<Record<string, string>>(() => {
    if (!srcPayers || !src) return {};
    const parts = splitByWeights(src.amount_cents, srcPayers.map((p) => p.cents));
    return Object.fromEntries(srcPayers.map((p, i) => [p.member_id, String(parts[i] / 10 ** digits(src.currency))]));
  });
  const [tags, setTags] = useState<string[]>(src?.tags ?? []);
  const [tagText, setTagText] = useState("");
  const saved = (src?.items ?? null) as Saved | null;
  const [mode, setMode] = useState<(typeof MODES)[number][0]>(saved ? "itemised" : (src?.split_mode ?? (["equal", "exact", "percent", "shares"].includes(mem.mode ?? "") ? mem.mode : "equal") as "equal"));
  const blank = (): ItemRow => ({ name: "", amount: "", people: Object.fromEntries(members.map((m) => [m.id, !m.removed_at])) });
  const [rows, setRows] = useState<ItemRow[]>(
    saved
      ? saved.items.map((i) => ({ name: i.name, amount: String(i.cents / 10 ** digits(src!.currency)), people: Object.fromEntries(members.map((m) => [m.id, i.people.includes(m.id)])) }))
      : [blank()],
  );
  const [rateNote, setRateNote] = useState("");
  const [autoDesc, setAutoDesc] = useState(false); // the title was filled in from a category or quick pick, so the next pick may replace it
  const [asked, setAsked] = useState<{ key: string; msg: string } | null>(null); // the "added twice?" warning, and the bill it was about
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read once when the form opens
  const hist = useMemo(() => buildHistory(history.filter((h) => !h.deleted_at), loadHist()), []);
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState("");
  // Reads a receipt photo on this phone (nothing is uploaded). The reader is loaded only when someone taps scan.
  async function scan(f: File) {
    setScanning(true); setScanMsg("Reading the receipt… the first time this downloads the reader (about 5 MB).");
    try {
      const { recognize } = await import("tesseract.js");
      // the reader comes from this app (scripts/copy-tesseract.mjs), and the service worker keeps it for next time
      const { data } = await recognize(await shrinkImage(f), "eng", { workerPath: "/tesseract/worker.min.js", corePath: "/tesseract", langPath: "/tesseract", workerBlobURL: false });
      const r = parseReceipt(data.text, cashDigits(currency)); // receipts in rupiah or forint have no cents
      if (r.items.length === 0) { setScanMsg("Couldn't find any prices. Try a flatter, brighter photo, or type the items in."); return; }
      setRows(r.items.map((i) => ({ ...blank(), name: i.name, amount: i.amount })));
      setScanMsg(`Found ${r.items.length} items${r.tax ? ", tax" : ""}${r.tip ? " and a tip" : ""}. ${checkTotal(r) || "Check each one against the receipt before saving."} You can edit any line.`);
    } catch { setScanMsg("Scanning didn't work (it needs a connection the first time). You can still type the items in."); }
    finally { setScanning(false); }
  }
  // service charge and GST as percentages: GST is charged on top of the service charge, as in Singapore
  const [sc, setSc] = useState(saved?.sc ? String(saved.sc) : "");
  const [gst, setGst] = useState(saved?.gst ? String(saved.gst) : "");
  // older saves on this phone listed who was included (`who`) instead of who was left out
  const skip = mem.skip ?? (mem.who && members.filter((m) => !mem.who!.includes(m.id)).map((m) => m.id));
  const [inc, setInc] = useState<Record<string, boolean>>(
    Object.fromEntries(members.map((m) => [m.id, src ? src.expense_shares.some((s) => s.member_id === m.id) : !skip?.includes(m.id)])),
  );
  // exact amounts / percentages / shares typed per person; editing starts from what was saved
  const [w, setW] = useState<Record<string, string>>(() => {
    if (!src || src.items || src.split_mode === "equal") return {};
    const got = members.flatMap((m) => src.expense_shares.filter((s) => s.member_id === m.id));
    // a copy without someone who has left: don't quietly spread their part over the others, leave the boxes to be typed
    if (got.length < src.expense_shares.length && src.split_mode !== "shares") return {};
    const vals = splitToWeights(src.split_mode, got.map((s) => s.cents), src.amount_cents, digits(src.currency));
    return Object.fromEntries(got.map((s, i) => [s.member_id, String(vals[i])]));
  });
  const [w0] = useState(w);
  const [category, setCategory] = useState(src?.category ?? "food");
  const [note, setNote] = useState(src?.note ?? "");
  const [repeat, setRepeat] = useState("");
  const [future, setFuture] = useState(!!seriesOn);
  const [freq, setFreq] = useState(series?.frequency ?? "monthly");
  const oldPaths = src?.receipt_paths?.length ? src.receipt_paths : src?.receipt_path ? [src.receipt_path] : [];
  const { keep, setKeep, files, setFiles } = useReceiptPhotos(!!e, duplicate, oldPaths);
  const [err, setErrRaw] = useState("");
  const setErr = (m: string) => { setErrRaw(m); if (m) haptic(3); }; // three taps when something needs fixing
  const [busy, setBusy] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null); // saved, but a photo or the repeat failed: trying again must change it, not add another
  const rateTyped = useRef(false); // a rate typed by hand stays until the currency changes
  const attempt = useRef({ key: "", ref: "" });
  // shown as "1 home = N foreign" when the foreign unit is worth less; `rate` itself is always foreign -> home
  const [flip, setFlip] = useState(Number(rate) > 0 && Number(rate) < 1);
  const [typedRate, setTypedRate] = useState<string | null>(null);
  const autoRate = (r: string) => { setRate(r); setTypedRate(null); if (Number(r) > 0) setFlip(Number(r) < 1); };
  const pickCurrency = (c: string) => { rateTyped.current = false; setTypedRate(null); setCurrency(c); };
  const rateBox = typedRate ?? (flip && Number(rate) > 0 ? String(Number((1 / Number(rate)).toPrecision(6))) : rate);
  function typeRate(v: string) {
    rateTyped.current = true; setTypedRate(v);
    const n = parseAmount(v);
    setRate(!flip ? v : n > 0 ? String(Number((1 / n).toPrecision(8))) : "");
  }

  // the trip's own rate (what the money changer gave), used instead of looking one up
  const tripRate = localRate && currency === localCurrency && currency !== tripCurrency ? String(Number(localRate)) : "";

  // the rate follows the date of the expense; editing an old expense keeps its saved rate until you change the date or currency
  useEffect(() => {
    if (rateTyped.current || currency.length !== 3) return;
    // back on the saved currency and date: back to the saved rate, not whatever the other currency left behind
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the rate follows the currency and date
    if (editing && currency === editing.currency && spentOn === editing.spent_on) { autoRate(String(editing.rate)); setRateNote(""); return; }
    if (tripRate) { autoRate(tripRate); setRateNote(""); return; }
    let live = true;
    autoRate(currency === tripCurrency ? "1" : "");
    setRateNote("Looking up today's rate…");
    fetchRateCached(currency, tripCurrency, spentOn).then((r) => {
      if (!live || rateTyped.current) return;
      if (r) { autoRate(String(r.rate)); setRateNote(r.cachedOn ? `No connection. Using the last rate this phone saw for ${currency} (from ${r.cachedOn}). Change it if you know a better one.` : ""); } else setRateNote(`Couldn't look up ${currency} to ${tripCurrency} (no connection, or an unknown currency). Type the rate you got.`);
    });
    return () => { live = false; };
  }, [currency, tripCurrency, editing, spentOn, tripRate]);

  const itemMinor = rows.reduce((a, r) => a + (toMinor(r.amount, currency) ?? 0), 0);
  const pct = (t: string) => (t.trim() === "" ? 0 : /^\d*\.?\d+$/.test(t.trim()) ? Number(t) : NaN);
  const pctOn = sc.trim() !== "" || gst.trim() !== "";
  const scM = Math.round((itemMinor * (pct(sc) || 0)) / 100);
  const gstM = Math.round(((itemMinor + scM) * (pct(gst) || 0)) / 100);
  // By item: the amount typed in step 1 (after tax) is the total; items are pre-tax, and the difference is shared in proportion to them
  const itemisedTotal = toMinor(amount, currency) ?? 0;
  const extrasMinor = itemisedTotal - itemMinor;

  // the warning holds for that bill only: change the amount, currency or date and it is checked afresh
  const dupKey = `${amount}|${currency}|${spentOn}`;
  const dupAsk = asked?.key === dupKey;
  const [saved2, setSaved2] = useState(false);
  // a green "Saved" moment on the button before the sheet closes
  const finish = () => { setSaved2(true); setTimeout(onDone, 450); };

  // has anything been typed or picked? (the looked-up rate doesn't count, only one typed by hand)
  const snap = JSON.stringify([desc, amount, currency, typedRate, spentOn, paidBy, several, pay, tags, tagText, mode, rows, inc, w, category, note, repeat, sc, gst, files.length, keep.length, future, freq]);
  const [first] = useState(snap);
  useEffect(() => { onDirty(snap !== first && !savedId); });

  async function save() {
    setErr("");
    const itemised = mode === "itemised";
    const minor = itemised ? itemisedTotal : toMinor(amount, currency);
    const r = Number(rate);
    const description = desc.trim() || catName; // a blank title becomes the category, like "Food"
    if (!minor) return setErr("Enter the total (after tax) in step 1.");
    if (!(r > 0)) return setErr("Enter a valid exchange rate.");
    let who = members.filter((m) => inc[m.id]);
    let itemsJson: Saved | null = null;
    let weights: number[] = [];
    if (itemised) {
      if (Number.isNaN(pct(sc)) || Number.isNaN(pct(gst))) return setErr("Service charge and GST must be percentages like 10 and 9 (or left empty).");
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
      if (extrasMinor < 0) return setErr(`The items add up to more than the total (${fmt(-extrasMinor, currency)} too much). Check the prices.`);
      itemsJson = { items, tax: extrasMinor, tip: 0, ...(pctOn ? { sc: pct(sc), gst: pct(gst) } : {}) };
    }
    if (who.length === 0) return setErr("Pick at least one person.");
    const totalTrip = convertMinor(minor, currency, tripCurrency, r);
    if (itemised) { /* weights already set from item subtotals */ }
    else if (mode === "equal") weights = who.map(() => 1);
    else {
      // exact amounts go in as minor units, so what was typed is exactly what each person owes
      weights = who.map((m) => (mode === "exact" ? toMinor(w[m.id] ?? "", currency) ?? 0 : parseAmount(w[m.id] || "0")));
      if (weights.some((x) => !(x >= 0)) || weights.every((x) => x === 0)) return setErr("Fill in the split for each person.");
      if (mode === "exact" && weights.reduce((a, b) => a + b, 0) !== minor) return setErr("The exact amounts must add up to the total.");
      if (mode === "percent" && Math.abs(weights.reduce((a, b) => a + b, 0) - 100) > 0.005)
        return setErr("Percentages must add up to 100.");
    }
    const cents = splitByWeights(totalTrip, weights);
    let shares = Object.fromEntries(who.map((m, i) => [m.id, cents[i]]));
    // a split nobody touched is saved back to the cent (percentages only show two decimals)
    if (e && !itemised && w === w0 && mode === e.split_mode && totalTrip === e.amount_trip_cents && who.length === e.expense_shares.length && e.expense_shares.every((s) => who.some((m) => m.id === s.member_id)))
      shares = Object.fromEntries(e.expense_shares.map((s) => [s.member_id, s.cents]));
    let payers: Record<string, number> | null = null;
    let mainPayer = paidBy;
    if (several) {
      const who2 = members.filter((m) => toMinor(pay[m.id] ?? "", currency));
      if (who2.length === 0) return setErr("Enter how much each person paid.");
      if (who2.length > 8) return setErr("At most 8 people can pay one expense.");
      const typed = who2.map((m) => toMinor(pay[m.id], currency)!);
      if (typed.reduce((a, b) => a + b, 0) !== minor) return setErr(`What people paid must add up to ${fmt(minor, currency)}.`);
      if (who2.length === 1) mainPayer = who2[0].id;
      else {
        const parts = splitByWeights(totalTrip, typed);
        payers = Object.fromEntries(who2.map((m, i) => [m.id, parts[i]]));
        mainPayer = who2[typed.indexOf(Math.max(...typed))].id;
      }
    }
    const sig = [tripId, minor, currency, description.toLowerCase(), mainPayer].join("|");
    if (!dupAsk && !e && !duplicate && !savedId) {
      const warn = (msg: string) => { setAsked({ key: dupKey, msg }); haptic(3); };
      if (recentSig(sig)) return warn("You added exactly this less than 2 minutes ago. Tap Add anyway if it's a second one.");
      const other = sameBill(history, { amount_cents: minor, currency, spent_on: spentOn }, myUid);
      if (other) return warn(`${members.find((m) => m.user_id === other.created_by)?.name ?? "Someone"} already added ${fmt(minor, currency)} on ${dayLabel(spentOn)} ("${other.description}"). Tap Add anyway if yours is a different bill.`);
    }
    saveHist([{ description, category }]);
    setBusy(true);
    const args = {
      p_id: savedId ?? e?.id ?? null, p_trip: tripId, p_description: description, p_paid_by: mainPayer, p_amount_cents: minor,
      p_currency: currency, p_rate: r, p_amount_trip_cents: totalTrip, p_mode: itemised ? "exact" : mode,
      p_date: spentOn, p_shares: shares,
      p_category: category, p_note: note, p_items: itemsJson, p_tags: tags, p_payers: payers,
    };
    // saving the same thing again (say only the reply got lost) reuses the ref, so the server returns the first expense instead of adding another
    const key = JSON.stringify(args);
    if (attempt.current.key !== key) attempt.current = { key, ref: crypto.randomUUID() };
    const ref = attempt.current.ref;
    // an itemised bill says nothing about who to tick next time
    const remember = () => { noteSig(sig); saveDefaults(tripId, { paidBy, skip: itemised ? skip : members.filter((m) => !inc[m.id]).map((m) => m.id), mode: itemised ? undefined : mode }); };
    const queue = () => addToOutbox(localStorage, { ref, tripId, queuedAt: new Date().toISOString(), args });
    // instant: show it as "waiting to sync" and let the trip page send it in the background (a full phone saves it directly instead)
    if (!e && !savedId && files.length === 0 && !repeat && queue()) {
      onStored();
      remember();
      setBusy(false);
      return finish();
    }
    let res: { data: string | null; error: { message: string } | null };
    try { res = await supabase.rpc("save_expense_v4", { ...args, p_ref: ref }); } catch (x) { res = { data: null, error: { message: (x as Error).message } }; }
    const { data: newId, error } = res;
    if (error && isNetworkError(error.message)) {
      // photos and repeating can't wait on the phone, so saving without them would quietly lose them
      if (files.length || repeat || (series && future) || (e && keep.length !== oldPaths.length)) { setBusy(false); return setErr("You're offline, and changing photos or repeating needs a connection. Undo that change to save now, or try again when you're back online."); }
      // no signal: keep it on this phone and send it when the connection returns (an edit waits the same way, and the list already shows it)
      if (!queue()) { setBusy(false); return setErr("Couldn't save: there's no signal and this phone's storage is full. Free up some space, or try again with a signal."); }
      onStored();
      remember();
      setBusy(false);
      return finish();
    }
    // saving again can't work once someone else has changed it, so say what will
    if (error) { setBusy(false); return setErr(/changed or deleted this expense/.test(error.message) ? "Someone else changed or deleted this one while you had it open. Close this and open it again to see theirs." : error.message); }
    setSavedId(newId);
    onStored(); // it's on the server now, even if a photo or the repeat below fails
    noteSig(sig);
    try {
      const paths = [...keep]; // an edit keeps the old receipts you didn't remove
      for (const f of files) {
        const path = `${tripId}/${crypto.randomUUID()}.jpg`;
        const up = await supabase.storage.from("receipts").upload(path, await shrinkImage(f), { contentType: "image/jpeg" });
        if (up.error) throw up.error;
        paths.push(path);
      }
      if (paths.length || oldPaths.length) {
        const r = await supabase.rpc("set_receipts", { p_expense: newId, p_paths: paths });
        if (r.error) throw r.error;
      }
    } catch (x) {
      setBusy(false);
      const why = (x as Error).message; // the database refuses the upload once the trip or the day is full
      return setErr(`Expense saved, but the receipt didn't upload: ${/row-level security|policy/i.test(why) ? "the photo limit is reached (100 MB per trip, 60 new photos a day)." : plain(why)}`);
    }
    if (repeat && !e) {
      const rec = await supabase.rpc("make_recurring", { p_expense: newId, p_frequency: repeat, p_ends: null });
      if (rec.error) { setBusy(false); return setErr(`Expense saved, but repeating failed: ${plain(rec.error.message)}`); }
    }
    if (series && future) {
      const u = await supabase.rpc("update_recurring", { p_recurring: series.id, p_expense: newId, p_frequency: freq === series.frequency ? null : freq });
      if (u.error) { setBusy(false); return setErr(`This expense is saved, but future repeats weren't changed: ${plain(u.error.message)}`); }
    }
    remember();
    setBusy(false);
    finish();
  }

  const input = "w-full rounded-xl border bg-input-bg p-3";
  const lbl = "block text-sm font-medium";
  const pill = (on: boolean) => `min-h-[44px] max-w-full [overflow-wrap:anywhere] rounded-full border px-4 py-2 text-sm font-medium ${on ? "border-primary bg-primary text-on-primary" : "bg-input-bg"}`;
  const [step, setStep] = useState(0);
  const catName = categoryLabel(category).split(" ").slice(1).join(" ");
  const pickCategory = (k: string) => {
    setCategory(k);
    if (!desc.trim() || autoDesc) { setDesc(categoryLabel(k).split(" ").slice(1).join(" ")); setAutoDesc(true); } // tapping Food fills in "Food"
  };
  const zk = zerosKey(cashDigits(currency), Number(rate) || 0);
  const itemised = mode === "itemised";
  // tags already used in this trip, most used first
  const knownTags = useMemo(() => {
    const n: Record<string, number> = {};
    for (const h of history) if (!h.deleted_at) for (const t of h.tags ?? []) n[t] = (n[t] ?? 0) + 1;
    return Object.keys(n).sort((a, b) => n[b] - n[a]);
  }, [history]);
  const STEPS = ["Amount", "Who paid", "Split"];
  // how much of the total (or of 100%) is still unassigned, not counting one person's own box when given
  const splitLeft = (skip?: string) => {
    const total = mode === "percent" ? 100 : (toMinor(amount, currency) ?? 0) / 10 ** digits(currency);
    return total - members.filter((m) => inc[m.id] && m.id !== skip).reduce((a, m) => a + ((mode === "exact" ? parseMoney(w[m.id] ?? "", currency) : parseAmount(w[m.id] ?? "")) || 0), 0);
  };

  // on-screen number pad: no phone keyboard covering the form while you type the amount
  function key(k: string) {
    const d = digits(currency);
    if (k === "⌫") return setAmount(amount.slice(0, -1));
    if (k === "00" || k === "000") return setAmount(addZeros(amount, k));
    if (k === ".") { if (d === 0 || amount.includes(".")) return; return setAmount((amount || "0") + "."); }
    const dec = amount.split(".")[1];
    if (dec !== undefined && dec.length >= d) return;
    if (amount.replace(".", "").length >= 12) return;
    setAmount(amount === "0" ? k : amount + k);
  }

  // what's wrong with the first screen, if anything
  function amountProblem() {
    const d = digits(currency);
    if (!itemised && !toMinor(amount, currency)) return "Enter an amount above zero.";
    // e.g. 12.50 typed, then switched to dong: don't quietly round it (a thousands dot, "500.000", isn't a decimal)
    if (parseMoney(amount, currency) === parseAmount(amount) && (amount.split(".")[1]?.length ?? 0) > d) return d ? `${currency} only has ${d} decimal places. Check the amount.` : `${currency} has no decimals. Check the amount.`;
    return Number(rate) > 0 ? "" : "Enter a valid exchange rate.";
  }

  // when the usual split is already right, the first screen can save
  const quickWho = members.filter((m) => inc[m.id]).length;
  const quick = !e && mode === "equal" && !several && quickWho > 0;
  const onlyOne = quickWho === 1 && members.length > 1 ? members.find((m) => inc[m.id]) : undefined;
  function quickSave() {
    setErr("");
    const p = amountProblem();
    if (p) return setErr(p);
    save();
  }

  function next() {
    setErr("");
    if (step === 0) { const p = amountProblem(); if (p) return setErr(p); }
    // the server's limits, checked here so a saved-for-later expense isn't rejected afterwards
    if (step === 1 && !(spentOn >= dayIso(3650) && spentOn <= dayIso(-400))) return setErr("Pick a valid date.");
    setStep(step + 1);
  }

  return (
    <form onSubmit={(ev) => { ev.preventDefault(); if (step < 2) next(); else save(); }} className="space-y-4"
      // "return" on the phone keyboard in a split or item box must not save the expense before it's finished
      onKeyDown={(k) => { if (k.key === "Enter" && step === 2 && (k.target as HTMLElement).tagName === "INPUT") k.preventDefault(); }}>
      <ol className="flex gap-1" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} className={`flex-1 rounded-full py-1 text-center text-xs font-medium ${i === step ? "bg-primary text-on-primary" : i < step ? "bg-muted-strong" : "bg-muted text-subtle"}`}>{i + 1}. {s}</li>
        ))}
      </ol>

      {files.some((x) => x.name === "shared-receipt.jpg") && (
        <p role="status" className="rounded-xl bg-notice p-2 text-sm text-notice-fg">A photo shared into the app is attached to this expense.{" "}
          <button type="button" className="underline" onClick={() => setFiles(files.filter((x) => x.name !== "shared-receipt.jpg"))}>Remove it</button></p>
      )}

      {step === 0 && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {<input className="min-w-0 flex-1 rounded-xl border bg-input-bg p-3 text-3xl font-bold tabular-nums" inputMode="none" placeholder="0.00" aria-label="Amount" value={groupDigits(amount)} onChange={(x) => setAmount(cleanTyped(x.target.value))}
              onPaste={(x) => { const n = parseMoney(x.clipboardData.getData("text").replace(/[^\d.,]/g, "").replace(/^[.,]+|[.,]+$/g, ""), currency); if (n > 0) { x.preventDefault(); setAmount(String(n)); } }} />}
            <CurrencyPicker label="Currency" value={currency} onChange={pickCurrency} pinned={[localCurrency ?? "", tripCurrency].filter(Boolean)} />
          </div>
          {!itemised && Number(rate) > 0 && (
            <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Quick amounts">
              {[5, 10, 20, 50].map((v) => {
                const raw = currency === tripCurrency ? v : v / Number(rate);
                const mag = 10 ** Math.floor(Math.log10(raw));
                const n = Math.max(digits(currency) === 0 ? 1 : 0.01, Math.round(raw / mag) * mag); // one significant figure, e.g. 100000 dong
                const txt = String(Number(n.toFixed(digits(currency))));
                return <button type="button" key={v} onClick={() => setAmount(txt)} className="min-h-[40px] shrink-0 rounded-full border bg-input-bg px-4 text-sm font-medium tabular-nums">{groupDigits(txt)}</button>;
              })}
            </div>
          )}
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Number pad">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", cashDigits(currency) ? "." : zk ?? "", "0", "⌫"].map((k, i) => k
              ? <button type="button" key={k} aria-label={k === "⌫" ? "Delete last digit" : k === "." ? "Decimal point" : k.length > 1 ? `Add ${k}` : `Digit ${k}`} onClick={() => key(k)} className="min-h-[44px] rounded-xl bg-muted text-xl font-medium tabular-nums active:bg-muted-strong">{k}</button>
              : <span key={i} />)}
          </div>
          {currency !== tripCurrency && (
            <div className="space-y-1 rounded-xl bg-muted px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-3">
                <label className="flex items-center gap-2">1 {flip ? tripCurrency : currency} =
                  <input className="w-24 rounded-xl border bg-input-bg p-2" inputMode="decimal" aria-label="Exchange rate" value={rateBox} onChange={(x) => typeRate(x.target.value)} /> {flip ? currency : tripCurrency}
                </label>
                {Number(rate) > 0 && (itemised ? itemisedTotal : toMinor(amount, currency)) ? <p className="ml-auto font-semibold tabular-nums">≈ {fmt(convertMinor((itemised ? itemisedTotal : toMinor(amount, currency))!, currency, tripCurrency, Number(rate)), tripCurrency)}</p> : null}
              </div>
              {rateNote
                ? <p role="status" className="rounded-xl bg-notice p-2 text-notice-fg">{rateNote}</p>
                : <p className="text-xs text-subtle">{rate === tripRate ? "The trip's own rate. Change it if you paid by card." : "Filled in for you. Change it if your card differed."}</p>}
            </div>
          )}
          <label className={lbl}>What for?
            <input className={`${input} mt-1`} placeholder="e.g. Dinner (optional)" enterKeyHint="done" autoComplete="off" maxLength={120} value={desc}
              onChange={(x) => { setDesc(x.target.value); setAutoDesc(false); }} onKeyDown={(k) => { if (k.key === "Enter") { k.preventDefault(); (k.target as HTMLElement).blur(); } }} />
          </label>
          <div className="-mt-2 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Suggestions">
            {(desc.trim() && !autoDesc
              ? suggest(desc, category, hist).map((h) => ({ d: h.d, c: h.c }))
              : quickPicks(category, hist, QUICK[category] ?? []).map((d) => ({ d, c: category }))
            ).map((h) => (
              <button type="button" key={h.d} onClick={() => { setDesc(h.d); setAutoDesc(!(desc.trim() && !autoDesc)); if (h.c !== category) setCategory(h.c); }}
                className="min-h-[40px] shrink-0 rounded-full border bg-input-bg px-4 text-sm">{h.d}</button>
            ))}
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Category">
            {allCategories().map(([k, l]) => (
              <button type="button" key={k} aria-pressed={category === k} onClick={() => pickCategory(k)} className={`${pill(category === k)} inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap`}><CatIcon k={k} className="size-4" />{l.split(" ").slice(1).join(" ")}</button>
            ))}
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <div>
            <p className={lbl}>Who paid?</p>
            {!several && <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Paid by">
              {members.map((m) => (
                <button type="button" key={m.id} aria-pressed={paidBy === m.id} onClick={() => setPaidBy(m.id)} className={pill(paidBy === m.id)}>{m.id === meId ? `${m.name} (you)` : m.name}</button>
              ))}
            </div>}
            {several && (
              <div className="mt-2 space-y-2">
                <ul className="divide-y rounded-xl border">
                  {members.map((m) => (
                    <li key={m.id} className="flex min-h-[48px] flex-wrap items-center gap-x-3 px-3 py-1">
                      <label htmlFor={`pay-${m.id}`} className="min-w-0 flex-auto py-2 [overflow-wrap:anywhere]">{m.id === meId ? `${m.name} (you)` : m.name}</label>
                      <input id={`pay-${m.id}`} className="ml-auto w-28 rounded-xl border bg-input-bg p-2" inputMode="decimal" placeholder={currency} aria-label={`${m.name} paid`} value={pay[m.id] ?? ""} onChange={(x) => setPay({ ...pay, [m.id]: x.target.value })} />
                    </li>
                  ))}
                </ul>
                {(() => {
                  const total = itemised ? itemisedTotal : toMinor(amount, currency) ?? 0;
                  const got = members.reduce((a, m) => a + (toMinor(pay[m.id] ?? "", currency) ?? 0), 0);
                  return <p role="status" className={`text-sm tabular-nums ${got === total ? "text-positive" : "text-subtle"}`}>{got === total ? "Adds up to the total ✓" : `${fmt(Math.abs(total - got), currency)} ${got < total ? "still to account for" : "too much"}`}</p>;
                })()}
              </div>
            )}
            <button type="button" className="mt-2 text-sm underline" onClick={() => setSeveral(!several)}>{several ? "One person paid" : "Paid by more than one person"}</button>
          </div>
          <div>
            <p className={lbl}>Date</p>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Date shortcuts">
              <button type="button" aria-pressed={spentOn === dayIso()} onClick={() => setSpentOn(dayIso())} className={pill(spentOn === dayIso())}>Today</button>
              <button type="button" aria-pressed={spentOn === dayIso(1)} onClick={() => setSpentOn(dayIso(1))} className={pill(spentOn === dayIso(1))}>Yesterday</button>
            </div>
            <input className={`${input} mt-2`} type="date" aria-label="Date" required value={spentOn} onChange={(x) => setSpentOn(x.target.value)} />
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div>
            <p className={lbl}>How to split</p>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Split">
              {MODES.map(([v, l]) => <button type="button" key={v} aria-pressed={mode === v} onClick={() => setMode(v)} className={pill(mode === v)}>{l}</button>)}
            </div>
          </div>
          {itemised && (
            <div className="space-y-2">
              <label className="block rounded-xl border border-dashed p-3 text-center text-sm">
                {scanning ? "Reading…" : "📷 Scan a receipt (beta)"}
                <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={scanning}
                  onChange={(x) => { const f = x.target.files?.[0]; x.target.value = ""; if (f) scan(f); }} />
              </label>
              {scanMsg && <p role="status" className="text-xs text-subtle">{scanMsg}</p>}
              {rows.map((row, i) => (
                <div key={i} className="space-y-2 rounded-xl border p-2">
                  <div className="flex gap-2">
                    <input className={input} aria-label="Item name" placeholder="Item (e.g. Pizza)" value={row.name} onChange={(x) => setRows(rows.map((r, j) => (j === i ? { ...r, name: x.target.value } : r)))} />
                    <input className={`${input} w-28`} inputMode="decimal" aria-label="Item price" placeholder="Price" value={row.amount} onChange={(x) => setRows(rows.map((r, j) => (j === i ? { ...r, amount: x.target.value } : r)))} />
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {members.map((m) => (
                      <button type="button" key={m.id} aria-pressed={!!row.people[m.id]}
                        onClick={() => setRows(rows.map((r, j) => (j === i ? { ...r, people: { ...r.people, [m.id]: !r.people[m.id] } } : r)))}
                        className={`rounded-full border px-3 py-1 text-xs ${row.people[m.id] ? "border-primary bg-primary text-on-primary" : "bg-input-bg"}`}>{m.name}</button>
                    ))}
                    {rows.length > 1 && <button type="button" className="ml-auto text-xs underline" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>}
                  </div>
                </div>
              ))}
              <button type="button" className="w-full rounded-xl border p-2 text-sm" onClick={() => setRows([...rows, blank()])}>Add item</button>
              <p className={`text-sm tabular-nums ${extrasMinor < 0 ? "text-negative" : ""}`} role="status">
                Items {fmt(itemMinor, currency)} · SC/GST/extras {fmt(extrasMinor, currency)} · Total {fmt(itemisedTotal, currency)}
              </p>
              <div className="flex gap-2">
                <input className={input} inputMode="decimal" aria-label="Service charge percent" placeholder="Service %" value={sc} onChange={(x) => setSc(x.target.value)} />
                <input className={input} inputMode="decimal" aria-label="GST percent" placeholder="GST %" value={gst} onChange={(x) => setGst(x.target.value)} />
              </div>
              {pctOn && Math.abs(extrasMinor - (scM + gstM)) > 2 && <p role="status" className="text-xs text-negative tabular-nums">At those rates the extras would be {fmt(scM + gstM, currency)}, not {fmt(extrasMinor, currency)}. Check the prices or the rates (you can still save).</p>}
              <p className="text-xs text-subtle">Type the total after tax in step 1 and each item at its price before tax. The extra (service charge, GST) is shared in proportion to what each person ordered. The % boxes are just a check.</p>
            </div>
          )}
          {!itemised && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <button type="button" className={pill(members.every((m) => inc[m.id]))} onClick={() => setInc(Object.fromEntries(members.map((m) => [m.id, !m.removed_at || inc[m.id]])))}>Select all</button>
              <button type="button" className={pill(members.every((m) => !inc[m.id]))} onClick={() => setInc(Object.fromEntries(members.map((m) => [m.id, false])))}>Select none</button>
            </div>
          )}
          {(mode === "exact" || mode === "percent") && (
            <p role="status" className={`text-sm ${Math.abs(splitLeft()) < 0.005 ? "text-positive" : "text-subtle"}`}>
              {Math.abs(splitLeft()) < 0.005 ? "Adds up ✓"
                : splitLeft() > 0 ? `${mode === "percent" ? `${splitLeft().toFixed(1).replace(/\.0$/, "")}%` : fmt(Math.round(splitLeft() * 10 ** digits(currency)), currency)} left to split. Tap Rest next to a name to put it there.`
                : `${mode === "percent" ? `${(-splitLeft()).toFixed(1).replace(/\.0$/, "")}%` : fmt(Math.round(-splitLeft() * 10 ** digits(currency)), currency)} too much`}
            </p>
          )}
          {!itemised && (
            <ul className="divide-y rounded-xl border">
              {members.map((m) => (
                // the boxes drop under a long name rather than run off the screen
                <li key={m.id} className="flex min-h-[48px] flex-wrap items-center gap-x-3 px-3">
                  <span className="flex min-w-0 flex-auto items-center gap-3">
                    <input id={`inc-${m.id}`} type="checkbox" className="size-5 shrink-0" checked={inc[m.id]} onChange={(x) => setInc({ ...inc, [m.id]: x.target.checked })} />
                    <label htmlFor={`inc-${m.id}`} className="min-w-0 flex-1 py-2 [overflow-wrap:anywhere]">{m.name}</label>
                  </span>
                  {mode !== "equal" && inc[m.id] && (
                    <span className="ml-auto flex items-center gap-3 py-1">
                      {(mode === "exact" || mode === "percent") && splitLeft(m.id) > 0.004 && (
                        <button type="button" className="text-xs underline" aria-label={`Put the rest on ${m.name}`}
                          onClick={() => setW({ ...w, [m.id]: String(Number(splitLeft(m.id).toFixed(mode === "percent" ? 2 : digits(currency)))) })}>Rest</button>
                      )}
                      <input className="w-24 rounded-xl border bg-input-bg p-2" inputMode="decimal" aria-label={`${m.name} ${mode === "percent" ? "percent" : mode === "shares" ? "shares" : "amount"}`} placeholder={mode === "percent" ? "%" : mode === "shares" ? "shares" : currency}
                        value={w[m.id] ?? ""} onChange={(x) => setW({ ...w, [m.id]: x.target.value })} />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {series && e && (
            <div className="space-y-2 rounded-xl border p-3 text-sm">
              <label className="flex min-h-[44px] items-center gap-3"><input type="checkbox" className="size-5 shrink-0" checked={future} onChange={(x) => setFuture(x.target.checked)} /> Change future repeats too</label>
              {future && (
                <label className="block">How often
                  <select className={`${input} mt-1`} value={freq} onChange={(x) => setFreq(x.target.value)}>
                    <option value="daily">Every day</option>
                    <option value="weekly">Every week</option>
                    <option value="monthly">Every month</option>
                  </select>
                </label>
              )}
              <p className="text-subtle">Repeats already added stay as they are.</p>
            </div>
          )}
          <details className="rounded-xl border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Note, tags, photos, repeat{keep.length + files.length ? ` · ${keep.length + files.length} photo${keep.length + files.length === 1 ? "" : "s"} ✓` : ""}{tags.length ? ` · ${tags.length} tag${tags.length === 1 ? "" : "s"}` : ""}</summary>
            <div className="mt-3 space-y-3">
              <textarea className={input} rows={2} maxLength={500} aria-label="Note" placeholder="Note (optional)" value={note} onChange={(x) => setNote(x.target.value)} />
              <div>
                <p>Tags (optional)</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {tags.map((t) => <button type="button" key={t} aria-label={`Remove tag ${t}`} onClick={() => setTags(tags.filter((x) => x !== t))} className={pill(true)}>{t} ✕</button>)}
                  {tags.length < 5 && knownTags.filter((t) => !tags.includes(t)).slice(0, 6).map((t) => <button type="button" key={t} onClick={() => setTags([...tags, t])} className={pill(false)}>+ {t}</button>)}
                </div>
                {tags.length < 5 && (
                  <input className={`${input} mt-2`} maxLength={30} placeholder="New tag, e.g. Day trip, Work" enterKeyHint="done" aria-label="New tag" value={tagText}
                    onChange={(x) => setTagText(x.target.value)}
                    onKeyDown={(k) => { if (k.key === "Enter" || k.key === ",") { k.preventDefault(); setTags(parseTag(tagText, tags)); setTagText(""); } }}
                    onBlur={() => { if (tagText.trim()) { setTags(parseTag(tagText, tags)); setTagText(""); } }} />
                )}
              </div>
              <div>
                <p>Receipt photos (up to 3)</p>
                {keep.map((p, i) => <p key={p} className="mt-1">Saved photo {i + 1} <button type="button" className="ml-2 underline" onClick={() => setKeep(keep.filter((x) => x !== p))}>Remove</button></p>)}
                {files.map((f, i) => <p key={i} className="mt-1 truncate">{f.name} <button type="button" className="ml-2 underline" onClick={() => setFiles(files.filter((_, j) => j !== i))}>Remove</button></p>)}
                {keep.length + files.length < 3 && (
                  <input className="mt-1 block min-h-[44px] w-full file:mr-3 file:min-h-[44px] file:rounded-xl file:border file:bg-input-bg file:px-3" type="file" accept="image/*" multiple aria-label="Add receipt photos"
                    onChange={(x) => { const picked = [...(x.target.files ?? [])]; x.target.value = ""; setFiles([...files, ...picked].slice(0, 3 - keep.length)); }} />
                )}
              </div>
              {!e && (
                <label className="block">Repeat
                  <select className={`${input} mt-1`} value={repeat} onChange={(x) => setRepeat(x.target.value)}>
                    <option value="">Doesn&apos;t repeat</option>
                    <option value="daily">Every day</option>
                    <option value="weekly">Every week</option>
                    <option value="monthly">Every month</option>
                  </select>
                </label>
              )}
            </div>
          </details>
        </div>
      )}

      {/* pinned to the bottom of the sheet, so Next and any problem are always in view */}
      <div className="sticky -bottom-6 z-10 -mx-5 -mb-6 space-y-2 border-t bg-surface px-5 pb-6 pt-3">
      {(err || (dupAsk && (step === 2 || (step === 0 && quick)) && !busy && !saved2)) && <p role="alert" className="text-sm text-negative">{err || asked!.msg}</p>}
      {step === 0 && quick && (
        <button type="button" disabled={busy || saved2} onClick={quickSave} className={`min-h-[44px] w-full rounded-xl border px-4 py-2 text-sm font-semibold [overflow-wrap:anywhere] ${saved2 ? "border-positive bg-positive text-on-primary" : "border-primary text-primary disabled:opacity-50"}`}>
          {saved2 ? "Saved ✓" : busy ? "Saving…" : `${dupAsk ? "Add anyway" : "Save now"} · paid by ${paidBy === meId ? "you" : members.find((m) => m.id === paidBy)?.name ?? "?"}${quickWho > 1 ? `, split ${quickWho} ways` : onlyOne ? `, all on ${onlyOne.id === meId ? "you" : onlyOne.name}` : ""}`}
        </button>
      )}
      <div className="flex gap-2">
        {step > 0 && <button type="button" className="min-h-[48px] rounded-xl border px-5 font-medium" onClick={() => { setErr(""); setStep(step - 1); }}>Back</button>}
        {step < 2
          ? <button key="next" type="button" className="min-h-[48px] flex-1 rounded-xl bg-primary font-semibold text-on-primary" onClick={next}>Next</button>
          : <button key="save" data-haptic="strong" disabled={busy || saved2} className={`min-h-[48px] flex-1 rounded-xl ${saved2 ? "bg-positive" : "bg-primary"} font-semibold text-on-primary ${saved2 ? "" : "disabled:opacity-50"}`}>{saved2 ? "Saved ✓" : busy ? "Saving…" : dupAsk ? "Add anyway" : e ? "Save changes" : `Save ${fmt(itemised ? itemisedTotal : toMinor(amount, currency) ?? 0, currency)}`}</button>}
      </div>
      </div>
    </form>
  );
}
