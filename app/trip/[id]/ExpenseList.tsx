"use client";
import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { CATEGORIES, categoryLabel } from "@/lib/categories";
import { fmt } from "@/lib/format";
import { removeFromOutbox } from "@/lib/outbox";
import type { CommentRow, ExpenseRow, Member } from "@/lib/types";

export default function ExpenseList({ expenses, allRows, offline, members, comments, meId, cur, tripId, onEdit, onChange }: {
  expenses: ExpenseRow[]; allRows: ExpenseRow[]; offline: boolean; members: Member[]; comments: CommentRow[]; meId: string; cur: string; tripId: string;
  onEdit: (e: ExpenseRow) => void; onChange: () => void;
}) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [who, setWho] = useState("");
  const [limit, setLimit] = useState(30);
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? "?";

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return expenses.filter((e) =>
      (!cat || e.category === cat) &&
      (!who || e.paid_by === who || e.expense_shares.some((x) => x.member_id === who)) &&
      (!s || `${e.description} ${e.note ?? ""} ${name(e.paid_by)} ${e.currency}`.toLowerCase().includes(s)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- name() only reads members
  }, [expenses, q, cat, who, members]);

  return (
    <section>
            {expenses.length > 3 && (
        <div className="mb-3 space-y-2">
          <input className="w-full rounded-xl border bg-input-bg p-3" type="search" placeholder="Search expenses" aria-label="Search expenses" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="flex gap-2">
            <select className="w-1/2 rounded-xl border p-2" aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">All categories</option>
              {CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <select className="w-1/2 rounded-xl border p-2" aria-label="Person" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Everyone</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
        </div>
      )}
      {expenses.length === 0 && <div className="rounded-2xl bg-surface p-6 text-center shadow-sm"><p className="font-semibold">No expenses yet</p><p className="mt-1 text-sm opacity-70">Tap Add expense to log the first one.</p></div>}
      {expenses.length > 0 && shown.length === 0 && <p className="text-sm opacity-60">No expenses match.</p>}
      <ul className="space-y-2">
        {shown.slice(0, limit).map((x) => x.id.startsWith("pending:") ? (
          <li key={x.id} className="rounded-xl border border-dashed p-3">
            <div className="flex justify-between gap-2">
              <span className="font-medium">{categoryLabel(x.category).split(" ")[0]} {x.description}</span>
              <span className="shrink-0">{fmt(x.amount_cents, x.currency)}</span>
            </div>
            <p className="text-sm opacity-60">{name(x.paid_by)} paid · {x.spent_on} · waiting to sync</p>
            <button className="mt-2 rounded-xl border px-3 py-1.5 text-sm" onClick={() => {
              if (!confirm(`Discard "${x.description}"? It hasn't been saved yet.`)) return;
              removeFromOutbox(localStorage, tripId, x.id.slice("pending:".length));
              onChange();
            }}>Discard</button>
          </li>
        ) : (
          <ExpenseCard key={x.id} offline={offline} x={x} cur={cur} versions={allRows.filter((r) => (r.root_id ?? r.id) === (x.root_id ?? x.id))} tripId={tripId} meId={meId} members={members}
            comments={comments.filter((c) => c.root_id === (x.root_id ?? x.id) && !c.removed_at)}
            paidBy={name(x.paid_by)} onEdit={() => onEdit(x)} onChange={onChange} />
        ))}
      </ul>
      {shown.length > limit && (
        <button className="mt-3 w-full rounded-xl border p-2" onClick={() => setLimit(limit + 30)}>Show more ({shown.length - limit} left)</button>
      )}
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
      <summary className="cursor-pointer opacity-70">Recently deleted ({trashed.length})</summary>
      <ul className="mt-2 space-y-2">
        {trashed.map((x) => (
          <li key={x.id} className="flex items-center justify-between gap-2 rounded-xl border p-2">
            <span>{x.description} · {fmt(x.amount_trip_cents, cur)} · {members.find((m) => m.id === x.paid_by)?.name}</span>
            <button className="rounded-xl border px-3 py-1.5" onClick={async () => {
              const { error } = await supabase.rpc("restore_expense", { p_id: x.id });
              if (error) setErr(error.message); else { setErr(""); onChange(); }
            }}>Restore</button>
          </li>
        ))}
      </ul>
      {err && <p role="alert" className="mt-1 text-negative">{err}</p>}
    </details>
  );
}

function ExpenseCard({ offline, x, cur, versions, tripId, meId, members, comments, paidBy, onEdit, onChange }: {
  offline: boolean; x: ExpenseRow; versions: ExpenseRow[]; cur: string; tripId: string; meId: string; members: Member[]; comments: CommentRow[];
  paidBy: string; onEdit: () => void; onChange: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? "?";
  const btn = "rounded-xl border px-3 py-1.5";

  return (
    <li className="rounded-2xl bg-surface p-4 shadow-sm">
      <div className="flex justify-between gap-2">
        <span className="font-medium">{categoryLabel(x.category).split(" ")[0]} {x.description}</span>
        <span className="shrink-0 font-semibold tabular-nums">{fmt(x.amount_cents, x.currency)}</span>
      </div>
      <p className="text-sm opacity-60">
        {paidBy} paid · {x.spent_on}
        {x.currency !== cur && ` · ${fmt(x.amount_trip_cents, cur)}`}
        {x.recurring_id && " · repeats"}
      </p>
      {x.note && <p className="mt-1 text-sm">{x.note}</p>}
      <div className="mt-2 flex flex-wrap gap-2 text-sm">
        {x.receipt_path && (
          <button className={btn} onClick={async () => {
            const r = await supabase.storage.from("receipts").createSignedUrl(x.receipt_path!, 120);
            if (r.data) window.open(r.data.signedUrl, "_blank");
          }}>Receipt</button>
        )}
        <button className={btn} disabled={offline} onClick={onEdit}>Edit</button>
        <button className={btn} disabled={offline} onClick={async () => {
          if (!confirm(`Delete "${x.description}"?`)) return;
          await supabase.rpc("delete_expense", { p_id: x.id });
          onChange();
        }}>Delete</button>
        <button className={btn} onClick={() => setOpen(!open)}>Comments{comments.length ? ` (${comments.length})` : ""}</button>
        {versions.length > 1 && <button className={btn} onClick={() => setShowHistory(!showHistory)}>History ({versions.length})</button>}
      </div>
      {showHistory && (
        <ul className="mt-2 space-y-1 border-t pt-2 text-sm opacity-80">
          {[...versions].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((v) => (
            <li key={v.id}>
              {new Date(v.created_at).toLocaleString()} · {v.description} · {fmt(v.amount_cents, v.currency)} · {name(v.paid_by)} paid
              {v.id === x.id ? " (current)" : ""}
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div className="mt-2 space-y-2 border-t pt-2 text-sm">
          {comments.map((c) => (
            <p key={c.id}>
              <b>{name(c.member_id)}</b> {c.body}
              {c.member_id === meId && (
                <button className="ml-2 underline opacity-60" onClick={async () => { await supabase.rpc("remove_comment", { p_id: c.id }); onChange(); }}>remove</button>
              )}
            </p>
          ))}
          <form className="flex gap-2" onSubmit={async (e) => {
            e.preventDefault();
            if (!text.trim()) return;
            const { error } = await supabase.rpc("add_comment", { p_trip: tripId, p_root: x.root_id ?? x.id, p_body: text });
            if (error) return setErr(error.message);
            setText(""); setErr(""); onChange();
          }}>
            <input className="flex-1 rounded-xl border p-2" maxLength={500} placeholder="Add a comment" aria-label="Add a comment" value={text} onChange={(e) => setText(e.target.value)} />
            <button className="rounded-xl bg-primary px-3 text-on-primary">Send</button>
          </form>
          {err && <p className="text-negative">{err}</p>}
        </div>
      )}
    </li>
  );
}
