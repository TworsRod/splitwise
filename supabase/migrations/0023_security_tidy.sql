-- 0023: small security tidy-ups from the Supabase advisor.
-- Safe to run more than once.

-- 1. The error log is for signed-in people only (Supabase grants anon execute by default; "from public" didn't remove that).
revoke execute on function public.report_error(text, text, text, text) from anon;

-- 2. currency_digits gets a fixed search_path (it only uses built-in operators, so an empty one is fine).
alter function public.currency_digits(text) set search_path = '';

-- 3. Read policies only ever mattered for signed-in accounts (anonymous accounts use the authenticated role too),
--    so say that explicitly instead of "everyone".
alter policy "members read comments" on public.expense_comments to authenticated;
alter policy "members read payers" on public.expense_payers to authenticated;
alter policy "members read shares" on public.expense_shares to authenticated;
alter policy "members read expenses" on public.expenses to authenticated;
alter policy "members read co-members" on public.members to authenticated;
alter policy "members rename themselves" on public.members to authenticated;
alter policy "members read recurring" on public.recurring_expenses to authenticated;
alter policy "members read settlements" on public.settlements to authenticated;
alter policy "members read their trips" on public.trips to authenticated;

-- save_expense_v3 stays for now: a phone that queued an expense before the last update still sends it that way.
