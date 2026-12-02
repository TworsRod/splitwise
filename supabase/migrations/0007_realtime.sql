-- live updates: the app listens for changes to these tables (still filtered by the same member-only rules)
alter publication supabase_realtime add table public.expenses, public.settlements, public.members;
