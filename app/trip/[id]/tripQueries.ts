import { supabase } from "@/lib/supabase";
import { allRows } from "@/lib/rows";

// What the trip page asks the database for, one query per part so live updates can refetch only what changed.
export const TRIP_COLS = "name,currency,invite_code,archived_at,budget_cents,local_currency,locked_at,start_on,end_on,emoji,hue";
export const part = (id: string) => ({
  members: () => supabase.from("members").select("id,name,user_id,is_placeholder,removed_at,paynow").eq("trip_id", id).order("created_at"),
  // these three can pass 1,000 rows on a long trip, so they are read in pages (each sort ends on id, so pages don't overlap)
  expenses: () => allRows((a, b) => supabase.from("expenses").select("*, expense_shares(member_id,cents), expense_payers(member_id,cents)", { count: "exact" }).eq("trip_id", id).order("spent_on", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b)),
  settlements: () => allRows((a, b) => supabase.from("settlements").select("id,from_member,to_member,cents,created_at,undone_at,client_ref", { count: "exact" }).eq("trip_id", id).order("created_at", { ascending: false }).order("id").range(a, b)),
  comments: () => allRows((a, b) => supabase.from("expense_comments").select("id,root_id,member_id,body,created_at,removed_at", { count: "exact" }).eq("trip_id", id).order("created_at").order("id").range(a, b)),
  recurring: () => supabase.from("recurring_expenses").select("id,description,frequency,next_on,ends_on,stopped_at,amount_cents,currency").eq("trip_id", id),
  trip: () => supabase.from("trips").select(TRIP_COLS).eq("id", id).single(),
  // asked for on its own so the app still works before the database has the column
  cats: () => supabase.from("trips").select("custom_categories").eq("id", id).single(),
});
