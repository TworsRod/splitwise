"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
const Qr = dynamic(() => import("../../Qr"), { loading: () => <div className="skeleton size-48" aria-hidden /> });
const CurrencyPicker = dynamic(() => import("../../CurrencyPicker"), { loading: () => <div className="skeleton h-12" aria-hidden /> });
import Money from "../../Money";
import { useConfirm } from "../../Confirm";
import { supabase } from "@/lib/supabase";
import { rememberMine } from "@/lib/activity";
import { addToOutbox, isNetworkError, plain, removeFromOutbox } from "@/lib/outbox";
import { digits, fetchRate, fmt, roundPlan, roundUnit, toMinor } from "@/lib/format";
import { normaliseMobile, paynowPayload } from "@/lib/paynow";
import type { Settlement } from "@/lib/money";
import type { Member, SettlementRow } from "@/lib/types";

// One plan for the whole trip. Nobody pays per purchase: everything is added up and the
// fewest possible payments clear it. It recalculates whenever anything changes, for everyone.
export default function SettleUp({ direct, onDirect, plan: planIn, settlements, members, meId, cur, tripId, tripName, onChange }: {
  direct: boolean; onDirect: (v: boolean) => void; plan: Settlement[]; settlements: SettlementRow[]; members: Member[]; meId: string; cur: string;
  tripId: string; tripName: string; onChange: () => unknown;
}) {
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? "?";
  const [err, setErr] = useState("");
  const [ask, askUi] = useConfirm();
  const [alt, setAlt] = useState("");          // optional second currency, for paying in local money
  const [altRate, setAltRate] = useState<number | null>(null);
  const [qrFor, setQrFor] = useState<number | null>(null);
  const [copied, setCopied] = useState(""); // whose number was just copied
  const [noCopy, setNoCopy] = useState(""); // whose number the phone wouldn't copy
  const [round, setRound] = useState(false);   // round payments to a friendly step, remembered on this phone
  // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage only exists in the browser
  useEffect(() => { try { setRound(localStorage.getItem("roundPay") === "1"); } catch { /* optional */ } }, []);
  const unit = roundUnit(cur);
  const full = planIn;
  const plan = round ? roundPlan(full, unit) : full;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- never show the last currency's rate under this one's name
    setAltRate(null);
    if (alt.length !== 3 || alt === cur) return;
    let live = true;
    fetchRate(cur, alt).then((r) => live && setAltRate(r));
    return () => { live = false; };
  }, [alt, cur]);
  const showAlt = alt.length === 3 && alt !== cur && altRate;
  const approx = (cents: number) => showAlt ? ` (≈ ${fmt(Math.round((cents / 10 ** digits(cur)) * altRate * 10 ** digits(alt)), alt)})` : "";
  // you can only act on payments you are part of (or between people who have no account yet), matching the database rule
  const canAct = (from: string, to: string) => from === meId || to === meId || [from, to].every((id) => members.find((m) => m.id === id)?.is_placeholder);
  const mobileOf = (id: string) => (cur === "SGD" ? normaliseMobile(members.find((m) => m.id === id)?.paynow ?? "") : null);

  async function run(p: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await p;
    if (error) setErr(plain(error.message)); else { setErr(""); onChange(); }
  }

  // Mark paid works without a signal: the payment waits on this phone, counts straight away, and is sent when you're back online.
  // resolves once the list has reloaded, so the button can't be tapped twice for the same debt on a slow connection
  async function pay(from: string, to: string, cents: number) {
    const ref = crypto.randomUUID();
    rememberMine(localStorage, tripId, ref);
    let res: { error: { message: string } | null };
    try { res = await supabase.rpc("record_settlement", { p_trip: tripId, p_from: from, p_to: to, p_cents: cents, p_ref: ref }); } catch (x) { res = { error: { message: (x as Error).message } }; }
    if (res.error && isNetworkError(res.error.message)) {
      if (!addToOutbox(localStorage, { ref, tripId, queuedAt: new Date().toISOString(), op: "settle", args: { p_trip: tripId, p_from: from, p_to: to, p_cents: cents, p_description: `${name(from)} paid ${name(to)} ${fmt(cents, cur)}` } }))
        return setErr("Couldn't save: there's no signal and this phone's storage is full.");
      setErr(""); await onChange();
    } else if (res.error) setErr(res.error.message); else { setErr(""); await onChange(); }
  }
  if (full.length === 0 && settlements.length === 0) return null;
  const mine = plan.filter((p) => p.from === meId || p.to === meId);
  const others = plan.filter((p) => !mine.includes(p));

  return (
    <section className="space-y-3 rounded-2xl bg-surface p-4 shadow-sm">
      <div>
        <h2 className="text-xl font-bold">Settle up</h2>
        {plan.length === 0 ? (
          <p className="text-sm text-positive">{full.length ? "Only small leftovers are left (untick rounding to see them)." : <>Everyone&apos;s square.</>}</p>
        ) : (
          <p className="text-sm text-subtle">
            {direct
              ? `${plan.length} payment${plan.length > 1 ? "s" : ""}, each between people who shared costs.`
              : `${plan.length} payment${plan.length > 1 ? "s" : ""} clear${plan.length > 1 ? "" : "s"} everyone's balance.`}
          </p>
        )}
      </div>

      {mine.length > 0 && (
        <ul className="space-y-1">
          {mine.map((p, i) => (
            <li key={`${p.from}>${p.to}`} className="rounded-xl bg-muted p-3 text-base font-semibold">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="min-w-0 [overflow-wrap:anywhere]">{p.from === meId ? `You pay ${name(p.to)}` : `${name(p.from)} pays you`}</span>
                <span className="ml-auto"><Money cents={p.cents} cur={cur} />{approx(p.cents)}</span>
              </div>
              {p.from === meId && mobileOf(p.to) && (
                <div className="mt-2 font-normal">
                  <div className="flex flex-wrap gap-2">
                    <button className="min-h-[44px] rounded-xl border px-3" onClick={() => setQrFor(qrFor === i ? null : i)}>{qrFor === i ? "Hide PayNow QR" : "Pay with PayNow"}</button>
                    <button className="min-h-[44px] rounded-xl border px-3" onClick={() => {
                      const number = mobileOf(p.to)!.slice(3); // banking apps want the 8 digits
                      navigator.clipboard.writeText(number).then(() => { setNoCopy(""); setCopied(p.to); }, () => setNoCopy(p.to));
                    }}>{copied === p.to ? "Number copied ✓" : "Copy number"}</button>
                  </div>
                  {noCopy === p.to && <p role="alert" className="mt-1 text-sm text-negative">Couldn&apos;t copy. The number is {mobileOf(p.to)!.slice(3)}.</p>}
                  {qrFor === i && (
                    <div className="mt-2 space-y-1">
                      <Qr text={paynowPayload(mobileOf(p.to)!, p.cents, tripName)} label={`PayNow QR to pay ${name(p.to)} ${fmt(p.cents, cur)}`} />
                      <p className="text-sm text-subtle">Scan this with your banking app. Only one phone? Screenshot it, then choose the picture in your app&apos;s QR scanner. Tap Mark paid below once it&apos;s sent.</p>
                    </div>
                  )}
                </div>
              )}
              <MarkPaid big p={p} cur={cur} onPay={(cents) => pay(p.from, p.to, cents)} />
            </li>
          ))}
        </ul>
      )}

      {others.length > 0 && (
        <details open={mine.length === 0} className="text-sm">
          <summary className="cursor-pointer">{mine.length ? "Other payments" : "All payments"} ({others.length})</summary>
          <ul className="mt-2 space-y-1">
            {others.map((p) => (
              <li key={`${p.from}>${p.to}`} className="flex items-center justify-between gap-2">
                <span className="min-w-0 [overflow-wrap:anywhere]">{name(p.from)} → {name(p.to)} <b>{fmt(p.cents, cur)}</b>{approx(p.cents)}</span>
                {canAct(p.from, p.to) && <MarkPaid p={p} cur={cur} onPay={(cents) => pay(p.from, p.to, cents)} />}
              </li>
            ))}
          </ul>
        </details>
      )}
      {full.length > 0 && (
      <details className="group text-sm">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2">
          Options<span className="opacity-40 transition-transform group-open:rotate-90" aria-hidden>›</span>
        </summary>
        <div className="space-y-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={round} onChange={(e) => { setRound(e.target.checked); try { localStorage.setItem("roundPay", e.target.checked ? "1" : "0"); } catch { /* optional */ } }} />
          Round payments to the nearest {fmt(unit, cur)}
        </label>
      {round && full.length > plan.length && <p className="text-xs text-subtle">Leftovers smaller than that are ignored.</p>}

      {plan.length > 0 && (
        <div role="radiogroup" aria-label="How to settle" className="flex rounded-xl bg-muted p-1 text-sm">
          {([[false, "Fewest payments"], [true, "Who owes whom"]] as const).map(([v, label]) => (
            <button key={label} role="radio" aria-checked={direct === v} onClick={() => onDirect(v)}
              className={`min-h-[44px] flex-1 rounded-lg px-2 ${direct === v ? "bg-surface font-semibold shadow-sm" : "text-subtle"}`}>{label}</button>
          ))}
        </div>
      )}

      {plan.length > 0 && (
        <div className="text-sm">Show amounts in another currency too (optional)
          <span className="mt-1 block"><CurrencyPicker label="Other currency" value={alt} onChange={setAlt} allowNone="None" pinned={[cur]} /></span>
          {alt.length === 3 && alt !== cur && !altRate && <span className="ml-2 text-subtle">looking up the rate…</span>}
        </div>
      )}
        </div>
      </details>
      )}
      {err && <p role="alert" className="text-sm text-negative">{err}</p>}

      {settlements.length > 0 && (
        <div className="text-sm">
          <h3 className="mb-1 font-medium">Payments made</h3>
          <ul className="space-y-1">
            {settlements.map((s) => s.id.startsWith("pending:") ? (
              <li key={s.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 [overflow-wrap:anywhere]">{name(s.from_member)} paid {name(s.to_member)} {fmt(s.cents, cur)} <span className="text-subtle">· waiting to sync</span></span>
                <button className="underline" onClick={() => { removeFromOutbox(localStorage, tripId, s.id.slice("pending:".length)); onChange(); }}>Discard</button>
              </li>
            ) : (
              <PaymentRow key={s.id} s={s} cur={cur} canEdit={canAct(s.from_member, s.to_member)} text={`${name(s.from_member)} paid ${name(s.to_member)}`}
                onSave={(cents) => run(supabase.rpc("edit_settlement", { p_id: s.id, p_cents: cents }))}
                onUndo={async () => { if (await ask(`Undo "${name(s.from_member)} paid ${name(s.to_member)} ${fmt(s.cents, cur)}"? It goes back to being owed.`, "Undo payment")) run(supabase.rpc("undo_settlement", { p_id: s.id })); }} />
            ))}
          </ul>
        </div>
      )}
      {askUi}
    </section>
  );
}

// big: the full-width button on your own payment cards
function MarkPaid({ p, cur, onPay, big }: { p: Settlement; cur: string; onPay: (cents: number) => Promise<void>; big?: boolean }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [amt, setAmt] = useState(String(p.cents / 10 ** digits(cur)));
  const [bad, setBad] = useState(false);
  // fill the amount in when the box opens, not when the row first appears, so it is always this payment's current amount
  if (saving) return <span role="status" className={`shrink-0 px-3 py-1.5 text-subtle ${big ? "mt-2 block text-center" : ""}`}>Saving…</span>;
  if (!open) return <button className={big ? "mt-2 min-h-[44px] w-full rounded-xl bg-primary px-3 text-on-primary" : "shrink-0 rounded-xl border px-3 py-1.5"} onClick={() => { setAmt(String(p.cents / 10 ** digits(cur))); setBad(false); setOpen(true); }}>Mark paid</button>;
  return (
    <form className={`flex shrink-0 flex-col items-end ${big ? "mt-2" : ""}`} onSubmit={async (e) => {
      e.preventDefault();
      const c = toMinor(amt, cur);
      if (!c) return setBad(true);
      setOpen(false); setSaving(true);
      await onPay(c);
      setSaving(false);
    }}>
      <span className="flex items-center gap-1">
        <input className="w-20 rounded-xl border p-1" inputMode="decimal" aria-label="Amount paid" value={amt} onChange={(e) => { setAmt(e.target.value); setBad(false); }} />
        <button data-haptic="strong" className="rounded-xl bg-primary px-2 py-1 text-on-primary">Confirm</button>
        <button type="button" className="px-1" aria-label="Cancel" onClick={() => setOpen(false)}>✕</button>
      </span>
      {bad && <Bad />}
    </form>
  );
}

const Bad = () => <span role="alert" className="text-sm font-normal text-negative">Enter an amount above zero.</span>;

function PaymentRow({ s, cur, text, canEdit, onSave, onUndo }: {
  s: SettlementRow; cur: string; text: string; canEdit: boolean; onSave: (cents: number) => void; onUndo: () => void;
}) {
  const [edit, setEdit] = useState(false);
  const [amt, setAmt] = useState(String(s.cents / 10 ** digits(cur)));
  const [bad, setBad] = useState(false);
  if (edit) {
    return (
      <li className="flex items-center justify-between gap-2">
        <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
        <form className="flex shrink-0 flex-col items-end" onSubmit={(e) => {
          e.preventDefault();
          const c = toMinor(amt, cur);
          if (!c) return setBad(true);
          onSave(c); setEdit(false);
        }}>
          <span className="flex items-center gap-1">
            <input className="w-20 rounded-xl border p-1" inputMode="decimal" aria-label="Amount" value={amt} onChange={(e) => { setAmt(e.target.value); setBad(false); }} />
            <button className="rounded-xl bg-primary px-2 py-1 text-on-primary">Save</button>
            <button type="button" className="px-1" aria-label="Cancel" onClick={() => setEdit(false)}>✕</button>
          </span>
          {bad && <Bad />}
        </form>
      </li>
    );
  }
  return (
    <li className="flex items-center justify-between gap-2">
      <span className="min-w-0 [overflow-wrap:anywhere]">{text} {fmt(s.cents, cur)}</span>
      {canEdit && (
        <span className="flex gap-2">
          <button className="underline" onClick={() => { setAmt(String(s.cents / 10 ** digits(cur))); setBad(false); setEdit(true); }}>Edit</button>
          <button className="underline" onClick={onUndo}>Undo</button>
        </span>
      )}
    </li>
  );
}
