-- Lets trip members delete receipt photos that no expense (including old versions and the bin) points to any more.
-- A photo that is still used by any expense cannot be deleted this way.
create policy "members delete unused receipts" on storage.objects for delete to authenticated
  using (
    bucket_id = 'receipts'
    and public.is_member(((storage.foldername(name))[1])::uuid)
    and not exists (select 1 from public.expenses e where e.receipt_path = storage.objects.name or storage.objects.name = any(e.receipt_paths))
  );
