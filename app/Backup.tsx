"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { backupJson, expensesCsv, type Everything } from "@/lib/backup";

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
      const [t, m, e, s, c, r] = await Promise.all([
        supabase.from("trips").select("*"),
        supabase.from("members").select("id,trip_id,name,is_placeholder,created_at,removed_at"),
        supabase.from("expenses").select("*,expense_shares(member_id,cents)"),
        supabase.from("settlements").select("*"),
        supabase.from("expense_comments").select("*"),
        supabase.from("recurring_expenses").select("*"),
      ]);
      const failed = [t, m, e, s, c, r].find((x) => x.error);
      if (failed?.error) throw new Error(failed.error.message);
      const all: Everything = { trips: t.data ?? [], members: m.data ?? [], expenses: e.data ?? [], settlements: s.data ?? [], comments: c.data ?? [], recurring: r.data ?? [] };
      const day = new Date().toLocaleDateString("en-CA");
      save(`trip-expenses-backup-${day}.json`, backupJson(all), "application/json");
      save(`trip-expenses-${day}.csv`, expensesCsv(all), "text/csv;charset=utf-8");
      setMsg(`Saved ${all.trips.length} trip${all.trips.length === 1 ? "" : "s"} and ${all.expenses.filter((x) => !x.deleted_at).length} expenses. Open the files and use Share to put them in Google Drive.`);
    } catch (x) { setMsg(`Couldn't make the backup: ${(x as Error).message}`); }
    setBusy(false);
  }
  return (
    <div className="space-y-1 text-sm">
      <button disabled={busy} onClick={run} className="min-h-[44px] rounded-xl border px-3 disabled:opacity-50">{busy ? "Preparing…" : "Download everything (backup)"}</button>
      {msg && <p role="status" className="text-subtle">{msg}</p>}
    </div>
  );
}
