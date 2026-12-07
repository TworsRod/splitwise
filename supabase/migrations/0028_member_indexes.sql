-- 0028: indexes for the five member/paid_by links the Supabase advisor flagged. Speeds up removing or renaming a person and per-person lookups as trips grow. Safe to run any time.
create index if not exists expense_comments_member_id_idx on public.expense_comments (member_id);
create index if not exists expense_payers_member_id_idx on public.expense_payers (member_id);
create index if not exists expense_shares_member_id_idx on public.expense_shares (member_id);
create index if not exists expenses_paid_by_idx on public.expenses (paid_by);
create index if not exists recurring_expenses_paid_by_idx on public.recurring_expenses (paid_by);
