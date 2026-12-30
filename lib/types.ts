export type Member = { id: string; name: string; user_id: string; is_placeholder: boolean; removed_at: string | null; paynow: string | null };
export type ExpenseRow = {
  id: string; description: string; paid_by: string; amount_cents: number; currency: string;
  rate: number; amount_trip_cents: number; split_mode: "equal" | "exact" | "percent" | "shares";
  spent_on: string; created_at: string; category: string; note: string | null; items: unknown;
  root_id: string | null; recurring_id: string | null; created_by: string; deleted_at: string | null; deleted_by?: string | null; client_ref?: string | null;
  receipt_path: string | null; receipt_paths: string[] | null; tags: string[] | null;
  expense_shares: { member_id: string; cents: number }[];
  expense_payers?: { member_id: string; cents: number }[]; // only when several people paid
};
export type SettlementRow = { id: string; from_member: string; to_member: string; cents: number; created_at: string; undone_at: string | null; client_ref?: string | null };
export type CommentRow = { id: string; root_id: string; member_id: string; body: string; created_at: string; removed_at: string | null };
export type RecurringRow = { id: string; description: string; frequency: string; next_on: string; ends_on: string | null; stopped_at: string | null; amount_cents: number; currency: string };
export type Trip = { name: string; currency: string; invite_code: string; archived_at: string | null; budget_cents: number | null; local_currency: string | null; locked_at: string | null; start_on: string | null; end_on: string | null; emoji: string | null; hue: number | null; custom_categories?: { k: string; l: string }[]; local_rate?: number | null; owner_user?: string | null };
