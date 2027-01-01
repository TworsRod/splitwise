"use client";
import CatIcon from "../../CatIcon";
import Money from "../../Money";
import { useConfirm } from "../../Confirm";
import Hint from "../../Hint";
import { changes } from "@/lib/changes";
import { rememberMine } from "@/lib/activity";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { haptic } from "@/lib/haptics";
import { allCategories } from "@/lib/categories";
import { fmt, rateText } from "@/lib/format";
import { activeCount, filterExpenses, noFilters, type Filters } from "@/lib/filter";
import { addToOutbox, isNetworkError, plain, removeFromOutbox } from "@/lib/outbox";
import { dayBlock, dayLabel, groupByDay, myPosition, paidLabel } from "@/lib/expenseView";
import { tripDay } from "@/lib/tripLook";
import type { CommentRow, ExpenseRow, Member } from "@/lib/types";
import { part } from "./tripQueries";

export default function ExpenseList({ expenses, allRows, readOnly, canAdd, members, comments, meId, cur, tripId, settledBefore, startOn, focus, onEdit, onDuplicate, onChange }: {
  expenses: ExpenseRow[]; allRows: ExpenseRow[]; readOnly: boolean; canAdd: boolean; members: Member[]; comments: CommentRow[]; meId: string; cur: string; tripId: string; settledBefore: string | null; startOn: string | null; focus?: string; // the expense to open, by its family id
  onEdit: (e: ExpenseRow) => void; onDuplicate: (e: ExpenseRow) => void; onChange: () => void;
}) {
  const [showSettled, setShowSettled] = useState(!!focus);
  const [showFilters, setShowFilters] = useState(false);
  const [f, setF] = useState<Filters>(noFilters);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((x) => ({ ...x, [k]: v }));
  const [limit, setLimit] = useState(focus ? Infinity : 30);
  const [undo, setUndo] = useState<{ row: ExpenseRow; queued?: string } | null>(null);
  const [problem, setProblem] = useState(""); // a delete or undo that didn't happen
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [ask, askUi] = useConfirm();
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? "?";

  const allTags = useMemo(() => [...new Set(expenses.flatMap((x) => x.tags ?? []))].sort(), [expenses]);
  const shown = useMemo(
    () => filterExpenses(expenses, f, { meId, cur, name }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- name() only reads members
    [expenses, f, members, meId, cur]);

  return (
    <section>
      {expenses.length > 3 && (
        <div className="mb-3 space-y-2">
          {(() => { const n = activeCount({ ...f, q: "" }); return (
            <div className="flex gap-2">
              <input className="min-w-0 flex-1 rounded-xl border bg-input-bg p-3" type="search" placeholder="Search expenses" aria-label="Search expenses" value={f.q} onChange={(e) => set("q", e.target.value)} />
              <button type="button" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)} className={`inline-flex items-center gap-2 rounded-xl border px-4 font-medium ${n > 0 ? "border-primary text-primary" : "bg-surface"}`}>
                <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h16M7 12h10M10 17h4" /></svg>
                Filters{n > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-primary px-1 text-xs text-on-primary">{n}</span>}
              </button>
            </div>); })()}
          {showFilters && (
          <div className="space-y-3 rounded-2xl border bg-surface p-3 text-sm">
            <div className="flex gap-2">
              <select className="w-1/2 rounded-xl border p-2" aria-label="Category" value={f.cat} onChange={(e) => set("cat", e.target.value)}>
                <option value="">All categories</option>
                {allCategories().map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <select className="w-1/2 rounded-xl border p-2" aria-label="Person" value={f.who} onChange={(e) => set("who", e.target.value)}>
                <option value="">Everyone</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
            <div className="space-y-3">
              <div className="flex gap-2">
                <label className="min-w-0 flex-1">From<input type="date" className="mt-1 w-full rounded-xl border bg-input-bg p-2" value={f.from} onChange={(e) => set("from", e.target.value)} /></label>
                <label className="min-w-0 flex-1">To<input type="date" className="mt-1 w-full rounded-xl border bg-input-bg p-2" value={f.to} onChange={(e) => set("to", e.target.value)} /></label>
              </div>
              <div className="flex gap-2">
                <label className="flex-1">Smallest ({cur})<input inputMode="decimal" className="mt-1 w-full rounded-xl border bg-input-bg p-2" value={f.min} onChange={(e) => set("min", e.target.value)} /></label>
                <label className="flex-1">Biggest ({cur})<input inputMode="decimal" className="mt-1 w-full rounded-xl border bg-input-bg p-2" value={f.max} onChange={(e) => set("max", e.target.value)} /></label>
              </div>
              {allTags.length > 0 && (
                <label className="block">Tag
                  <select className="mt-1 w-full rounded-xl border bg-input-bg p-2" value={f.tag} onChange={(e) => set("tag", e.target.value)}>
                    <option value="">Any tag</option>
                    {allTags.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
              )}
              <div className="flex items-center gap-2">
                <button type="button" aria-pressed={f.mine} className={`min-h-[44px] rounded-full border px-4 ${f.mine ? "border-primary bg-primary text-on-primary" : "bg-input-bg"}`} onClick={() => set("mine", !f.mine)}>Paid by me</button>
                <label className="ml-auto flex items-center gap-2">Sort
                  <select className="rounded-xl border p-2" aria-label="Sort" value={f.sort} onChange={(e) => set("sort", e.target.value as Filters["sort"])}>
                    <option value="new">Newest first</option><option value="old">Oldest first</option><option value="big">Biggest first</option>
                  </select>
                </label>
              </div>
              {(activeCount(f) > 0 || f.sort !== "new") && <button type="button" className="underline" onClick={() => setF(noFilters)}>Clear all filters</button>}
            </div>
          </div>
          )}
        </div>
      )}
      {expenses.length > 0 && <Hint id="swipe">Swipe an expense left to edit or delete it. Tap it for details.</Hint>}
      {expenses.length === 0 && <div className="rounded-2xl bg-surface p-6 text-center shadow-sm"><p className="font-semibold">No expenses yet</p>{canAdd && <p className="mt-1 text-sm text-subtle">Tap + below to log the first one.</p>}</div>}
      {expenses.length > 0 && shown.length === 0 && <p className="text-sm text-subtle">No expenses match.</p>}
      {(() => {
        const isNew = (x: ExpenseRow) => !settledBefore || x.id.startsWith("pending:") || x.created_at > settledBefore;
        const recent = shown.filter(isNew);
        const settled = shown.filter((x) => !isNew(x));
        const flat = "mt-3 divide-y divide-line overflow-hidden rounded-2xl border bg-surface";
        const row = (x: ExpenseRow, withDate: boolean) => x.id.startsWith("pending:") ? (
          <li key={x.id} className="p-3 opacity-80">
            <div className="flex justify-between gap-2">
              <span className="flex items-center gap-2 font-medium"><span className="text-subtle"><CatIcon k={x.category} className="size-4" /></span>{x.description}</span>
              <Money cents={x.amount_cents} cur={x.currency} className="shrink-0 font-semibold" />
            </div>
            <p className="text-sm text-subtle">{paidLabel(x, name)} paid · {dayLabel(x.spent_on)} · waiting to sync</p>
            <button className="mt-2 rounded-xl border px-3 py-1.5 text-sm" onClick={async () => {
              if (!(await ask(`Discard "${x.description}"? It hasn't been saved yet.`, "Discard"))) return;
              removeFromOutbox(localStorage, tripId, x.id.slice("pending:".length));
              onChange();
            }}>Discard</button>
          </li>
        ) : (
          <ExpenseCard key={x.id} focused={(x.root_id ?? x.id) === focus} withDate={withDate} readOnly={readOnly} x={x} cur={cur} versions={allRows.filter((r) => (r.root_id ?? r.id) === (x.root_id ?? x.id))} tripId={tripId} meId={meId} members={members}
            comments={comments.filter((c) => c.root_id === (x.root_id ?? x.id) && !c.removed_at)}
            paidBy={paidLabel(x, name)} startOn={startOn} onEdit={() => onEdit(x)} onDuplicate={() => onDuplicate(x)} onChange={onChange} onProblem={setProblem}
            onDeleted={(queued) => { setProblem(""); setUndo({ row: x, queued }); clearTimeout(timer.current); timer.current = setTimeout(() => setUndo(null), 6000); }} />
        );
        // one flat list: a header per day (with that day's total) and hairline dividers between rows
        const groups = (rows: ExpenseRow[]) => f.sort === "big"
          ? <ul className={flat}>{rows.map((x) => row(x, true))}</ul>
          : <ul className={flat}>{groupByDay(rows, f.sort === "new").map((g) => (
              <Fragment key={g.key}>
                <li className="flex items-baseline justify-between bg-muted px-4 py-1.5 text-xs font-semibold text-subtle" aria-hidden><span>{dayLabel(g.key)}</span><Money cents={g.total} cur={cur} /></li>
                {g.items.map((x) => row(x, false))}
              </Fragment>))}</ul>;
        return (
          <>
            {recent.length > 0 && groups(recent.slice(0, limit))}
            {settledBefore && expenses.length > 0 && (
              <div className="mt-5 rounded-2xl border border-dashed p-4 text-center text-sm">
                <p className="font-medium">All bills before {new Date(settledBefore).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })} have been settled up.</p>
                {settled.length > 0 && <button className="mt-1 underline" onClick={() => setShowSettled(!showSettled)}>{showSettled ? "Hide settled bills" : `Tap to show ${settled.length} settled bill${settled.length === 1 ? "" : "s"}`}</button>}
              </div>
            )}
            {showSettled && groups(settled)}
          </>
        );
      })()}
      {shown.filter((x) => !settledBefore || x.id.startsWith("pending:") || x.created_at > settledBefore).length > limit && (
        <button className="mt-3 w-full rounded-xl border p-2" onClick={() => setLimit(limit + 30)}>Show more</button>
      )}
      {problem && (
        <div role="alert" className="fixed inset-x-4 bottom-28 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-foreground px-4 py-3 text-background shadow-lg">
          <span>{problem}</span>
          <button className="font-semibold underline" onClick={() => setProblem("")}>Dismiss</button>
        </div>
      )}
      {!problem && undo && (
        <div role="status" className="fixed inset-x-4 bottom-28 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-foreground px-4 py-3 text-background shadow-lg">
          <span className="min-w-0 [overflow-wrap:anywhere]">Deleted &quot;{undo.row.description}&quot;{undo.queued ? " (will sync when you're back online)" : ""}</span>
          <button className="shrink-0 font-semibold underline" onClick={async () => {
            const u = undo; setUndo(null);
            if (u.queued) removeFromOutbox(localStorage, tripId, u.queued);
            else { const { error } = await supabase.rpc("restore_expense", { p_id: u.row.id }); if (error) setProblem(`Couldn't undo: ${plain(error.message).replace(/\.$/, "")}. You can restore it under Recently deleted.`); }
            onChange();
          }}>Undo</button>
        </div>
      )}
      {askUi}
      <Trash rows={allRows} members={members} cur={cur} onChange={onChange} />
    </section>
  );
}

// Deleted expenses stay recoverable. (Old versions of an edited expense are not listed here: they live under that expense's History.)
function Trash({ rows, members, cur, onChange }: { rows: ExpenseRow[]; members: Member[]; cur: string; onChange: () => void }) {
  const [err, setErr] = useState("");
  const liveRoots = new Set(rows.filter((r) => !r.deleted_at).map((r) => r.root_id ?? r.id));
  const seen = new Set<string>();
  const trashed = rows
    .filter((r) => r.deleted_at && !liveRoots.has(r.root_id ?? r.id))
    .sort((a, b) => b.deleted_at!.localeCompare(a.deleted_at!))
    .filter((r) => { const k = r.root_id ?? r.id; if (seen.has(k)) return false; seen.add(k); return true; });
  if (trashed.length === 0) return null;
  return (
    <details className="mt-4 text-sm">
      <summary className="cursor-pointer text-subtle">Recently deleted ({trashed.length})</summary>
      <p className="mt-1 text-subtle">Deleted expenses are cleared for good after 90 days.</p>
      <ul className="mt-2 space-y-2">
        {trashed.map((x) => (
          <li key={x.id} className="flex items-center justify-between gap-2 rounded-xl border p-2">
            <span className="min-w-0 [overflow-wrap:anywhere]">{x.description} · {fmt(x.amount_trip_cents, cur)} · {paidLabel(x, (id) => members.find((m) => m.id === id)?.name ?? "?")}
              {x.deleted_by && <span className="text-subtle"> · removed by {members.find((m) => m.user_id === x.deleted_by)?.name ?? "someone"}</span>}</span>
            <button className="shrink-0 rounded-xl border px-3 py-1.5" onClick={async () => {
              const { error } = await supabase.rpc("restore_expense", { p_id: x.id });
              if (error) setErr(plain(error.message)); else { setErr(""); onChange(); }
            }}>Restore</button>
          </li>
        ))}
      </ul>
      {err && <p role="alert" className="mt-1 text-negative">{err}</p>}
    </details>
  );
}

function ExpenseCard({ focused, withDate, readOnly, x, cur, versions, tripId, meId, members, comments, paidBy, startOn, onEdit, onDuplicate, onChange, onDeleted, onProblem }: {
  focused: boolean; withDate: boolean; readOnly: boolean; x: ExpenseRow; versions: ExpenseRow[]; cur: string; tripId: string; meId: string; members: Member[]; comments: CommentRow[];
  paidBy: string; startOn: string | null; onEdit: () => void; onDuplicate: () => void; onChange: () => void; onDeleted: (queued?: string) => void; onProblem: (m: string) => void;
}) {
  const pos = myPosition(x, meId);
  const day = dayBlock(x.spent_on);
  const [moreOpen, setMoreOpen] = useState(focused);
  const item = useRef<HTMLLIElement>(null);
  useEffect(() => { if (focused) item.current?.scrollIntoView({ block: "center" }); }, [focused]);
  const [gone, setGone] = useState(false);
  const [dx, setDx] = useState(0);
  const [drag, setDrag] = useState<{ x: number; y: number; base: number } | null>(null);
  const del = async () => {
    setGone(true);
    let res: { error: { message: string } | null };
    try { res = await supabase.rpc("delete_expense", { p_id: x.id }); } catch (e) { res = { error: { message: (e as Error).message } }; }
    let queued: string | undefined;
    if (res.error && isNetworkError(res.error.message)) { // no signal: keep the delete on this phone and send it later
      queued = crypto.randomUUID();
      if (!addToOutbox(localStorage, { ref: queued, tripId, queuedAt: new Date().toISOString(), op: "delete", args: { p_id: x.id, p_description: x.description } })) {
        setGone(false); return onProblem("Couldn't delete: there's no signal and this phone's storage is full.");
      }
    } else if (res.error) { // refused: put it back, rather than hiding an expense that still counts
      setGone(false); onProblem(`Couldn't delete: ${res.error.message}`); return onChange();
    }
    rememberMine(localStorage, tripId, x.id);
    onDeleted(queued); onChange();
  };
  const [open, setOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  // the trip loads only recent old versions, so the full list is asked for when History opens
  const [all, setAll] = useState<ExpenseRow[] | null>(null);
  const [histErr, setHistErr] = useState("");
  const history = all ?? versions;
  const toggleHistory = async () => {
    setShowHistory(!showHistory);
    if (showHistory || all) return;
    const r = await part(tripId).versions(x.root_id ?? x.id);
    if (r.error) setHistErr("Couldn't load the older versions just now."); else { setHistErr(""); setAll(r.data as ExpenseRow[]); }
  };
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState("");
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? "?";
  const btn = "rounded-xl border px-3 py-1.5";

  if (gone) return null;
  const REVEAL = -150;
  return (
    <li ref={item} className="relative overflow-hidden">
      {!readOnly && (
        <div className="absolute inset-y-0 right-0 flex w-[150px]" aria-hidden={dx === 0}>
          <button tabIndex={dx === 0 ? -1 : 0} className="flex-1 bg-primary font-semibold text-on-primary" onClick={() => { setDx(0); onEdit(); }}>Edit</button>
          <button tabIndex={dx === 0 ? -1 : 0} className="flex-1 bg-negative font-semibold text-on-negative" onClick={del}>Delete</button>
        </div>
      )}
      <div className="relative bg-surface px-4 py-3" style={{ transform: `translateX(${dx}px)`, transition: drag ? "none" : "transform .25s cubic-bezier(.34,1.3,.64,1)" }}
        onTouchStart={(t) => !readOnly && setDrag({ x: t.touches[0].clientX, y: t.touches[0].clientY, base: dx })}
        onTouchMove={(t) => {
          if (!drag) return;
          const mx = t.touches[0].clientX - drag.x, my = t.touches[0].clientY - drag.y;
          if (Math.abs(my) > Math.abs(mx) && Math.abs(mx) < 10) return; // a vertical scroll, not a swipe
          setDx(Math.max(REVEAL - 30, Math.min(0, drag.base + mx)));
        }}
        onTouchEnd={() => { setDrag(null); const open = dx < REVEAL / 2; if (open && drag && drag.base === 0) haptic(); setDx(open ? REVEAL : 0); }}>
      <div role="button" tabIndex={0} aria-expanded={moreOpen} className={`flex cursor-pointer items-center gap-3 ${pos.kind === "none" ? "text-subtle" : ""}`}
        onClick={() => { if (Math.abs(dx) < 4) setMoreOpen(!moreOpen); else setDx(0); }}
        onKeyDown={(k) => { if (k.key === "Enter" || k.key === " ") { k.preventDefault(); setMoreOpen(!moreOpen); } }}>
        {withDate && <div className="w-9 shrink-0 text-center leading-none" aria-hidden><span className="block text-[11px] font-medium uppercase text-subtle">{day.month}</span><span className="block text-xl font-bold">{day.day}</span></div>}
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-subtle" aria-hidden><CatIcon k={x.category} /></span>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 font-semibold [overflow-wrap:anywhere]">{x.description}</p>
          <p className="text-sm text-subtle [overflow-wrap:anywhere]">{paidBy} paid {fmt(x.amount_cents, x.currency)}{x.currency !== cur && ` (${fmt(x.amount_trip_cents, cur)})`}{x.recurring_id && " · repeats"}</p>
          {((x.tags?.length ?? 0) > 0 || tripDay(x.spent_on, startOn) !== null) && (
            <p className="mt-0.5 truncate text-xs text-subtle">{[tripDay(x.spent_on, startOn) !== null ? `Day ${tripDay(x.spent_on, startOn)}` : "", ...(x.tags ?? [])].filter(Boolean).join(" · ")}</p>
          )}
        </div>
        <div className="shrink-0 text-right leading-tight">
          {pos.kind === "none"
            ? <span className="text-xs">not involved</span>
            : <><span className={`block text-xs ${pos.kind === "lent" ? "text-positive" : "text-negative"}`}>{pos.kind === "lent" ? "you lent" : "you borrowed"}</span><Money cents={pos.cents} cur={cur} className="text-lg font-semibold" /></>}
        </div>
      </div>
      {moreOpen && <>
      <div className="mt-2 rounded-xl bg-muted px-3 py-2 text-sm">
        {(x.expense_payers?.length ?? 0) > 1 && <>
          <p className="font-semibold">Paid by</p>
          <ul className="mb-2">{x.expense_payers!.map((p) => <li key={p.member_id} className="flex justify-between gap-2"><span className="min-w-0 [overflow-wrap:anywhere]">{name(p.member_id)}</span><span className="shrink-0 tabular-nums">{fmt(p.cents, cur)}</span></li>)}</ul>
        </>}
        <p className="font-semibold">Split between {x.expense_shares.length}</p>
        <ul>{x.expense_shares.map((s) => <li key={s.member_id} className="flex justify-between gap-2"><span className="min-w-0 [overflow-wrap:anywhere]">{name(s.member_id)}{s.member_id === meId && " (you)"}</span><span className="shrink-0 tabular-nums">{fmt(s.cents, cur)}</span></li>)}</ul>
      </div>
      {x.note && <p className="mt-2 text-sm [overflow-wrap:anywhere]">{x.note}</p>}
      {x.currency !== cur && <p className="mt-1 text-sm text-subtle">Rate used: {rateText(x.currency, cur, Number(x.rate))}, looked up for {dayLabel(x.spent_on)} unless it was typed in. Edit the expense to change it.</p>}
      <div className="mt-2 flex flex-wrap gap-2 text-sm">
        {(x.receipt_paths?.length ? x.receipt_paths : x.receipt_path ? [x.receipt_path] : []).map((path, i, all) => (
          <button key={path} className={btn} onClick={async () => {
            const r = await supabase.storage.from("receipts").createSignedUrl(path, 120);
            if (r.data) window.open(r.data.signedUrl, "_blank"); else onProblem(`Couldn't open the receipt: ${plain(r.error.message)}`);
          }}>{all.length > 1 ? `Receipt ${i + 1}` : "Receipt"}</button>
        ))}
        <button className={btn} disabled={readOnly} onClick={onEdit}>Edit</button>
        <button className={btn} disabled={readOnly} onClick={onDuplicate}>Duplicate</button>
        <button className={btn} disabled={readOnly} onClick={del}>Delete</button>
        <button className={btn} onClick={() => setOpen(!open)}>Comments{comments.length ? ` (${comments.length})` : ""}</button>
        {(x.root_id || versions.length > 1) && <button className={btn} onClick={toggleHistory}>History{history.length > 1 ? ` (${history.length})` : ""}</button>}
      </div>
      </>}
      {showHistory && (
        <ul className="mt-2 space-y-2 border-t pt-2 text-sm">
          {histErr && <li role="alert" className="text-negative">{histErr}</li>}
          {(() => {
            const asc = [...history].sort((a, b) => a.created_at.localeCompare(b.created_at));
            return asc.map((v, i) => ({ v, what: i > 0 ? changes(asc[i - 1], v, name) : [v.root_id ? "An earlier change" : "Added"] })).reverse().map(({ v, what }) => (
              <li key={v.id}>
                <span className="text-subtle">{new Date(v.created_at).toLocaleString()}{v.id === x.id ? " (current)" : ""}</span>
                <ul className="mt-0.5">
                  {what.length === 0 ? <li className="text-subtle">Saved with no changes</li> : what.map((w) => <li key={w} className="font-medium">{w}</li>)}
                </ul>
              </li>
            ));
          })()}
        </ul>
      )}
      {open && (
        <div className="mt-2 space-y-2 border-t pt-2 text-sm">
          {comments.map((c) => (
            <p key={c.id} className="[overflow-wrap:anywhere]">
              <b>{name(c.member_id)}</b> {c.body}
              {c.member_id === meId && (
                <button className="ml-2 underline text-subtle" onClick={async () => { const { error } = await supabase.rpc("remove_comment", { p_id: c.id }); if (error) return setErr(plain(error.message)); setErr(""); onChange(); }}>remove</button>
              )}
            </p>
          ))}
          <form className="flex gap-2" onSubmit={async (e) => {
            e.preventDefault();
            if (!text.trim() || sending) return;
            setSending(true); // a slow connection mustn't post it twice
            const { error } = await supabase.rpc("add_comment", { p_trip: tripId, p_root: x.root_id ?? x.id, p_body: text });
            setSending(false);
            if (error) return setErr(plain(error.message));
            setText(""); setErr(""); onChange();
          }}>
            <input className="flex-1 rounded-xl border p-2" maxLength={500} placeholder="Add a comment" aria-label="Add a comment" value={text} onChange={(e) => setText(e.target.value)} />
            <button disabled={sending} className="rounded-xl bg-primary px-3 text-on-primary disabled:opacity-50">Send</button>
          </form>
          {err && <p className="text-negative">{err}</p>}
        </div>
      )}
      </div>
    </li>
  );
}
