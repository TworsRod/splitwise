"use client";
import { categoryName, newCategoryKey } from "@/lib/categories";
import { useConfirm } from "../../Confirm";
import Avatar from "../../Avatar";
import dynamic from "next/dynamic";
const CurrencyPicker = dynamic(() => import("../../CurrencyPicker"), { loading: () => <div className="skeleton h-12" aria-hidden /> });
import { useEffect, useState } from "react";
import Link from "next/link";
import Group from "../../Group";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { plain } from "@/lib/outbox";
import { allRows } from "@/lib/rows";
import { toCsv } from "@/lib/csv";
import { xlsx } from "@/lib/xlsx";
import { digits, fmt, parseAmount, parseMoney, toMinor } from "@/lib/format";
import { paidByText } from "@/lib/expenseView";
import { coverColour } from "@/lib/tripLook";
import { normaliseMobile } from "@/lib/paynow";
import type { ExpenseRow, Member, RecurringRow, SettlementRow, Trip } from "@/lib/types";

// A form field that follows the saved value when someone else changes it, so saving doesn't put back an old one.
function useServerState<T>(value: T) {
  const [state, setState] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); setState(value); }
  return [state, setState] as const;
}

export default function Settings({ tripId, trip, members, allMembers, expenses, settlements, recurring, meId, onChange, onEditSeries, personal, storage }: {
  tripId: string; trip: Trip; members: Member[]; allMembers: Member[]; expenses: ExpenseRow[];
  settlements: SettlementRow[]; recurring: RecurringRow[]; meId: string; onChange: () => void; onEditSeries: (latest: ExpenseRow) => void; personal: React.ReactNode; storage: React.ReactNode;
}) {
  const router = useRouter();
  const [ask, askUi] = useConfirm();
  const [name, setName] = useServerState(trip.name);
  const [currency, setCurrency] = useServerState(trip.currency);
  const [local, setLocal] = useServerState(trip.local_currency ?? "");
  const [budget, setBudget] = useServerState(trip.budget_cents ? String(trip.budget_cents / 10 ** digits(trip.currency)) : "");
  const [start, setStart] = useServerState(trip.start_on ?? "");
  const [end, setEnd] = useServerState(trip.end_on ?? "");
  const [emoji, setEmoji] = useServerState(trip.emoji ?? "");
  const [hue, setHue] = useServerState<number | null>(trip.hue);
  const me = allMembers.find((m) => m.id === meId);
  const isOwner = !!me && me.user_id === trip.owner_user; // the database refuses these for everyone else
  const [paynow, setPaynow] = useServerState(me?.paynow ?? "");
  const [link, setLink] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  // "Saved." goes away by itself; a problem stays until it's dismissed
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(""), 4000);
    return () => clearTimeout(t);
  }, [msg]);
  const input = "w-full rounded-xl border p-2";
  const btn = "rounded-xl border px-3 py-2";
  const card = "border-b border-line pb-4 last:border-0 last:pb-0"; // a section inside a group

  async function run(p: PromiseLike<{ error: { message: string } | null }>, ok = "Saved.") {
    setMsg(""); // so a second "Saved." gets its own four seconds
    const { error } = await p;
    if (error) { setErr(plain(error.message)); setMsg(""); } else { setErr(""); setMsg(ok); onChange(); }
  }

  // one builder for both files: CSV gets text amounts, Excel gets real numbers it can add up
  function exportRows(numeric: boolean) {
    const n = (id: string) => allMembers.find((m) => m.id === id)?.name ?? "?";
    const minor = (c: number, cur: string) => {
      const t = (c / 10 ** digits(cur)).toFixed(digits(cur));
      return numeric ? Number(t) : t;
    };
    const expenseRows: (string | number)[][] = [
      ["Date", "Description", "Category", "Paid by", "Amount", "Currency", `Amount (${trip.currency})`, "Split between", "Note"],
      ...expenses.map((e) => [
        e.spent_on, e.description, categoryName(e.category), paidByText(e, n, (c) => (c / 10 ** digits(trip.currency)).toFixed(digits(trip.currency))), minor(e.amount_cents, e.currency), e.currency,
        minor(e.amount_trip_cents, trip.currency),
        e.expense_shares.map((s) => `${n(s.member_id)} ${(s.cents / 10 ** digits(trip.currency)).toFixed(digits(trip.currency))}`).join("; "), e.note ?? "",
      ]),
    ];
    const payRows: (string | number)[][] = [
      ["Date", "Payment", `Amount (${trip.currency})`],
      ...settlements.map((s) => [new Date(s.created_at).toLocaleDateString("en-CA"), `${n(s.from_member)} paid ${n(s.to_member)}`, minor(s.cents, trip.currency)]), // the phone's date, not UTC
    ];
    return { expenseRows, payRows };
  }
  function download(blob: Blob, ext: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${trip.name.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, "_")}.${ext}`; // keeps accents and non-English letters
    a.click();
    URL.revokeObjectURL(url);
  }
  function exportCsv() {
    const { expenseRows, payRows } = exportRows(false);
    const rows = [...expenseRows, [], ["Payments made"], ...settlements.map((_, i) => [payRows[i + 1][0], payRows[i + 1][1], "", "", payRows[i + 1][2], trip.currency])];
    download(new Blob(["\ufeff" + toCsv(rows)], { type: "text/csv;charset=utf-8" }), "csv");
  }
  function exportXlsx() {
    const { expenseRows, payRows } = exportRows(true);
    const sheets = [{ name: "Expenses", rows: expenseRows }, ...(settlements.length ? [{ name: "Payments", rows: payRows }] : [])];
    download(new Blob([xlsx(sheets) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "xlsx");
  }

  return (
    <div className="space-y-3 text-sm">
      {askUi}
      <Group title={`People (${members.length})`}>
      <div className={card}>
        <ul className="mt-2 space-y-2">
          {members.map((m) => <PersonRow key={m.id} m={m} isMe={m.id === meId} isOwner={isOwner} run={run} ask={ask} />)}
        </ul>
        <p className="mt-2 text-subtle">Removing someone hides them and, if they had joined, ends their access and changes the invite link. They need a zero balance first.</p>
      </div>
      {isOwner && (
        <div className={`${card} space-y-2`}>
          <button className={btn} onClick={async () => {
            if (!(await ask("Make a new invite link? The old link will stop working for new people (everyone already in stays in).", "Make new link", false))) return;
            const { data, error } = await supabase.rpc("regenerate_invite", { p_trip: tripId });
            if (error) { setErr(plain(error.message)); return; }
            setLink(`${location.origin}/join#${data}`); setErr(""); onChange();
          }}>New invite link</button>
          {link && <p className="break-all">New link: {link}</p>}
        </div>
      )}
      </Group>
      <Group title="Trip settings">
      <form className={`${card} space-y-2`} onSubmit={(e) => {
        e.preventDefault();
        if (start && end && end < start) return setErr("The end date can't be before the start date.");
        run(supabase.rpc("set_trip_look", { p_trip: tripId, p_start: start || null, p_end: end || null, p_emoji: emoji.trim() || null, p_hue: hue }));
      }}>
        <h3 className="font-semibold">Dates and look</h3>
        <div className="flex gap-2">
          <label className="min-w-0 flex-1">Start<input type="date" className={`${input} mt-1`} value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <label className="min-w-0 flex-1">End<input type="date" className={`${input} mt-1`} value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        </div>
        <label className="block">Emoji<input className={`${input} mt-1`} maxLength={8} placeholder="🏝️" value={emoji} onChange={(e) => setEmoji(e.target.value)} /></label>
        <div role="group" aria-label="Colour" className="flex flex-wrap gap-2">
          {[null, 0, 25, 150, 190, 220, 270, 320].map((h) => (
            <button type="button" key={String(h)} aria-pressed={hue === h} aria-label={h === null ? "No colour" : `Colour ${h}`} onClick={() => setHue(h)}
              className={`grid size-10 place-items-center rounded-full border-2 text-white ${hue === h ? "border-foreground" : "border-transparent"}`} style={{ background: coverColour(h) ?? "var(--muted-strong)" }}>{h === null ? "–" : ""}</button>
          ))}
        </div>
        <p className="text-subtle">Dates label each expense with its day of the trip, and new expenses start inside them.</p>
        <button className={btn}>Save</button>
      </form>

      {trip.custom_categories && <CustomCategories tripId={tripId} list={trip.custom_categories} card={card} btn={btn} run={run} />}

      <form className={`${card} space-y-2`} onSubmit={(e) => { e.preventDefault(); run(supabase.rpc("set_local_currency", { p_trip: tripId, p_currency: local })); }}>
        <h3 className="font-semibold">Destination currency</h3>
        <CurrencyPicker label="Destination currency" value={local} onChange={setLocal} pinned={[trip.currency]} allowNone="No destination currency" />
        <p className="text-subtle">New expenses start in this currency. Balances and settling up stay in {trip.currency}.</p>
        <button className={btn}>Save</button>
      </form>

      {trip.local_rate !== undefined && trip.local_currency && trip.local_currency !== trip.currency && !trip.locked_at && <TripRate tripId={tripId} home={trip.currency} local={trip.local_currency} rate={trip.local_rate ?? null} card={card} btn={btn} run={run} />}

      {isOwner && (
        <form className={`${card} space-y-2`} onSubmit={(e) => { e.preventDefault(); run(supabase.rpc("update_trip", { p_trip: tripId, p_name: name, p_currency: currency })); }}>
          <h3 className="font-semibold">Trip</h3>
          <input className={input} required maxLength={80} aria-label="Trip name" value={name} onChange={(e) => setName(e.target.value)} />
          <CurrencyPicker label="Home currency" value={currency} onChange={setCurrency} pinned={local ? [local] : []} />
          <p className="text-subtle">The home currency can only change before the first expense is added. Changing it also clears the budget and stops repeating expenses.</p>
          <button className={btn}>Save trip</button>
        </form>
      )}

      <form className={`${card} space-y-2`} onSubmit={(e) => {
        e.preventDefault();
        // empty or 0 removes the budget; anything unreadable must not remove it by accident
        const cents = budget.trim() === "" || parseAmount(budget) === 0 ? 0 : toMinor(budget, trip.currency);
        if (cents === null) return setErr("Enter the budget as a number, like 2000.");
        run(supabase.rpc("set_budget", { p_trip: tripId, p_cents: cents }));
      }}>
        <h3 className="font-semibold">Budget (optional)</h3>
        <input className={input} inputMode="decimal" aria-label={`Trip budget in ${trip.currency}`} placeholder={`Total for the trip in ${trip.currency}`} value={budget} onChange={(e) => setBudget(e.target.value)} />
        <button className={btn}>Save budget</button>
      </form>
      {recurring.filter((r) => !r.stopped_at).length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold">Repeating expenses</h3>
          <ul className="space-y-1">
            {recurring.filter((r) => !r.stopped_at).map((r) => {
              // editing the latest one (with "future repeats" ticked) is how the whole series changes
              const latest = expenses.filter((x) => x.recurring_id === r.id).sort((a, b) => b.spent_on.localeCompare(a.spent_on) || b.created_at.localeCompare(a.created_at))[0];
              return (
                <li key={r.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{r.description} · {fmt(r.amount_cents, r.currency)} {r.frequency} · next {r.next_on}</span>
                  <span className="flex shrink-0 gap-2">
                    {latest && !trip.locked_at && <button className="min-h-[44px] underline" aria-label={`Edit the repeating ${r.description}`} onClick={() => onEditSeries(latest)}>Edit</button>}
                    <button className="min-h-[44px] underline" onClick={async () => { if (await ask(`Stop repeating "${r.description}"? The ones already added stay.`, "Stop repeating")) run(supabase.rpc("stop_recurring", { p_id: r.id }), "Stopped."); }}>Stop</button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className={`${card} space-y-2`}>
        <h3 className="font-semibold">{trip.locked_at ? "🔒 Trip is locked" : "Lock this trip"}</h3>
        <p className="text-subtle">{trip.locked_at ? "Nothing can be added or changed until it's unlocked." : "Once everyone is settled up, lock the trip so nobody can change it by accident."} Only the trip creator can do this.</p>
        {isOwner && <button className={btn} onClick={() => run(supabase.rpc("set_locked", { p_trip: tripId, p_locked: !trip.locked_at }))}>{trip.locked_at ? "Unlock trip" : "Lock trip"}</button>}
      </div>
      </Group>
      <Group title="Notifications and PayNow">
      {trip.currency === "SGD" && (
        <form className={`${card} space-y-2`} onSubmit={(e) => { e.preventDefault(); const n = paynow.trim() ? normaliseMobile(paynow)?.slice(3) : ""; if (n === undefined) return setErr("Enter a Singapore mobile number, like 9123 4567."); setPaynow(n); run(supabase.rpc("set_my_paynow", { p_trip: tripId, p_value: n })); }}>
          <h3 className="font-semibold">My PayNow number (optional)</h3>
          <input className={input} inputMode="tel" aria-label="My PayNow mobile number" placeholder="9123 4567" value={paynow} onChange={(e) => setPaynow(e.target.value)} />
          <p className="text-subtle">Friends in this trip will see it so they can pay you with a PayNow QR. Leave empty to remove it.</p>
          <button className={btn}>Save number</button>
        </form>
      )}
        {personal}
      </Group>
      <Group title="Export, photos and archive">
      <div className="flex flex-wrap gap-2">
        <Link className={`${btn} inline-flex items-center`} href={`/trip/${tripId}/summary`}>Trip summary (print or save as PDF)</Link>
        <button className={btn} onClick={exportXlsx}>Download as Excel (.xlsx)</button>
        <button className={btn} onClick={exportCsv}>Download as CSV</button>
        {isOwner && <button className={btn} onClick={async () => {
          const { error } = await supabase.rpc("set_archived", { p_trip: tripId, p_archived: !trip.archived_at });
          if (error) setErr(plain(error.message)); else if (!trip.archived_at) router.push("/"); else onChange();
        }}>{trip.archived_at ? "Restore trip" : "Archive trip"}</button>}
      </div>
      <ReceiptSpace tripId={tripId} locked={!!trip.locked_at} card={card} btn={btn} />
        {storage}
      </Group>
      {/* the same pop-up as a failed delete, so the result of a Save higher up the page is seen */}
      {(msg || err) && (
        <div role={err ? "alert" : "status"} className="fixed inset-x-4 bottom-28 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-foreground px-4 py-3 text-background shadow-lg">
          <span className="min-w-0 [overflow-wrap:anywhere]">{err || msg}</span>
          <button className="shrink-0 font-semibold underline" onClick={() => { setMsg(""); setErr(""); }}>Dismiss</button>
        </div>
      )}
    </div>
  );
}

function PersonRow({ m, isMe, isOwner, run, ask }: { isOwner: boolean; ask: (m: string, yes?: string, danger?: boolean) => Promise<boolean>; m: Member; isMe: boolean; run: (p: PromiseLike<{ error: { message: string } | null }>, ok?: string) => void }) {
  const [name, setName] = useServerState(m.name);
  const canRename = isOwner || isMe || m.is_placeholder;
  return (
    <li className="flex items-center gap-2">
      <Avatar id={m.id} name={m.name} />
      <input className="min-w-0 flex-1 rounded-xl border p-2 read-only:bg-muted read-only:text-subtle" maxLength={40} readOnly={!canRename} aria-label={`Name for ${m.name}`} value={name} onChange={(e) => setName(e.target.value)} />
      {name.trim() !== m.name && name.trim() && (
        <button className="rounded-xl border px-3 py-1.5" onClick={() => run(supabase.rpc("rename_member", { p_member: m.id, p_name: name }))}>Rename</button>
      )}
      {(isOwner || isMe) && <button className="rounded-xl border px-3 py-1.5" onClick={async () => {
        const warn = isMe ? "Leave this trip? You can rejoin from the invite link." : `Remove ${m.name} from the trip?${m.is_placeholder ? "" : " The invite link changes too, so send the new one to anyone who hasn't joined yet."}`;
        if (await ask(warn, isMe ? "Leave" : "Remove")) run(supabase.rpc("remove_member", { p_member: m.id }), "Removed.");
      }}>{isMe ? "Leave" : "Remove"}</button>}
    </li>
  );
}

// Your own spending categories for this trip, on top of the built-in ones.
function CustomCategories({ tripId, list, card, btn, run }: { tripId: string; list: { k: string; l: string }[]; card: string; btn: string; run: (p: PromiseLike<{ error: { message: string } | null }>, ok?: string) => void }) {
  const [emoji, setEmoji] = useState("");
  const [label, setLabel] = useState("");
  const save = (next: { k: string; l: string }[], ok: string) => { run(supabase.rpc("set_custom_categories", { p_trip: tripId, p_list: next }), ok); };
  return (
    <div className={`${card} space-y-2`}>
      <h3 className="font-semibold">Your own categories</h3>
      {list.length > 0 && (
        <ul className="space-y-1">
          {list.map((c) => (
            <li key={c.k} className="flex items-center justify-between gap-2">
              <span>{c.l}</span>
              <button type="button" className="rounded-xl border px-3 py-1.5" aria-label={`Remove ${c.l}`} onClick={() => save(list.filter((x) => x.k !== c.k), "Removed.")}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {list.length < 12 && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!label.trim()) return; save([...list, { k: newCategoryKey(), l: `${emoji.trim() || "🏷️"} ${label.trim()}` }], "Added."); setEmoji(""); setLabel(""); }}>
          <input className="w-16 rounded-xl border p-2 text-center" aria-label="Emoji" maxLength={4} placeholder="🎁" value={emoji} onChange={(e) => setEmoji(e.target.value)} />
          <input className="min-w-0 flex-1 rounded-xl border p-2" aria-label="Category name" maxLength={22} placeholder="Gifts" value={label} onChange={(e) => setLabel(e.target.value)} />
          <button className={btn}>Add</button>
        </form>
      )}
      <p className="text-subtle">Expenses already filed under a removed category show as Other.</p>
    </div>
  );
}

const mb = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;
// How much room this trip's receipt photos use (the free storage is 1 GB for everything), and a way to clear photos no expense uses.
function ReceiptSpace({ tripId, locked, card, btn }: { tripId: string; locked: boolean; card: string; btn: string }) {
  const [info, setInfo] = useState<{ total: number; count: number; unused: { path: string; size: number }[] } | null>(null);
  const [msg, setMsg] = useState("");
  async function check() {
    setMsg("");
    const r = await supabase.storage.from("receipts").list(tripId, { limit: 1000 });
    if (r.error) return setMsg(plain(r.error.message));
    // every version's photos count as used, including ones too old to be loaded with the trip
    const all = await allRows<{ id: string; receipt_path: string | null; receipt_paths: string[] | null }>((a, b) => supabase.from("expenses").select("id,receipt_path,receipt_paths", { count: "exact" }).eq("trip_id", tripId).order("id").range(a, b));
    if (all.error) return setMsg(plain(all.error.message));
    const used = new Set((all.data ?? []).flatMap((x) => [...(x.receipt_paths ?? []), ...(x.receipt_path ? [x.receipt_path] : [])]));
    const files = (r.data ?? []).filter((f) => f.id).map((f) => ({ path: `${tripId}/${f.name}`, size: Number(f.metadata?.size ?? 0), at: f.created_at ?? "" }));
    const hourAgo = new Date(Date.now() - 36e5).toISOString(); // a photo just uploaded may not be linked yet
    setInfo({ total: files.reduce((a, f) => a + f.size, 0), count: files.length, unused: files.filter((f) => !used.has(f.path) && f.at < hourAgo) });
  }
  async function clear() {
    const want = info!.unused.map((u) => u.path);
    const r = await supabase.storage.from("receipts").remove(want);
    if (r.error) return setMsg(plain(r.error.message));
    setMsg(r.data.length === want.length ? `Deleted ${want.length} unused photo${want.length === 1 ? "" : "s"}.` : "Some photos couldn't be deleted. The database update for this (0022) may not be applied yet.");
    check();
  }
  return (
    <div className={`${card} space-y-2`}>
      <h3 className="font-semibold">Receipt photos</h3>
      <button className={btn} onClick={check}>Check space used</button>
      {info && <p>{info.count} photo{info.count === 1 ? "" : "s"}, {mb(info.total)} of 100 MB used by this trip. {info.unused.length ? `${info.unused.length} not used by any expense (${mb(info.unused.reduce((a, u) => a + u.size, 0))}).` : "None are unused."} The free allowance is 1 GB for every trip together.</p>}
      {info && info.unused.length > 0 && (locked ? <p className="text-subtle">Unlock the trip to delete photos.</p> : <button className={btn} onClick={clear}>Delete unused photos</button>)}
      {msg && <p role="status" className="text-subtle">{msg}</p>}
    </div>
  );
}

// One exchange rate for the whole trip: what the money changer gave. New expenses in the destination currency use it.
function TripRate({ tripId, home, local, rate, card, btn, run }: { tripId: string; home: string; local: string; rate: number | null; card: string; btn: string; run: (p: PromiseLike<{ error: { message: string } | null }>, ok?: string) => void }) {
  const [paid, setPaid] = useState("");
  const [got, setGot] = useState("");
  const [bad, setBad] = useState("");
  const set = (p_rate: number | null, ok: string) => run(supabase.rpc("set_local_rate", { p_trip: tripId, p_rate }), ok);
  const input = "mt-1 w-full rounded-xl border bg-input-bg p-2";
  return (
    <form className={`${card} space-y-2`} onSubmit={(e) => {
      e.preventDefault();
      const a = parseMoney(paid, home), b = parseMoney(got, local);
      if (!(a > 0 && b > 0)) return setBad("Type both amounts as numbers above zero, like 100 and 2000000.");
      setBad(""); set(Number((a / b).toPrecision(8)), "Saved."); setPaid(""); setGot("");
    }}>
      <h3 className="font-semibold">Your money changer rate (optional)</h3>
      <p className="text-subtle">{rate ? `In use: ${home} 1 = ${local} ${(1 / Number(rate)).toLocaleString("en", { maximumSignificantDigits: 6 })}.` : `New ${local} expenses use the day's rate. Changed cash already? Enter what you got and they'll use that instead.`}</p>
      <div className="flex gap-2">
        <label className="min-w-0 flex-1">I changed ({home})<input className={input} inputMode="decimal" required value={paid} onChange={(e) => setPaid(e.target.value)} /></label>
        <label className="min-w-0 flex-1">and got ({local})<input className={input} inputMode="decimal" required value={got} onChange={(e) => setGot(e.target.value)} /></label>
      </div>
      {bad && <p role="alert" className="text-negative">{bad}</p>}
      <div className="flex flex-wrap gap-2">
        <button className={btn}>Use this rate</button>
        {rate ? <button type="button" className={btn} onClick={() => { setBad(""); set(null, "Back to the day's rate."); }}>Use the day&apos;s rate</button> : null}
      </div>
    </form>
  );
}
