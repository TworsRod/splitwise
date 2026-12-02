"use client";
import { useEffect, useState } from "react";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import { overview } from "@/lib/overview";

// What you're owed (positive) or owe (negative) in each trip, keyed by trip id, in that trip's home currency.
export function useTripBalances() {
  const [bal, setBal] = useState<Record<string, number>>({});
  useEffect(() => {
    (async () => {
      const user = await ensureSignedIn();
      const [t, m, e, s] = await Promise.all([
        supabase.from("trips").select("id,name,currency"),
        supabase.from("members").select("id,trip_id,user_id,name,is_placeholder"),
        supabase.from("expenses").select("trip_id,paid_by,expense_shares(member_id,cents)").is("deleted_at", null),
        supabase.from("settlements").select("trip_id,from_member,to_member,cents").is("undone_at", null),
      ]);
      const expenses = (e.data ?? []).map((x) => ({ trip_id: x.trip_id, paid_by: x.paid_by, shares: x.expense_shares }));
      const ov = overview(user.id, t.data ?? [], m.data ?? [], expenses, s.data ?? []);
      const out: Record<string, number> = {};
      for (const cur of Object.values(ov)) for (const x of cur.trips) out[x.id] = x.cents;
      setBal(out);
    })().catch(() => {});
  }, []);
  return bal;
}
