create index on public.expenses (trip_id, spent_on);
create index on public.expenses (paid_by);
create index on public.expense_shares (member_id);
create index on public.settlements (trip_id);
create index on public.settlements (from_member);
create index on public.settlements (to_member);
create index on public.recurring_expenses (trip_id);
create index on public.recurring_expenses (paid_by);
create index on public.expense_comments (member_id);
