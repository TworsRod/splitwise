-- Supabase advisor tidy-up.
-- 1. Evaluate auth.uid() once per query instead of once per row.
drop policy "members rename themselves" on public.members;
create policy "members rename themselves" on public.members for update
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- 2. Five indexes the advisor reports as never used.
drop index if exists public.expenses_trip_id_spent_on_idx;
drop index if exists public.expenses_paid_by_idx;
drop index if exists public.expense_shares_member_id_idx;
drop index if exists public.recurring_expenses_paid_by_idx;
drop index if exists public.expense_comments_member_id_idx;
