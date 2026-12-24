import { supabase } from "@/lib/supabase";
import { allRows } from "@/lib/rows";

// What the trip page asks the database for, one query per part so live updates can refetch only what changed.
const EXPENSE_COLS = "*, expense_shares(member_id,cents), expense_payers(member_id,cents)";
export const part = (id: string) => ({
  members: () => supabase.from("members").select("id,name,user_id,is_placeholder,removed_at,paynow").eq("trip_id", id).order("created_at"),
  // these three can pass 1,000 rows on a long trip, so they are read in pages (each sort ends on id, so pages don't overlap)
  expenses: () => {
    // current entries, plus old versions and deletions from the last 90 days (deleted ones are cleared after that anyway); History fetches the rest
    const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
    return allRows((a, b) => supabase.from("expenses").select(EXPENSE_COLS, { count: "exact" }).eq("trip_id", id).or(`deleted_at.is.null,deleted_at.gt.${since}`).order("spent_on", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b));
  },
  versions: (root: string) => supabase.from("expenses").select(EXPENSE_COLS).eq("trip_id", id).or(`id.eq.${root},root_id.eq.${root}`).order("created_at"),
  settlements: () => allRows((a, b) => supabase.from("settlements").select("id,from_member,to_member,cents,created_at,undone_at,client_ref", { count: "exact" }).eq("trip_id", id).order("created_at", { ascending: false }).order("id").range(a, b)),
  comments: () => allRows((a, b) => supabase.from("expense_comments").select("id,root_id,member_id,body,created_at,removed_at", { count: "exact" }).eq("trip_id", id).order("created_at").order("id").range(a, b)),
  recurring: () => supabase.from("recurring_expenses").select("id,description,frequency,next_on,ends_on,stopped_at,amount_cents,currency").eq("trip_id", id),
  // every column, so it works whether or not the database has the newest ones yet
  trip: () => supabase.from("trips").select("*").eq("id", id).single(),
  balances: () => supabase.rpc("trip_balances", { p_trip: id }),
});
