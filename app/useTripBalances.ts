"use client";
import { useEffect, useState } from "react";
import { supabase, ensureSignedIn } from "@/lib/supabase";

// What you're owed (positive) or owe (negative) in each trip, keyed by trip id, in that trip's home currency.
// The database adds it up (my_trip_balances), so the phone downloads one number per trip instead of every expense.
export function useTripBalances() {
  const [bal, setBal] = useState<Record<string, number>>({});
  useEffect(() => {
    (async () => {
      await ensureSignedIn();
      const r = await supabase.rpc("my_trip_balances");
      if (r.error) return;
      setBal(Object.fromEntries((r.data as { trip_id: string; cents: number | string }[]).map((x) => [x.trip_id, Number(x.cents)])));
    })().catch(() => {});
  }, []);
  return bal;
}
