-- Site directory for choosing a transfer destination / showing the other side of a transfer.
-- Returns only id, code and name — no inventory or other data of sites the user is not assigned to.
create or replace function public.site_directory()
returns table (id uuid, code text, name text)
language sql stable security definer set search_path = public as $$
  select s.id, s.code, s.name from sites s
  where s.active and public.is_active_user()
  order by s.name
$$;
revoke execute on function public.site_directory() from anon, public;
grant execute on function public.site_directory() to authenticated;
