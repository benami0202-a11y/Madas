-- =====================================================================
-- בינום | מלאי ותקינות ציוד — schema, business rules and access control
-- All access rules are enforced here (RLS + checked functions), not in the UI.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type site_role         as enum ('manager', 'inspector');
create type tracking_mode     as enum ('individual', 'quantity');
create type inspection_req    as enum ('yes', 'no', 'unknown');
create type catalog_status    as enum ('approved', 'pending', 'rejected');
create type ownership_kind    as enum ('binum', 'contractor', 'rental');
create type unit_lifecycle    as enum ('active', 'in_transit', 'disposed', 'lost');
create type unit_condition    as enum ('ok', 'faulty', 'in_repair');
create type movement_kind     as enum ('receipt', 'issue', 'adjustment', 'transfer_out', 'transfer_in');
create type count_status      as enum ('draft', 'submitted');
create type transfer_status   as enum ('shipped', 'in_transit', 'received', 'cancelled');
create type inspection_result as enum ('pass', 'fail');
create type fault_status      as enum ('open', 'in_progress', 'repaired', 'closed');
create type doc_kind          as enum ('inspection_certificate', 'photo', 'delivery_note', 'repair', 'other');

-- ---------------------------------------------------------------------
-- People, sites, assignments
-- ---------------------------------------------------------------------
create table public.profiles (
  id               uuid primary key references auth.users(id) on delete cascade,
  full_name        text not null default '',
  job_title        text not null default '',
  phone            text not null default '',
  is_admin         boolean not null default false,
  is_management    boolean not null default false,
  -- cross-site editing for management is granted separately
  management_can_edit boolean not null default false,
  active           boolean not null default true,
  created_at       timestamptz not null default now()
);

create table public.sites (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  address     text not null default '',
  is_demo     boolean not null default false,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.site_members (
  site_id    uuid not null references public.sites(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  role       site_role not null,
  -- the organisation decides who may record inspections / approve return to service
  can_record_inspections boolean not null default false,
  can_approve_return     boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (site_id, user_id)
);
create index on public.site_members(user_id);

-- ---------------------------------------------------------------------
-- Permission helpers (SECURITY DEFINER so they can read membership
-- without recursive RLS; they only ever answer for auth.uid()).
-- ---------------------------------------------------------------------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid() and active), false)
$$;

create or replace function public.is_management() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_management or is_admin from profiles where id = auth.uid() and active), false)
$$;

create or replace function public.can_edit_all() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin or (is_management and management_can_edit)
                   from profiles where id = auth.uid() and active), false)
$$;

create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active)
$$;

create or replace function public.can_view_site(p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_management()
      or exists (select 1 from site_members m join profiles p on p.id = m.user_id
                 where m.site_id = p_site and m.user_id = auth.uid() and p.active)
$$;

create or replace function public.can_edit_site(p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_edit_all()
      or exists (select 1 from site_members m join profiles p on p.id = m.user_id
                 where m.site_id = p_site and m.user_id = auth.uid() and p.active
                   and m.role = 'manager')
$$;

create or replace function public.can_inspect_site(p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from site_members m join profiles p on p.id = m.user_id
                 where m.site_id = p_site and m.user_id = auth.uid() and p.active
                   and m.can_record_inspections)
$$;

create or replace function public.can_approve_return(p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from site_members m join profiles p on p.id = m.user_id
                 where m.site_id = p_site and m.user_id = auth.uid() and p.active
                   and m.can_approve_return)
$$;

-- ---------------------------------------------------------------------
-- Catalog
-- ---------------------------------------------------------------------
create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  sort_order int not null default 0
);

create table public.equipment_types (
  id                  uuid primary key default gen_random_uuid(),
  catalog_no          int unique,
  name                text not null,
  category_id         uuid not null references public.categories(id),
  unit_label          text not null default 'יח׳',
  tracking            tracking_mode not null default 'individual',
  -- per company policy; 'unknown' is shown as missing information, never as "not applicable"
  inspection_required inspection_req not null default 'unknown',
  image_path          text,               -- object in the private "catalog" bucket
  image_source_url    text,
  image_is_illustration boolean not null default true,
  status              catalog_status not null default 'approved',
  proposed_by         uuid references public.profiles(id),
  proposed_site_id    uuid references public.sites(id),
  sort_order          int not null default 0,
  active              boolean not null default true,
  created_at          timestamptz not null default now()
);
create unique index equipment_types_name_approved on public.equipment_types(name) where status = 'approved';

-- Inspection rules are entered and verified by the organisation's professional authority.
create table public.inspection_rules (
  id                  uuid primary key default gen_random_uuid(),
  equipment_type_id   uuid not null references public.equipment_types(id) on delete cascade,
  interval_days       int check (interval_days is null or interval_days > 0),
  warning_days        int not null default 30 check (warning_days >= 0),
  requires_certificate boolean not null default false,
  inspector_qualification text not null default '',
  source              text not null default '',
  verified_at         date,
  verified_by         text not null default '',
  notes               text not null default '',
  active              boolean not null default true,
  created_at          timestamptz not null default now()
);
create unique index inspection_rules_one_active on public.inspection_rules(equipment_type_id) where active;

create table public.settings (
  key   text primary key,
  value jsonb not null
);

-- ---------------------------------------------------------------------
-- Receipts, units, quantity stock
-- ---------------------------------------------------------------------
create table public.receipts (
  id           uuid primary key default gen_random_uuid(),
  site_id      uuid not null references public.sites(id),
  received_at  date not null default (now() at time zone 'Asia/Jerusalem')::date,
  source       text not null,
  received_by  uuid not null default auth.uid() references public.profiles(id),
  received_by_name text not null default '',
  notes        text not null default '',
  created_at   timestamptz not null default now()
);

create sequence public.unit_code_seq start 1;

create table public.units (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique default ('BN-' || lpad(nextval('public.unit_code_seq')::text, 6, '0')),
  equipment_type_id uuid not null references public.equipment_types(id),
  site_id           uuid not null references public.sites(id),
  location          text not null default '',
  ownership         ownership_kind not null default 'binum',
  owner_name        text not null default '',
  model             text not null default '',
  serial_number     text not null default '',
  received_at       date,
  receipt_id        uuid references public.receipts(id),
  lifecycle         unit_lifecycle not null default 'active',
  condition         unit_condition not null default 'ok',
  next_inspection_override date,
  photo_path        text,                 -- field photo in "docs" bucket
  notes             text not null default '',
  created_by        uuid default auth.uid() references public.profiles(id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index on public.units(site_id);
create index on public.units(equipment_type_id);

create table public.unit_events (
  id         bigint generated always as identity primary key,
  unit_id    uuid not null references public.units(id) on delete cascade,
  site_id    uuid references public.sites(id),
  event      text not null,       -- received / transfer_shipped / transfer_received / fault / returned / disposed / lost / found / edited
  details    jsonb not null default '{}',
  actor      uuid default auth.uid(),
  at         timestamptz not null default now()
);
create index on public.unit_events(unit_id);

create table public.stock_balances (
  site_id           uuid not null references public.sites(id),
  equipment_type_id uuid not null references public.equipment_types(id),
  location          text not null default '',
  quantity          int not null default 0 check (quantity >= 0),
  updated_at        timestamptz not null default now(),
  primary key (site_id, equipment_type_id, location)
);

create table public.stock_movements (
  id                bigint generated always as identity primary key,
  site_id           uuid not null references public.sites(id),
  equipment_type_id uuid not null references public.equipment_types(id),
  location          text not null default '',
  delta             int not null check (delta <> 0),
  kind              movement_kind not null,
  reason            text not null default '',
  source            text not null default '',
  receipt_id        uuid references public.receipts(id),
  count_id          uuid,
  transfer_id       uuid,
  actor             uuid default auth.uid(),
  at                timestamptz not null default now(),
  constraint adjustment_needs_reason check (kind <> 'adjustment' or length(trim(reason)) > 0),
  constraint sign_matches_kind check (
    (kind in ('receipt','transfer_in') and delta > 0) or
    (kind in ('issue','transfer_out') and delta < 0) or
    kind = 'adjustment')
);
create index on public.stock_movements(site_id, equipment_type_id);

-- Balance is maintained only from movements (single source of truth, never negative).
create or replace function public.apply_stock_movement() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_new int;
begin
  if (select tracking from equipment_types where id = new.equipment_type_id) <> 'quantity' then
    raise exception 'סוג ציוד זה מנוהל ביחידות פרטניות ולא בכמות';
  end if;
  insert into stock_balances(site_id, equipment_type_id, location, quantity)
  values (new.site_id, new.equipment_type_id, new.location, 0)
  on conflict do nothing;
  update stock_balances set quantity = quantity + new.delta, updated_at = now()
   where site_id = new.site_id and equipment_type_id = new.equipment_type_id and location = new.location
  returning quantity into v_new;
  if v_new < 0 then
    raise exception 'לא ניתן ליצור מלאי שלילי (יתרה הייתה %)', v_new - new.delta using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger trg_apply_stock_movement after insert on public.stock_movements
for each row execute function public.apply_stock_movement();

-- ---------------------------------------------------------------------
-- Counts (ספירות)
-- ---------------------------------------------------------------------
create table public.counts (
  id              uuid primary key default gen_random_uuid(),
  site_id         uuid not null references public.sites(id),
  status          count_status not null default 'draft',
  count_date      date not null default (now() at time zone 'Asia/Jerusalem')::date,
  counted_by      uuid not null default auth.uid() references public.profiles(id),
  counted_by_name text not null default '',
  notes           text not null default '',
  created_at      timestamptz not null default now(),
  submitted_at    timestamptz
);
create index on public.counts(site_id, status);

-- counted_qty NULL = "טרם נספר"; 0 = "נספר ונמצאו 0"
create table public.count_lines (
  count_id          uuid not null references public.counts(id) on delete cascade,
  equipment_type_id uuid not null references public.equipment_types(id),
  location          text not null default '',
  counted_qty       int check (counted_qty is null or counted_qty >= 0),
  system_qty_at_submit int,
  note              text not null default '',
  adjusted          boolean not null default false,
  primary key (count_id, equipment_type_id, location)
);

-- found NULL = not checked; true = identified on site; false = not found
create table public.count_unit_checks (
  count_id  uuid not null references public.counts(id) on delete cascade,
  unit_id   uuid not null references public.units(id),
  found     boolean,
  note      text not null default '',
  primary key (count_id, unit_id)
);

-- ---------------------------------------------------------------------
-- Transfers (יצא → במעבר → התקבל)
-- ---------------------------------------------------------------------
create table public.transfers (
  id            uuid primary key default gen_random_uuid(),
  from_site_id  uuid not null references public.sites(id),
  to_site_id    uuid not null references public.sites(id),
  status        transfer_status not null default 'shipped',
  notes         text not null default '',
  shipped_at    timestamptz not null default now(),
  shipped_by    uuid default auth.uid() references public.profiles(id),
  in_transit_at timestamptz,
  received_at   timestamptz,
  received_by   uuid references public.profiles(id),
  receive_notes text not null default '',
  check (from_site_id <> to_site_id)
);

create table public.transfer_lines (
  id                bigint generated always as identity primary key,
  transfer_id       uuid not null references public.transfers(id) on delete cascade,
  unit_id           uuid references public.units(id),
  equipment_type_id uuid not null references public.equipment_types(id),
  from_location     text not null default '',
  quantity          int not null default 1 check (quantity > 0)
);

-- ---------------------------------------------------------------------
-- Inspections, faults, documents
-- ---------------------------------------------------------------------
create table public.inspections (
  id              uuid primary key default gen_random_uuid(),
  unit_id         uuid not null references public.units(id),
  site_id         uuid not null references public.sites(id),
  inspected_at    date not null,
  result          inspection_result not null,
  inspector_name  text not null,
  inspector_role  text not null default '',
  next_due        date,
  notes           text not null default '',
  recorded_by     uuid default auth.uid() references public.profiles(id),
  created_at      timestamptz not null default now()
);
create index on public.inspections(unit_id, inspected_at desc);

create table public.faults (
  id            uuid primary key default gen_random_uuid(),
  unit_id       uuid not null references public.units(id),
  site_id       uuid not null references public.sites(id),
  reported_at   date not null default (now() at time zone 'Asia/Jerusalem')::date,
  description   text not null,
  responsible   text not null default '',
  status        fault_status not null default 'open',
  reported_by   uuid default auth.uid() references public.profiles(id),
  repair_notes  text not null default '',
  closed_at     timestamptz,
  closed_by     uuid references public.profiles(id),
  created_at    timestamptz not null default now()
);
create index on public.faults(site_id, status);

create table public.documents (
  id            uuid primary key default gen_random_uuid(),
  site_id       uuid not null references public.sites(id),
  unit_id       uuid references public.units(id),
  inspection_id uuid references public.inspections(id),
  fault_id      uuid references public.faults(id),
  receipt_id    uuid references public.receipts(id),
  transfer_id   uuid references public.transfers(id),
  kind          doc_kind not null,
  storage_path  text not null unique,
  file_name     text not null,
  mime_type     text not null default '',
  uploaded_by   uuid default auth.uid() references public.profiles(id),
  uploaded_at   timestamptz not null default now()
);
create index on public.documents(unit_id);

-- ---------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------
create table public.audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      uuid,
  table_name text not null,
  row_id     text,
  site_id    uuid,
  action     text not null,
  old_data   jsonb,
  new_data   jsonb
);
create index on public.audit_log(at desc);

create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_old jsonb; v_new jsonb; v_row jsonb; v_site uuid;
begin
  v_old := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_new := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  v_row := coalesce(v_new, v_old);
  begin v_site := coalesce(v_row->>'site_id', v_row->>'from_site_id')::uuid; exception when others then v_site := null; end;
  insert into audit_log(actor, table_name, row_id, site_id, action, old_data, new_data)
  values (auth.uid(), tg_table_name,
          coalesce(v_row->>'id', v_row->>'site_id' || '/' || coalesce(v_row->>'user_id', v_row->>'equipment_type_id', '')),
          v_site, lower(tg_op), v_old, v_new);
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['profiles','sites','site_members','equipment_types','inspection_rules','settings',
                           'receipts','units','stock_movements','counts','transfers','inspections','faults','documents']
  loop
    execute format('create trigger trg_audit after insert or update or delete on public.%I for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Guard triggers: keep fields that only workflows may change
-- ---------------------------------------------------------------------
create or replace function public.units_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_setting('binum.workflow', true) = 'on' then
    new.updated_at := now(); return new;
  end if;
  -- direct edits may not move, dispose or "repair" a unit: those go through workflows
  if new.site_id is distinct from old.site_id
     or new.lifecycle is distinct from old.lifecycle
     or new.condition is distinct from old.condition
     or new.equipment_type_id is distinct from old.equipment_type_id
     or new.code is distinct from old.code then
    raise exception 'שינוי אתר, סטטוס או מצב נעשה רק דרך פעולה מתועדת (העברה, תקלה, החזרה לשימוש, גריעה)';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger trg_units_guard before update on public.units for each row execute function public.units_guard();

create or replace function public.profiles_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null and (
       new.is_admin is distinct from old.is_admin or new.is_management is distinct from old.is_management
    or new.management_can_edit is distinct from old.management_can_edit or new.active is distinct from old.active) then
    raise exception 'רק מנהל מערכת יכול לשנות הרשאות';
  end if;
  return new;
end $$;
create trigger trg_profiles_guard before update on public.profiles for each row execute function public.profiles_guard();

-- new auth user -> profile (users only join by invitation; public signup is disabled in Auth)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, full_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Derived status views (security_invoker => caller's RLS applies)
-- ---------------------------------------------------------------------
create or replace view public.v_units with (security_invoker = true) as
with last_insp as (
  select distinct on (unit_id) unit_id, id as inspection_id, inspected_at, result, inspector_name, inspector_role, next_due
  from public.inspections order by unit_id, inspected_at desc, created_at desc
)
select u.*,
       t.name as type_name, t.category_id, t.tracking, t.inspection_required, t.image_path as type_image_path,
       r.interval_days, r.warning_days, r.requires_certificate,
       li.inspection_id as last_inspection_id, li.inspected_at as last_inspected_at, li.result as last_result,
       li.inspector_name as last_inspector_name, li.inspector_role as last_inspector_role,
       coalesce(u.next_inspection_override, li.next_due,
                case when li.inspected_at is not null and r.interval_days is not null
                     then li.inspected_at + r.interval_days end) as next_due,
       case
         when t.inspection_required = 'no' then 'not_applicable'
         when t.inspection_required = 'unknown' then 'requirement_unknown'
         when li.inspected_at is null then 'requires_inspection'
         when li.result = 'fail' then 'failed'
         when coalesce(u.next_inspection_override, li.next_due,
                       case when r.interval_days is not null then li.inspected_at + r.interval_days end) is null
              then 'passed_next_unknown'
         when coalesce(u.next_inspection_override, li.next_due, li.inspected_at + r.interval_days)
              < (now() at time zone 'Asia/Jerusalem')::date then 'overdue'
         when coalesce(u.next_inspection_override, li.next_due, li.inspected_at + r.interval_days)
              <= (now() at time zone 'Asia/Jerusalem')::date + coalesce(r.warning_days, 30) then 'due_soon'
         else 'passed'
       end as inspection_status,
       (u.lifecycle = 'active' and u.condition = 'ok' and coalesce(li.result::text, '') <> 'fail') as available,
       (select count(*) from public.faults f where f.unit_id = u.id and f.status <> 'closed') as open_faults
from public.units u
join public.equipment_types t on t.id = u.equipment_type_id
left join public.inspection_rules r on r.equipment_type_id = t.id and r.active
left join last_insp li on li.unit_id = u.id;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.sites             enable row level security;
alter table public.site_members      enable row level security;
alter table public.categories        enable row level security;
alter table public.equipment_types   enable row level security;
alter table public.inspection_rules  enable row level security;
alter table public.settings          enable row level security;
alter table public.receipts          enable row level security;
alter table public.units             enable row level security;
alter table public.unit_events       enable row level security;
alter table public.stock_balances    enable row level security;
alter table public.stock_movements   enable row level security;
alter table public.counts            enable row level security;
alter table public.count_lines       enable row level security;
alter table public.count_unit_checks enable row level security;
alter table public.transfers         enable row level security;
alter table public.transfer_lines    enable row level security;
alter table public.inspections       enable row level security;
alter table public.faults            enable row level security;
alter table public.documents         enable row level security;
alter table public.audit_log         enable row level security;

-- profiles: self, admins, management, and people who share a site
create policy profiles_select on public.profiles for select using (
  id = auth.uid() or public.is_management()
  or exists (select 1 from site_members a join site_members b on a.site_id = b.site_id
             where a.user_id = auth.uid() and b.user_id = profiles.id));
create policy profiles_update_self on public.profiles for update using (id = auth.uid() or public.is_admin());
create policy profiles_admin_insert on public.profiles for insert with check (public.is_admin());

create policy sites_select on public.sites for select using (public.can_view_site(id));
create policy sites_admin_all on public.sites for all using (public.is_admin()) with check (public.is_admin());

create policy members_select on public.site_members for select using (user_id = auth.uid() or public.can_view_site(site_id));
create policy members_admin_all on public.site_members for all using (public.is_admin()) with check (public.is_admin());

create policy categories_select on public.categories for select using (public.is_active_user());
create policy categories_admin on public.categories for all using (public.is_admin()) with check (public.is_admin());

-- catalog: approved items for everyone; a pending proposal only at the proposing site
create policy types_select on public.equipment_types for select using (
  public.is_active_user() and (status = 'approved' or public.is_admin()
  or (proposed_site_id is not null and public.can_view_site(proposed_site_id))));
create policy types_propose on public.equipment_types for insert with check (
  public.is_admin()
  or (status = 'pending' and proposed_by = auth.uid() and proposed_site_id is not null
      and public.can_edit_site(proposed_site_id)));
create policy types_admin_update on public.equipment_types for update using (public.is_admin()) with check (public.is_admin());
create policy types_admin_delete on public.equipment_types for delete using (public.is_admin());

create policy rules_select on public.inspection_rules for select using (public.is_active_user());
create policy rules_admin on public.inspection_rules for all using (public.is_admin()) with check (public.is_admin());

create policy settings_select on public.settings for select using (public.is_active_user());
create policy settings_admin on public.settings for all using (public.is_admin()) with check (public.is_admin());

create policy receipts_select on public.receipts for select using (public.can_view_site(site_id));
create policy receipts_insert on public.receipts for insert with check (public.can_edit_site(site_id) and received_by = auth.uid());

-- units: visible at current site, or to the destination while in transit
create or replace function public.can_view_unit(p_unit uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from units u where u.id = p_unit and (
           public.can_view_site(u.site_id)
        or exists (select 1 from transfer_lines l join transfers t on t.id = l.transfer_id
                   where l.unit_id = u.id and t.status in ('shipped','in_transit')
                     and public.can_view_site(t.to_site_id))))
$$;

create policy units_select on public.units for select using (public.can_view_unit(id));
create policy units_insert on public.units for insert with check (public.can_edit_site(site_id) and lifecycle = 'active' and condition = 'ok');
create policy units_update on public.units for update using (public.can_edit_site(site_id)) with check (public.can_edit_site(site_id));

create policy unit_events_select on public.unit_events for select using (public.can_view_unit(unit_id));

create policy balances_select on public.stock_balances for select using (public.can_view_site(site_id));
-- no write policy: balances change only through stock_movements trigger

create policy movements_select on public.stock_movements for select using (public.can_view_site(site_id));
create policy movements_insert on public.stock_movements for insert with check (
  public.can_edit_site(site_id) and kind in ('receipt','issue','adjustment') and actor = auth.uid()
  and transfer_id is null);

create policy counts_select on public.counts for select using (public.can_view_site(site_id));
create policy counts_insert on public.counts for insert with check (public.can_edit_site(site_id) and status = 'draft' and counted_by = auth.uid());
create policy counts_update on public.counts for update using (public.can_edit_site(site_id) and status = 'draft')
  with check (public.can_edit_site(site_id) and status = 'draft');
create policy counts_delete on public.counts for delete using (public.can_edit_site(site_id) and status = 'draft');

create policy count_lines_select on public.count_lines for select using (
  exists (select 1 from counts c where c.id = count_id and public.can_view_site(c.site_id)));
create policy count_lines_write on public.count_lines for all using (
  exists (select 1 from counts c where c.id = count_id and c.status = 'draft' and public.can_edit_site(c.site_id)))
  with check (exists (select 1 from counts c where c.id = count_id and c.status = 'draft' and public.can_edit_site(c.site_id)));

create policy count_units_select on public.count_unit_checks for select using (
  exists (select 1 from counts c where c.id = count_id and public.can_view_site(c.site_id)));
create policy count_units_write on public.count_unit_checks for all using (
  exists (select 1 from counts c where c.id = count_id and c.status = 'draft' and public.can_edit_site(c.site_id)))
  with check (exists (select 1 from counts c join units u on u.id = unit_id
                      where c.id = count_id and c.status = 'draft' and public.can_edit_site(c.site_id)
                        and u.site_id = c.site_id));

create policy transfers_select on public.transfers for select using (public.can_view_site(from_site_id) or public.can_view_site(to_site_id));
create policy transfer_lines_select on public.transfer_lines for select using (
  exists (select 1 from transfers t where t.id = transfer_id
          and (public.can_view_site(t.from_site_id) or public.can_view_site(t.to_site_id))));
-- transfers are written only through the transfer_* functions below

create policy inspections_select on public.inspections for select using (public.can_view_site(site_id) or public.can_view_unit(unit_id));
create policy inspections_insert on public.inspections for insert with check (
  public.can_inspect_site(site_id) and recorded_by = auth.uid()
  and exists (select 1 from units u where u.id = unit_id and u.site_id = inspections.site_id));
-- inspections are history: no update/delete policy (corrections = new inspection record)

create policy faults_select on public.faults for select using (public.can_view_site(site_id) or public.can_view_unit(unit_id));
-- faults are opened / progressed / closed only through functions

create policy documents_select on public.documents for select using (
  public.can_view_site(site_id) or (unit_id is not null and public.can_view_unit(unit_id)));
create policy documents_insert on public.documents for insert with check (
  (public.can_edit_site(site_id) or public.can_inspect_site(site_id)) and uploaded_by = auth.uid()
  and storage_path like site_id::text || '/%'
  and (unit_id is null or exists (select 1 from units u where u.id = unit_id and u.site_id = documents.site_id)));

create policy audit_select on public.audit_log for select using (
  public.is_admin() or public.is_management() or (site_id is not null and public.can_view_site(site_id)));

-- ---------------------------------------------------------------------
-- Workflow functions (SECURITY DEFINER, each checks permission explicitly)
-- ---------------------------------------------------------------------
create or replace function public._workflow_on() returns void language sql as $$
  select set_config('binum.workflow', 'on', true)
$$;

-- Receive individual units
create or replace function public.receive_units(
  p_site uuid, p_type uuid, p_received_at date, p_source text, p_received_by_name text,
  p_units jsonb, p_notes text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_receipt uuid; v_unit uuid; u jsonb;
begin
  if not public.can_edit_site(p_site) then raise exception 'אין הרשאה לאתר זה' using errcode = '42501'; end if;
  if (select tracking from equipment_types where id = p_type) <> 'individual' then
    raise exception 'סוג ציוד זה מנוהל בכמות';
  end if;
  if coalesce(trim(p_source), '') = '' then raise exception 'יש לציין מקור'; end if;
  if jsonb_array_length(p_units) = 0 then raise exception 'יש להזין לפחות יחידה אחת'; end if;
  insert into receipts(site_id, received_at, source, received_by, received_by_name, notes)
  values (p_site, p_received_at, p_source, auth.uid(), coalesce(p_received_by_name, ''), coalesce(p_notes, ''))
  returning id into v_receipt;
  for u in select * from jsonb_array_elements(p_units) loop
    insert into units(equipment_type_id, site_id, location, ownership, owner_name, model, serial_number,
                      received_at, receipt_id, notes, photo_path)
    values (p_type, p_site, coalesce(u->>'location', ''), coalesce((u->>'ownership')::ownership_kind, 'binum'),
            coalesce(u->>'owner_name', ''), coalesce(u->>'model', ''), coalesce(u->>'serial_number', ''),
            p_received_at, v_receipt, coalesce(u->>'notes', ''), nullif(u->>'photo_path', ''))
    returning id into v_unit;
    insert into unit_events(unit_id, site_id, event, details)
    values (v_unit, p_site, 'received', jsonb_build_object('receipt_id', v_receipt, 'source', p_source));
  end loop;
  return v_receipt;
end $$;

-- Receive quantity stock
create or replace function public.receive_quantity(
  p_site uuid, p_type uuid, p_location text, p_qty int, p_received_at date, p_source text,
  p_received_by_name text, p_notes text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_receipt uuid;
begin
  if not public.can_edit_site(p_site) then raise exception 'אין הרשאה לאתר זה' using errcode = '42501'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'כמות חייבת להיות חיובית'; end if;
  if coalesce(trim(p_source), '') = '' then raise exception 'יש לציין מקור'; end if;
  insert into receipts(site_id, received_at, source, received_by, received_by_name, notes)
  values (p_site, p_received_at, p_source, auth.uid(), coalesce(p_received_by_name, ''), coalesce(p_notes, ''))
  returning id into v_receipt;
  insert into stock_movements(site_id, equipment_type_id, location, delta, kind, source, receipt_id, reason)
  values (p_site, p_type, coalesce(p_location, ''), p_qty, 'receipt', p_source, v_receipt, coalesce(p_notes, ''));
  return v_receipt;
end $$;

-- Submit a count: freeze the system quantity next to each counted line. Does NOT change stock.
create or replace function public.submit_count(p_count uuid, p_counted_by_name text) returns void
language plpgsql security definer set search_path = public as $$
declare c counts;
begin
  select * into c from counts where id = p_count for update;
  if c.id is null or not public.can_edit_site(c.site_id) then raise exception 'אין הרשאה' using errcode = '42501'; end if;
  if c.status <> 'draft' then raise exception 'הספירה כבר הוגשה'; end if;
  if coalesce(trim(p_counted_by_name), '') = '' then raise exception 'יש לציין את שם הסופר'; end if;
  update count_lines l set system_qty_at_submit = coalesce(
      (select b.quantity from stock_balances b
        where b.site_id = c.site_id and b.equipment_type_id = l.equipment_type_id and b.location = l.location), 0)
   where l.count_id = p_count;
  update counts set status = 'submitted', submitted_at = now(), counted_by_name = p_counted_by_name where id = p_count;
end $$;

-- Apply an adjustment for a count gap: separate, explicit, with a reason.
create or replace function public.apply_count_adjustment(p_count uuid, p_type uuid, p_location text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare c counts; l count_lines; v_cur int; v_delta int;
begin
  select * into c from counts where id = p_count;
  if c.id is null or not public.can_edit_site(c.site_id) then raise exception 'אין הרשאה' using errcode = '42501'; end if;
  if c.status <> 'submitted' then raise exception 'ניתן לבצע התאמה רק לספירה שהוגשה'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'יש לציין סיבה להתאמה'; end if;
  select * into l from count_lines where count_id = p_count and equipment_type_id = p_type and location = coalesce(p_location, '') for update;
  if l.count_id is null or l.counted_qty is null then raise exception 'פריט זה לא נספר — אין התאמה'; end if;
  if l.adjusted then raise exception 'התאמה כבר בוצעה לשורה זו'; end if;
  select coalesce((select quantity from stock_balances where site_id = c.site_id and equipment_type_id = p_type
                   and location = coalesce(p_location, '')), 0) into v_cur;
  v_delta := l.counted_qty - v_cur;
  if v_delta <> 0 then
    insert into stock_movements(site_id, equipment_type_id, location, delta, kind, reason, count_id)
    values (c.site_id, p_type, coalesce(p_location, ''), v_delta, 'adjustment', p_reason, p_count);
  end if;
  update count_lines set adjusted = true where count_id = p_count and equipment_type_id = p_type and location = coalesce(p_location, '');
end $$;

-- Mark an individual unit lost / disposed (גריעה) — history is kept
create or replace function public.retire_unit(p_unit uuid, p_lifecycle unit_lifecycle, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare u units;
begin
  select * into u from units where id = p_unit for update;
  if u.id is null or not public.can_edit_site(u.site_id) then raise exception 'אין הרשאה' using errcode = '42501'; end if;
  if p_lifecycle not in ('disposed','lost') then raise exception 'סטטוס לא חוקי'; end if;
  if u.lifecycle <> 'active' then raise exception 'הפריט אינו פעיל באתר'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'יש לציין סיבה'; end if;
  perform _workflow_on();
  update units set lifecycle = p_lifecycle where id = p_unit;
  insert into unit_events(unit_id, site_id, event, details) values (p_unit, u.site_id, p_lifecycle::text, jsonb_build_object('reason', p_reason));
end $$;

-- Transfers -------------------------------------------------------------
-- p_lines: [{"unit_id": "..."}] or [{"equipment_type_id": "...", "location": "", "quantity": 3}]
create or replace function public.transfer_ship(p_from uuid, p_to uuid, p_lines jsonb, p_notes text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_t uuid; l jsonb; u units; v_qty int;
begin
  if not public.can_edit_site(p_from) then raise exception 'אין הרשאה לאתר המקור' using errcode = '42501'; end if;
  if not exists (select 1 from sites where id = p_to and active) then raise exception 'אתר יעד לא קיים'; end if;
  if jsonb_array_length(p_lines) = 0 then raise exception 'אין פריטים להעברה'; end if;
  perform _workflow_on();
  insert into transfers(from_site_id, to_site_id, notes) values (p_from, p_to, coalesce(p_notes, '')) returning id into v_t;
  for l in select * from jsonb_array_elements(p_lines) loop
    if l ? 'unit_id' then
      select * into u from units where id = (l->>'unit_id')::uuid for update;
      if u.id is null or u.site_id <> p_from or u.lifecycle <> 'active' then
        raise exception 'הפריט % אינו פעיל באתר המקור', coalesce(u.code, l->>'unit_id');
      end if;
      update units set lifecycle = 'in_transit' where id = u.id;
      insert into transfer_lines(transfer_id, unit_id, equipment_type_id, from_location, quantity)
      values (v_t, u.id, u.equipment_type_id, u.location, 1);
      insert into unit_events(unit_id, site_id, event, details)
      values (u.id, p_from, 'transfer_shipped', jsonb_build_object('transfer_id', v_t, 'to_site_id', p_to));
    else
      v_qty := (l->>'quantity')::int;
      if v_qty is null or v_qty <= 0 then raise exception 'כמות להעברה חייבת להיות חיובית'; end if;
      insert into transfer_lines(transfer_id, equipment_type_id, from_location, quantity)
      values (v_t, (l->>'equipment_type_id')::uuid, coalesce(l->>'location', ''), v_qty);
      insert into stock_movements(site_id, equipment_type_id, location, delta, kind, transfer_id, reason)
      values (p_from, (l->>'equipment_type_id')::uuid, coalesce(l->>'location', ''), -v_qty, 'transfer_out', v_t, 'העברה');
    end if;
  end loop;
  return v_t;
end $$;

create or replace function public.transfer_mark_in_transit(p_transfer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t transfers;
begin
  select * into t from transfers where id = p_transfer for update;
  if t.id is null or not public.can_edit_site(t.from_site_id) then raise exception 'אין הרשאה' using errcode = '42501'; end if;
  if t.status <> 'shipped' then raise exception 'ההעברה אינה בשלב "יצא"'; end if;
  update transfers set status = 'in_transit', in_transit_at = now() where id = p_transfer;
end $$;

-- Only the destination confirms receipt; only then the stock/units belong to it.
create or replace function public.transfer_receive(p_transfer uuid, p_location text default '', p_notes text default '') returns void
language plpgsql security definer set search_path = public as $$
declare t transfers; l transfer_lines;
begin
  select * into t from transfers where id = p_transfer for update;
  if t.id is null or not public.can_edit_site(t.to_site_id) then raise exception 'רק אתר היעד יכול לאשר קבלה' using errcode = '42501'; end if;
  if t.status not in ('shipped','in_transit') then raise exception 'ההעברה כבר טופלה'; end if;
  perform _workflow_on();
  for l in select * from transfer_lines where transfer_id = p_transfer loop
    if l.unit_id is not null then
      update units set site_id = t.to_site_id, lifecycle = 'active', location = coalesce(p_location, '') where id = l.unit_id;
      insert into unit_events(unit_id, site_id, event, details)
      values (l.unit_id, t.to_site_id, 'transfer_received', jsonb_build_object('transfer_id', t.id, 'from_site_id', t.from_site_id));
    else
      insert into stock_movements(site_id, equipment_type_id, location, delta, kind, transfer_id, reason)
      values (t.to_site_id, l.equipment_type_id, coalesce(p_location, ''), l.quantity, 'transfer_in', t.id, 'קבלת העברה');
    end if;
  end loop;
  update transfers set status = 'received', received_at = now(), received_by = auth.uid(), receive_notes = coalesce(p_notes, '')
   where id = p_transfer;
end $$;

create or replace function public.transfer_cancel(p_transfer uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare t transfers; l transfer_lines;
begin
  select * into t from transfers where id = p_transfer for update;
  if t.id is null or not public.can_edit_site(t.from_site_id) then raise exception 'אין הרשאה' using errcode = '42501'; end if;
  if t.status not in ('shipped','in_transit') then raise exception 'לא ניתן לבטל העברה שהתקבלה'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'יש לציין סיבה'; end if;
  perform _workflow_on();
  for l in select * from transfer_lines where transfer_id = p_transfer loop
    if l.unit_id is not null then
      update units set lifecycle = 'active' where id = l.unit_id;
      insert into unit_events(unit_id, site_id, event, details)
      values (l.unit_id, t.from_site_id, 'transfer_cancelled', jsonb_build_object('transfer_id', t.id, 'reason', p_reason));
    else
      insert into stock_movements(site_id, equipment_type_id, location, delta, kind, transfer_id, reason)
      values (t.from_site_id, l.equipment_type_id, l.from_location, l.quantity, 'transfer_in', t.id, 'ביטול העברה: ' || p_reason);
    end if;
  end loop;
  update transfers set status = 'cancelled', receive_notes = p_reason where id = p_transfer;
end $$;

-- Faults ---------------------------------------------------------------
create or replace function public.report_fault(p_unit uuid, p_description text, p_responsible text,
                                               p_reported_at date default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare u units; v_f uuid;
begin
  select * into u from units where id = p_unit for update;
  if u.id is null or not (public.can_edit_site(u.site_id) or public.can_inspect_site(u.site_id)) then
    raise exception 'אין הרשאה' using errcode = '42501';
  end if;
  if coalesce(trim(p_description), '') = '' then raise exception 'יש לתאר את התקלה'; end if;
  perform _workflow_on();
  insert into faults(unit_id, site_id, description, responsible, reported_at)
  values (p_unit, u.site_id, p_description, coalesce(p_responsible, ''),
          coalesce(p_reported_at, (now() at time zone 'Asia/Jerusalem')::date))
  returning id into v_f;
  update units set condition = 'faulty' where id = p_unit;   -- unavailable for use
  insert into unit_events(unit_id, site_id, event, details) values (p_unit, u.site_id, 'fault', jsonb_build_object('fault_id', v_f));
  return v_f;
end $$;

create or replace function public.update_fault(p_fault uuid, p_status fault_status, p_responsible text, p_repair_notes text) returns void
language plpgsql security definer set search_path = public as $$
declare f faults;
begin
  select * into f from faults where id = p_fault for update;
  if f.id is null or not public.can_edit_site(f.site_id) then raise exception 'אין הרשאה' using errcode = '42501'; end if;
  if p_status = 'closed' then raise exception 'סגירה והחזרה לשימוש נעשות בפעולת "אישור החזרה לשימוש"'; end if;
  if f.status = 'closed' then raise exception 'התקלה סגורה'; end if;
  perform _workflow_on();
  update faults set status = p_status, responsible = coalesce(p_responsible, responsible),
                    repair_notes = coalesce(p_repair_notes, repair_notes) where id = p_fault;
  if p_status in ('in_progress', 'repaired') then
    update units set condition = 'in_repair' where id = f.unit_id and condition = 'faulty';
  end if;
end $$;

-- Return to service: requires repair documentation and an authorised approver.
create or replace function public.approve_return_to_service(p_fault uuid, p_notes text) returns void
language plpgsql security definer set search_path = public as $$
declare f faults; v_need_pass boolean;
begin
  select * into f from faults where id = p_fault for update;
  if f.id is null or not public.can_approve_return(f.site_id) then
    raise exception 'אין הרשאה לאשר החזרה לשימוש' using errcode = '42501';
  end if;
  if f.status = 'closed' then raise exception 'התקלה כבר סגורה'; end if;
  if coalesce(trim(p_notes), '') = '' and coalesce(trim(f.repair_notes), '') = '' then
    raise exception 'יש לתעד את התיקון לפני החזרה לשימוש';
  end if;
  if not exists (select 1 from documents d where d.fault_id = p_fault) then
    raise exception 'יש לצרף מסמך תיקון או תמונה לפני החזרה לשימוש';
  end if;
  select coalesce((select (value)::boolean from settings where key = 'return_requires_pass_inspection'), false) into v_need_pass;
  if v_need_pass and not exists (select 1 from inspections i where i.unit_id = f.unit_id
                                   and i.result = 'pass' and i.created_at > f.created_at) then
    raise exception 'כללי החברה דורשים בדיקה תקינה לאחר התיקון לפני החזרה לשימוש';
  end if;
  perform _workflow_on();
  update faults set status = 'closed', closed_at = now(), closed_by = auth.uid(),
                    repair_notes = case when coalesce(trim(p_notes), '') = '' then repair_notes
                                        else trim(both from repair_notes || E'\n' || p_notes) end
   where id = p_fault;
  if not exists (select 1 from faults where unit_id = f.unit_id and status <> 'closed') then
    update units set condition = 'ok' where id = f.unit_id;
  end if;
  insert into unit_events(unit_id, site_id, event, details) values (f.unit_id, f.site_id, 'returned', jsonb_build_object('fault_id', p_fault));
end $$;

-- A failed inspection makes the unit unavailable (opens a fault automatically).
create or replace function public.after_inspection() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.result = 'fail' then
    perform _workflow_on();
    insert into faults(unit_id, site_id, description, reported_at, reported_by)
    values (new.unit_id, new.site_id, 'נמצא לא תקין בבדיקה: ' || coalesce(nullif(new.notes, ''), 'ללא פירוט'), new.inspected_at, new.recorded_by);
    update units set condition = 'faulty' where id = new.unit_id;
  end if;
  insert into unit_events(unit_id, site_id, event, details, actor)
  values (new.unit_id, new.site_id, 'inspection', jsonb_build_object('inspection_id', new.id, 'result', new.result), new.recorded_by);
  return null;
end $$;
create trigger trg_after_inspection after insert on public.inspections for each row execute function public.after_inspection();

-- Unit's unit_events for edits
create or replace function public.after_unit_edit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('binum.workflow', true) is distinct from 'on' and
     (new.location, new.ownership, new.owner_name, new.model, new.serial_number, new.notes, new.photo_path, new.next_inspection_override)
     is distinct from (old.location, old.ownership, old.owner_name, old.model, old.serial_number, old.notes, old.photo_path, old.next_inspection_override) then
    insert into unit_events(unit_id, site_id, event, details)
    values (new.id, new.site_id, 'edited', jsonb_build_object('location', new.location, 'ownership', new.ownership));
  end if;
  return null;
end $$;
create trigger trg_after_unit_edit after update on public.units for each row execute function public.after_unit_edit();

-- Approve / reject a catalog proposal
create or replace function public.review_catalog_proposal(p_type uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'אין הרשאה' using errcode = '42501'; end if;
  update equipment_types set status = case when p_approve then 'approved'::catalog_status else 'rejected'::catalog_status end
   where id = p_type and status = 'pending';
end $$;

-- ---------------------------------------------------------------------
-- Site summary for management (security_invoker: each user sees only their sites)
-- ---------------------------------------------------------------------
create or replace view public.v_site_summary with (security_invoker = true) as
select s.id as site_id, s.code, s.name, s.is_demo, s.active,
  (select count(*) from public.units u where u.site_id = s.id and u.lifecycle = 'active') as units_active,
  (select coalesce(sum(b.quantity), 0) from public.stock_balances b where b.site_id = s.id) as quantity_total,
  (select count(*) from public.v_units v where v.site_id = s.id and v.lifecycle = 'active' and not v.available) as units_unavailable,
  (select count(*) from public.v_units v where v.site_id = s.id and v.lifecycle = 'active' and v.inspection_status = 'overdue') as inspections_overdue,
  (select count(*) from public.v_units v where v.site_id = s.id and v.lifecycle = 'active' and v.inspection_status = 'due_soon') as inspections_due_soon,
  (select count(*) from public.v_units v where v.site_id = s.id and v.lifecycle = 'active'
      and v.inspection_status in ('requires_inspection','requirement_unknown','passed_next_unknown')) as inspections_missing,
  (select count(*) from public.faults f where f.site_id = s.id and f.status <> 'closed') as faults_open,
  (select max(c.submitted_at) from public.counts c where c.site_id = s.id and c.status = 'submitted') as last_count_at,
  (select count(*) from public.counts c where c.site_id = s.id and c.status = 'draft') as count_drafts,
  (select count(*) from public.count_lines l join public.counts c on c.id = l.count_id
     where c.site_id = s.id and c.status = 'submitted' and not l.adjusted and l.counted_qty is not null
       and l.counted_qty <> l.system_qty_at_submit
       and c.id = (select c2.id from public.counts c2 where c2.site_id = s.id and c2.status = 'submitted'
                   order by c2.submitted_at desc limit 1)) as count_gaps
from public.sites s;


-- ---------------------------------------------------------------------
-- Company-wide inventory per equipment type and site.
-- In-transit stock belongs to neither site: it is reported only in its own column.
-- ---------------------------------------------------------------------
create or replace view public.v_type_site_stock with (security_invoker = true) as
with unit_rows as (
  select v.equipment_type_id, v.site_id,
         count(*) filter (where v.lifecycle = 'active' and v.available)      as available_qty,
         count(*) filter (where v.lifecycle = 'active' and not v.available)  as unavailable_qty,
         0::bigint as in_transit_qty
  from public.v_units v where v.lifecycle = 'active'
  group by 1, 2
), qty_rows as (
  select b.equipment_type_id, b.site_id, sum(b.quantity)::bigint as available_qty, 0::bigint as unavailable_qty, 0::bigint as in_transit_qty
  from public.stock_balances b group by 1, 2 having sum(b.quantity) > 0
), transit_rows as (
  select l.equipment_type_id, t.to_site_id as site_id, 0::bigint, 0::bigint, sum(l.quantity)::bigint
  from public.transfer_lines l join public.transfers t on t.id = l.transfer_id
  where t.status in ('shipped','in_transit') group by 1, 2
), allrows as (
  select * from unit_rows union all select * from qty_rows union all select * from transit_rows
)
select a.equipment_type_id, et.name as type_name, et.tracking, et.unit_label, et.category_id,
       a.site_id, s.name as site_name, s.code as site_code,
       sum(a.available_qty)::int   as available_qty,
       sum(a.unavailable_qty)::int as unavailable_qty,
       sum(a.in_transit_qty)::int  as in_transit_to_site_qty,
       (sum(a.available_qty) + sum(a.unavailable_qty))::int as on_site_qty
from allrows a
join public.equipment_types et on et.id = a.equipment_type_id
join public.sites s on s.id = a.site_id
group by a.equipment_type_id, et.name, et.tracking, et.unit_label, et.category_id, a.site_id, s.name, s.code;

-- ---------------------------------------------------------------------
-- Grants (Supabase roles). RLS decides rows; workflows are functions.
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon, public;
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke execute on function public._workflow_on() from authenticated;
revoke execute on function public.apply_stock_movement(), public.audit_trigger(), public.handle_new_user(),
       public.after_inspection(), public.after_unit_edit() from authenticated;
-- no direct writes where only workflows may write
revoke insert, update, delete on public.stock_balances, public.unit_events, public.transfers, public.transfer_lines,
       public.faults, public.audit_log from authenticated;
revoke update, delete on public.inspections, public.stock_movements, public.receipts, public.documents from authenticated;

-- ---------------------------------------------------------------------
-- Storage: private buckets, access by site folder + documents table
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('docs', 'docs', false, 52428800), ('catalog', 'catalog', false, 10485760)
on conflict (id) do nothing;

-- docs/<site_id>/<...>: upload by editors/inspectors of that site
create policy docs_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'docs' and (
    public.can_edit_site(((storage.foldername(name))[1])::uuid)
    or public.can_inspect_site(((storage.foldername(name))[1])::uuid)));
-- read: anyone who can see the site folder, or the documents row (unit moved to my site)
create policy docs_select on storage.objects for select to authenticated using (
  bucket_id = 'docs' and (
    public.can_view_site(((storage.foldername(name))[1])::uuid)
    or exists (select 1 from public.documents d where d.storage_path = storage.objects.name
               and d.unit_id is not null and public.can_view_unit(d.unit_id))
    or exists (select 1 from public.units u where u.photo_path = storage.objects.name and public.can_view_unit(u.id))));

create policy catalog_select on storage.objects for select to authenticated using (bucket_id = 'catalog' and public.is_active_user());
create policy catalog_write on storage.objects for insert to authenticated with check (
  bucket_id = 'catalog' and (public.is_admin()
    or public.can_edit_site(((storage.foldername(name))[1])::uuid)));  -- proposals: catalog/<site_id>/...
create policy catalog_update on storage.objects for update to authenticated using (bucket_id = 'catalog' and public.is_admin());
create policy catalog_delete on storage.objects for delete to authenticated using (bucket_id = 'catalog' and public.is_admin());

insert into public.settings(key, value) values
  ('return_requires_pass_inspection', 'false'),
  ('count_overdue_days', '30')
on conflict do nothing;
