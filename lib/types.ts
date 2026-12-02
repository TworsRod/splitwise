export type Member = { id: string; name: string; user_id: string; is_placeholder: boolean };
export type ExpenseRow = {
  id: string; description: string; paid_by: string; amount_cents: number; currency: string;
  rate: number; amount_trip_cents: number; split_mode: "equal" | "exact" | "percent" | "shares";
  spent_on: string; created_at: string; category: string; note: string | null; items: unknown; created_by: string; deleted_at: string | null; receipt_path: string | null; expense_shares: { member_id: string; cents: number }[];
};
export type SettlementRow = { id: string; from_member: string; to_member: string; cents: number; created_at: string };
