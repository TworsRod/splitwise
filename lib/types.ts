export type Member = { id: string; name: string; user_id: string };
export type ExpenseRow = {
  id: string; description: string; paid_by: string; amount_cents: number; currency: string;
  rate: number; amount_trip_cents: number; split_mode: "equal" | "exact" | "percent" | "shares";
  spent_on: string; created_at: string; expense_shares: { member_id: string; cents: number }[];
};
