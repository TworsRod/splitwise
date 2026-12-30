import { supabase } from "@/lib/supabase";
import { remapArgs, type Plan } from "@/lib/restore";

/** Creates a new trip from a plan (a restored backup, or the sample), with everyone but you as "not joined yet" names. */
export async function makeTrip(plan: Plan, meId: string, tripName: string, setMsg: (m: string) => void, verb: string) {
  const me = plan.people.find((p) => p.id === meId)!;
  const { data: code, error } = await supabase.rpc("create_trip", { trip_name: tripName, trip_currency: plan.currency, my_name: me.name });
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
    setMsg(`${verb} expense ${i + 1} of ${plan.expenses.length}…`);
    await attempt(supabase.rpc("save_expense_v4", { ...remapArgs(a, ids), p_trip: newTrip, p_id: null, p_ref: crypto.randomUUID() }));
  }
  for (const s of plan.settlements) await attempt(supabase.rpc("record_settlement", { p_trip: newTrip, p_from: ids[s.from], p_to: ids[s.to], p_cents: s.cents, p_ref: crypto.randomUUID() }));
  return { newTrip, failed, firstErr };
}
