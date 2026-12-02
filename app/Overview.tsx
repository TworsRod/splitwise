"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase, ensureSignedIn } from "@/lib/supabase";
import { overview, type Overview as Ov } from "@/lib/overview";
import { fmt } from "@/lib/format";

// Everything you owe or are owed, added up across all your trips, per currency.
export default function Overview() {
  const [ov, setOv] = useState<Ov | null>(null);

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
      setOv(overview(user.id, t.data ?? [], m.data ?? [], expenses, s.data ?? []));
    })().catch(() => {});
  }, []);

  const currencies = ov ? Object.keys(ov).filter((c) => ov[c].friends.length > 0) : [];
  if (currencies.length === 0) return null;

  return (
    <section className="space-y-3">
      <h2 className="font-semibold">Overall balance</h2>
      {currencies.map((c) => (
        <div key={c} className="rounded-xl border p-3 text-sm space-y-2">
          <div className="flex justify-between font-medium">
            <span className="text-positive">You&apos;re owed {fmt(ov![c].owedToMe, c)}</span>
            <span className="text-negative">You owe {fmt(ov![c].iOwe, c)}</span>
          </div>
          <ul className="space-y-1">
            {ov![c].friends.map((f) => (
              <li key={f.key} className="flex justify-between">
                <span>{f.name}</span>
                <span className={f.cents > 0 ? "text-positive" : "text-negative"}>
                  {f.cents > 0 ? `owes you ${fmt(f.cents, c)}` : `you owe ${fmt(-f.cents, c)}`}
                </span>
              </li>
            ))}
          </ul>
          {ov![c].trips.length > 1 && (
            <p className="opacity-60">
              By trip:{" "}
              {ov![c].trips.map((t, i) => (
                <span key={t.id}>{i > 0 && " · "}<Link className="underline" href={`/trip/${t.id}`}>{t.name}</Link> {fmt(t.cents, c)}</span>
              ))}
            </p>
          )}
        </div>
      ))}
      <p className="text-xs opacity-60">Balances are per currency, in each trip&apos;s home currency. Friends are matched by account (or by name if they haven&apos;t joined).</p>
    </section>
  );
}
