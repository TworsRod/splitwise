"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { allRows } from "@/lib/rows";
import { plain } from "@/lib/outbox";
import { backupJson, expensesCsv, type Everything } from "@/lib/backup";
import { planRestore, remapArgs, tripsIn, type Backup as File_, type Plan } from "@/lib/restore";
import { useRouter } from "next/navigation";

function save(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([name.endsWith(".csv") ? "﻿" + text : text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

// Everything this account can see, as files on the phone. From there the share sheet can put it in Google Drive or Files.
export default function Backup() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  async function run() {
    setBusy(true); setMsg("");
    try {
      // the database sends at most 1,000 rows at a time, so every table is read in pages
      const every = (table: string, cols = "*") => allRows((a, b) => supabase.from(table).select(cols, { count: "exact" }).order("created_at").order("id").range(a, b).overrideTypes<Record<string, unknown>[], { merge: false }>());
      const [t, m, e, s, c, r] = await Promise.all([
        every("trips"),
        every("members", "id,trip_id,name,is_placeholder,created_at,removed_at"),
        every("expenses", "*,expense_shares(member_id,cents),expense_payers(member_id,cents)"),
        every("settlements"),
        every("expense_comments"),
        every("recurring_expenses"),
      ]);
      const failed = [t, m, e, s, c, r].find((x) => x.error);
      if (failed?.error) throw new Error(failed.error.message);
      const all: Everything = { trips: t.data ?? [], members: m.data ?? [], expenses: e.data ?? [], settlements: s.data ?? [], comments: c.data ?? [], recurring: r.data ?? [] };
      const day = new Date().toLocaleDateString("en-CA");
      save(`trip-expenses-backup-${day}.json`, backupJson(all), "application/json");
      save(`trip-expenses-${day}.csv`, expensesCsv(all), "text/csv;charset=utf-8");
      setMsg(`Saved ${all.trips.length} trip${all.trips.length === 1 ? "" : "s"} and ${all.expenses.filter((x) => !x.deleted_at).length} expenses. Open the files and use Share to put them in Google Drive.`);
    } catch (x) { setMsg(`Couldn't make the backup: ${plain((x as Error).message)}`); }
    setBusy(false);
  }
  return (
    <div className="space-y-1 text-sm">
      <button disabled={busy} onClick={run} className="min-h-[44px] rounded-xl border px-3 disabled:opacity-50">{busy ? "Preparing…" : "Download everything (backup)"}</button>
      {msg && <p role="status" className="text-subtle">{msg}</p>}
      <Restore />
    </div>
  );
}

// Brings a trip back from a backup file as a NEW trip. Everyone opens the new invite link and picks their name.
function Restore() {
  const router = useRouter();
  const [file, setFile] = useState<File_ | null>(null);
  const [tripId, setTripId] = useState("");
  const [meId, setMeId] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const trips = file ? tripsIn(file) : [];
  const plan: Plan | null = file && tripId ? planRestore(file, tripId) : null;

  async function go() {
    if (!plan || !meId) return;
    setBusy(true); setMsg("Restoring…");
    try {
      const me = plan.people.find((p) => p.id === meId)!;
      const { data: code, error } = await supabase.rpc("create_trip", { trip_name: `${plan.name} (restored)`, trip_currency: plan.currency, my_name: me.name });
      if (error) throw error;
      // joining your own trip again gives back its id, without putting the invite code in a web address
      const t = await supabase.rpc("join_trip_as", { code, my_name: me.name });
      if (t.error) throw t.error;
      const newTrip = t.data as string;
      let failed = 0, firstErr = "";
      const attempt = async (p: PromiseLike<{ error: { message: string } | null }>) => {
        const r = await p;
        if (r.error) { failed++; firstErr ||= r.error.message; }
      };
      if (plan.local) await attempt(supabase.rpc("set_local_currency", { p_trip: newTrip, p_currency: plan.local }));
      if (plan.budget) await attempt(supabase.rpc("set_budget", { p_trip: newTrip, p_cents: plan.budget }));
      if (plan.start || plan.end || plan.emoji || plan.hue !== null) await attempt(supabase.rpc("set_trip_look", { p_trip: newTrip, p_start: plan.start, p_end: plan.end, p_emoji: plan.emoji, p_hue: plan.hue }));
      if (plan.categories.length) await attempt(supabase.rpc("set_custom_categories", { p_trip: newTrip, p_list: plan.categories })); // before the expenses that use them
      const ids: Record<string, string> = {};
      const mine = await supabase.from("members").select("id").eq("trip_id", newTrip).limit(1).single();
      ids[me.id] = mine.data!.id as string;
      for (const p of plan.people.filter((x) => x.id !== me.id)) {
        const r = await supabase.rpc("add_placeholder", { p_trip: newTrip, p_name: p.name });
        if (r.error) throw r.error;
        ids[p.id] = r.data as string;
      }
      for (const [i, a] of plan.expenses.entries()) {
        setMsg(`Restoring expense ${i + 1} of ${plan.expenses.length}…`);
        await attempt(supabase.rpc("save_expense_v4", { ...remapArgs(a, ids), p_trip: newTrip, p_id: null, p_ref: crypto.randomUUID() }));
      }
      for (const s of plan.settlements) await attempt(supabase.rpc("record_settlement", { p_trip: newTrip, p_from: ids[s.from], p_to: ids[s.to], p_cents: s.cents, p_ref: crypto.randomUUID() }));
      if (failed) { setMsg(`Restored with ${failed} problem${failed === 1 ? "" : "s"}: ${plain(firstErr).replace(/\.$/, "")}. The new trip is under Trips. Its balances won't be right until the missing items are added by hand.`); setBusy(false); return; }
      router.push(`/trip/${newTrip}`);
    } catch (x) { setMsg(`Couldn't restore: ${plain((x as Error).message)}`); setBusy(false); }
  }

  return (
    <details className="pt-2">
      <summary className="cursor-pointer text-subtle">Restore a trip from a backup file</summary>
      <div className="mt-2 space-y-2">
        <input className="block min-h-[44px] w-full file:mr-3 file:min-h-[44px] file:rounded-xl file:border file:bg-input-bg file:px-3" type="file" accept="application/json,.json" aria-label="Backup file" onChange={async (e) => {
          const f = e.target.files?.[0]; setMsg(""); setTripId(""); setMeId(""); setFile(null);
          if (!f) return;
          try { const j = JSON.parse(await f.text()); if (!Array.isArray(j.trips)) throw new Error("not a backup"); setFile(j); if (j.trips.length === 1) setTripId(j.trips[0].id); }
          catch { setMsg("That doesn't look like a backup file from this app."); }
        }} />
        {file && (
          <label className="block">Trip
            <select className="mt-1 w-full rounded-xl border bg-input-bg p-2" value={tripId} onChange={(e) => { setTripId(e.target.value); setMeId(""); }}>
              <option value="">Choose a trip</option>
              {trips.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.count} expenses)</option>)}
            </select>
          </label>
        )}
        {plan && (
          <label className="block">Which of these is you?
            <select className="mt-1 w-full rounded-xl border bg-input-bg p-2" value={meId} onChange={(e) => setMeId(e.target.value)}>
              <option value="">Choose your name</option>
              {plan.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        {plan && meId && <button disabled={busy} onClick={go} className="min-h-[44px] rounded-xl bg-primary px-3 font-semibold text-on-primary disabled:opacity-50">Restore as a new trip</button>}
        {plan && <p className="text-subtle">This makes a new trip with {plan.expenses.length} expenses and {plan.settlements.length} payments. Friends join it with the new invite link and pick their name. Payment dates, comments, edit history, receipt photos, repeating expenses and PayNow numbers aren&apos;t restored.</p>}
        {msg && <p role="status" className="text-subtle">{msg}</p>}
      </div>
    </details>
  );
}
