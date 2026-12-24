"use client";
import { useEffect } from "react";
import { supabase } from "@/lib/supabase";
import type { CommentRow, ExpenseRow, SettlementRow } from "@/lib/types";
import { part } from "./tripQueries";

// Live updates: anyone changing anything refreshes everyone's screen.
// Only the part that changed is fetched again (and the offline copy kept in step); anything bigger reloads the whole trip.
export function useLiveTrip(id: string, reload: () => void, set: {
  setAllExpenses: (v: ExpenseRow[]) => void; setSettlements: (v: SettlementRow[]) => void; setComments: (v: CommentRow[]) => void;
}) {
  const { setAllExpenses, setSettlements, setComments } = set;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const changed = new Set<string>();
    const patch = (key: string, value: unknown) => {
      try { const snap = JSON.parse(localStorage.getItem(`snap:${id}`) ?? "null"); if (snap) { snap[key] = value; localStorage.setItem(`snap:${id}`, JSON.stringify(snap)); } } catch { /* offline copy just won't update */ }
    };
    const run = async () => {
      const parts = [...changed]; changed.clear();
      const q = part(id);
      try {
        await Promise.all(parts.map(async (name) => {
          if (name === "expenses") { const r = await q.expenses(); if (r.error) throw r.error; setAllExpenses(r.data as ExpenseRow[]); patch("expenses", r.data); }
          else if (name === "settlements") { const r = await q.settlements(); if (r.error) throw r.error; setSettlements(r.data ?? []); patch("settlements", r.data); }
          else if (name === "expense_comments") { const r = await q.comments(); if (r.error) throw r.error; setComments(r.data ?? []); patch("comments", r.data); }
          else { throw new Error("whole trip"); } // people joined or left, or the trip itself changed (name, lock, archive): reload everything
        }));
      } catch { reload(); }
    };
    let queue = Promise.resolve(); // one fetch at a time, so a slow old reply can't overwrite a newer one
    const refresh = (name: string) => { changed.add(name); clearTimeout(timer); timer = setTimeout(() => { queue = queue.then(run); }, 250); };
    // a fresh name each time: reusing one that is still closing would get no updates
    const ch = supabase.channel(`trip-${id}-${Math.random().toString(36).slice(2)}`);
    for (const [table, filter] of [["expenses", `trip_id=eq.${id}`], ["settlements", `trip_id=eq.${id}`], ["members", `trip_id=eq.${id}`],
      ["expense_comments", `trip_id=eq.${id}`], ["trips", `id=eq.${id}`]] as const) {
      ch.on("postgres_changes", { event: "*", schema: "public", table, filter }, () => refresh(table));
    }
    let joined = false; // after a dropped connection, fetch everything: changes made meanwhile were never sent
    ch.subscribe((status) => { if (status !== "SUBSCRIBED") return; if (joined) reload(); joined = true; });
    return () => { clearTimeout(timer); supabase.removeChannel(ch); };
  }, [id, reload, setAllExpenses, setSettlements, setComments]);
}
