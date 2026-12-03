-- 0025: your own categories per trip (for example "🎁 Gifts"), up to 12.
-- An expense stores the category's key (c_ plus letters/digits); the name and emoji live on the trip.
alter table public.trips
  add column custom_categories jsonb not null default '[]'
  check (jsonb_typeof(custom_categories) = 'array' and jsonb_array_length(custom_categories) <= 12);

-- expenses used to accept only the 8 built-in keys
alter table public.expenses drop constraint expenses_category_check;
alter table public.expenses add constraint expenses_category_check check (category ~ '^[a-z0-9_]{1,24}$');

create function public.set_custom_categories(p_trip uuid, p_list jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare e jsonb;
begin
  perform public.require_email();
  perform public.require_unlocked(p_trip);
  if not is_member(p_trip) then raise exception 'not a member of this trip'; end if;
  if p_list is null or jsonb_typeof(p_list) <> 'array' or jsonb_array_length(p_list) > 12 then raise exception 'up to 12 categories'; end if;
  for e in select * from jsonb_array_elements(p_list) loop
    if jsonb_typeof(e) <> 'object' or (e ->> 'k') !~ '^c_[a-z0-9]{1,12}$' or char_length(coalesce(e ->> 'l', '')) not between 1 and 30 then
      raise exception 'each category needs a key and a name of up to 30 characters';
    end if;
  end loop;
  update trips set custom_categories = p_list where id = p_trip;
end $$;
revoke execute on function public.set_custom_categories(uuid, jsonb) from public, anon;
grant execute on function public.set_custom_categories(uuid, jsonb) to authenticated;
