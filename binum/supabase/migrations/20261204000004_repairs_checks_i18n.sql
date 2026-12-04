-- =====================================================================
-- Repair dates, routine site checks (configurable frequency), translations
-- =====================================================================

-- ---------- repair date -------------------------------------------------
alter table public.faults add column repaired_at date;

drop function public.update_fault(uuid, fault_status, text, text);
create or replace function public.update_fault(p_fault uuid, p_status fault_status, p_responsible text, p_repair_notes text,
                                               p_repaired_at date default null) returns void
language plpgsql security definer set search_path = public as $$
declare f faults;
begin
  select * into f from faults where id = p_fault for update;
  if f.id is null or not public.can_edit_site(f.site_id) then raise exception 'אין הרשאה' using errcode = '42501'; end if;
  if p_status = 'closed' then raise exception 'סגירה והחזרה לשימוש נעשות בפעולת "אישור החזרה לשימוש"'; end if;
  if f.status = 'closed' then raise exception 'התקלה סגורה'; end if;
  if p_repaired_at is not null and p_repaired_at < f.reported_at then raise exception 'תאריך התיקון לפני תאריך התקלה'; end if;
  perform _workflow_on();
  update faults set status = p_status, responsible = coalesce(p_responsible, responsible),
                    repair_notes = coalesce(p_repair_notes, repair_notes),
                    repaired_at = case when p_status = 'repaired'
                                       then coalesce(p_repaired_at, repaired_at, (now() at time zone 'Asia/Jerusalem')::date)
                                       else coalesce(p_repaired_at, repaired_at) end
   where id = p_fault;
  if p_status in ('in_progress', 'repaired') then
    update units set condition = 'in_repair' where id = f.unit_id and condition = 'faulty';
  end if;
end $$;

drop function public.approve_return_to_service(uuid, text);
create or replace function public.approve_return_to_service(p_fault uuid, p_notes text, p_repaired_at date default null) returns void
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
  if coalesce(p_repaired_at, f.repaired_at) is null then raise exception 'יש להזין תאריך תיקון'; end if;
  if coalesce(p_repaired_at, f.repaired_at) < f.reported_at then raise exception 'תאריך התיקון לפני תאריך התקלה'; end if;
  select coalesce((select (value)::boolean from settings where key = 'return_requires_pass_inspection'), false) into v_need_pass;
  if v_need_pass and not exists (select 1 from inspections i where i.unit_id = f.unit_id
                                   and i.result = 'pass' and i.created_at > f.created_at) then
    raise exception 'כללי החברה דורשים בדיקה תקינה לאחר התיקון לפני החזרה לשימוש';
  end if;
  perform _workflow_on();
  update faults set status = 'closed', closed_at = now(), closed_by = auth.uid(),
                    repaired_at = coalesce(p_repaired_at, repaired_at),
                    repair_notes = case when coalesce(trim(p_notes), '') = '' then repair_notes
                                        else trim(both from repair_notes || E'\n' || p_notes) end
   where id = p_fault;
  if not exists (select 1 from faults where unit_id = f.unit_id and status <> 'closed') then
    update units set condition = 'ok' where id = f.unit_id;
  end if;
  insert into unit_events(unit_id, site_id, event, details)
  values (f.unit_id, f.site_id, 'returned', jsonb_build_object('fault_id', p_fault, 'repaired_at', coalesce(p_repaired_at, f.repaired_at)));
end $$;
grant execute on function public.update_fault(uuid, fault_status, text, text, date), public.approve_return_to_service(uuid, text, date) to authenticated;

-- ---------- routine site checks ("בדיקה שוטפת") ------------------------
-- A quick round by site staff: each item is marked OK / not OK, or left "not checked" (NULL).
-- How often it is due is a company setting (routine_check_days), not a legal rule built into the app.
create table public.site_checks (
  id              uuid primary key default gen_random_uuid(),
  site_id         uuid not null references public.sites(id),
  status          count_status not null default 'draft',
  check_date      date not null default (now() at time zone 'Asia/Jerusalem')::date,
  checked_by      uuid not null default auth.uid() references public.profiles(id),
  checked_by_name text not null default '',
  notes           text not null default '',
  created_at      timestamptz not null default now(),
  submitted_at    timestamptz
);
create index on public.site_checks(site_id, status);

create table public.site_check_items (
  id                bigint generated always as identity primary key,
  check_id          uuid not null references public.site_checks(id) on delete cascade,
  unit_id           uuid references public.units(id),
  equipment_type_id uuid not null references public.equipment_types(id),
  result            text check (result in ('ok', 'not_ok')),   -- NULL = not checked
  note              text not null default ''
);
create unique index site_check_items_unit on public.site_check_items(check_id, unit_id) where unit_id is not null;
create unique index site_check_items_type on public.site_check_items(check_id, equipment_type_id) where unit_id is null;
create index on public.site_check_items(unit_id);

alter table public.site_checks enable row level security;
alter table public.site_check_items enable row level security;

create or replace function public.can_check_site(p_site uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_edit_site(p_site) or public.can_inspect_site(p_site)
$$;

create policy site_checks_select on public.site_checks for select using (public.can_view_site(site_id));
create policy site_checks_insert on public.site_checks for insert with check (public.can_check_site(site_id) and status = 'draft' and checked_by = auth.uid());
create policy site_checks_update on public.site_checks for update using (public.can_check_site(site_id) and status = 'draft')
  with check (public.can_check_site(site_id) and status = 'draft');
create policy site_checks_delete on public.site_checks for delete using (public.can_check_site(site_id) and status = 'draft');

create policy site_check_items_select on public.site_check_items for select using (
  exists (select 1 from site_checks c where c.id = check_id and public.can_view_site(c.site_id))
  or (unit_id is not null and public.can_view_unit(unit_id)));
create policy site_check_items_write on public.site_check_items for all using (
  exists (select 1 from site_checks c where c.id = check_id and c.status = 'draft' and public.can_check_site(c.site_id)))
  with check (exists (select 1 from site_checks c where c.id = check_id and c.status = 'draft' and public.can_check_site(c.site_id))
              and (unit_id is null or exists (select 1 from site_checks c join units u on u.id = unit_id
                                              where c.id = check_id and u.site_id = c.site_id)));

create trigger trg_audit after insert or update or delete on public.site_checks for each row execute function public.audit_trigger();

-- Submit: items marked "not OK" open a fault and make the unit unavailable.
create or replace function public.submit_site_check(p_check uuid, p_checked_by_name text) returns int
language plpgsql security definer set search_path = public as $$
declare c site_checks; i site_check_items; v_faults int := 0;
begin
  select * into c from site_checks where id = p_check for update;
  if c.id is null or not public.can_check_site(c.site_id) then raise exception 'אין הרשאה' using errcode = '42501'; end if;
  if c.status <> 'draft' then raise exception 'הבדיקה כבר הוגשה'; end if;
  if coalesce(trim(p_checked_by_name), '') = '' then raise exception 'יש לציין את שם הבודק'; end if;
  perform _workflow_on();
  for i in select * from site_check_items where check_id = p_check and unit_id is not null and result = 'not_ok' loop
    if exists (select 1 from units where id = i.unit_id and site_id = c.site_id and lifecycle = 'active') then
      insert into faults(unit_id, site_id, description, reported_at, reported_by)
      values (i.unit_id, c.site_id, 'נמצא לא תקין בבדיקה שוטפת' || case when i.note <> '' then ': ' || i.note else '' end,
              c.check_date, auth.uid());
      update units set condition = 'faulty' where id = i.unit_id;
      insert into unit_events(unit_id, site_id, event, details)
      values (i.unit_id, c.site_id, 'fault', jsonb_build_object('site_check_id', p_check));
      v_faults := v_faults + 1;
    end if;
  end loop;
  update site_checks set status = 'submitted', submitted_at = now(), checked_by_name = p_checked_by_name where id = p_check;
  return v_faults;
end $$;
grant execute on function public.submit_site_check(uuid, text), public.can_check_site(uuid) to authenticated;
grant select, insert, update, delete on public.site_checks, public.site_check_items to authenticated;

insert into public.settings(key, value) values ('routine_check_days', '7') on conflict do nothing;

-- ---------- unit view: last repair + last routine check ----------------
create or replace view public.v_units with (security_invoker = true) as
with last_insp as (
  select distinct on (unit_id) unit_id, id as inspection_id, inspected_at, result, inspector_name, inspector_role, next_due
  from public.inspections order by unit_id, inspected_at desc, created_at desc
), last_check as (
  select distinct on (i.unit_id) i.unit_id, c.check_date, i.result, c.checked_by_name
  from public.site_check_items i join public.site_checks c on c.id = i.check_id
  where c.status = 'submitted' and i.unit_id is not null and i.result is not null
  order by i.unit_id, c.check_date desc, c.submitted_at desc
), routine as (
  select coalesce((select (value)::int from public.settings where key = 'routine_check_days'), 7) as days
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
       (select count(*) from public.faults f where f.unit_id = u.id and f.status <> 'closed') as open_faults,
       -- new columns (appended)
       (select max(f.repaired_at) from public.faults f where f.unit_id = u.id) as last_repair_at,
       lc.check_date as last_check_at,
       lc.result as last_check_result,
       lc.checked_by_name as last_check_by,
       case
         when lc.check_date is null then 'never'
         when lc.check_date > (now() at time zone 'Asia/Jerusalem')::date - (select days from routine) then 'checked'
         else 'overdue'
       end as routine_status
from public.units u
join public.equipment_types t on t.id = u.equipment_type_id
left join public.inspection_rules r on r.equipment_type_id = t.id and r.active
left join last_insp li on li.unit_id = u.id
left join last_check lc on lc.unit_id = u.id;

-- ---------- translations ----------------------------------------------
alter table public.equipment_types add column name_i18n jsonb not null default '{}';
alter table public.categories add column name_i18n jsonb not null default '{}';
update public.categories set name_i18n = '{"en": "Drilling, demolition & cutting", "ar": "الحفر والهدم والقص", "ru": "Сверление, демонтаж и резка"}'::jsonb where name = 'קידוח, הריסה וחיתוך';
update public.categories set name_i18n = '{"en": "Concrete, plaster & tiling", "ar": "الخرسانة والقصارة والتبليط", "ru": "Бетон, штукатурка и плитка"}'::jsonb where name = 'בטון, טיח וריצוף';
update public.categories set name_i18n = '{"en": "Pumping, cleaning & utilities", "ar": "الضخ والتنظيف والبنية التحتية", "ru": "Насосы, уборка и инфраструктура"}'::jsonb where name = 'שאיבה, ניקיון ותשתיות';
update public.categories set name_i18n = '{"en": "Measuring & hand tools", "ar": "أدوات القياس والأدوات اليدوية", "ru": "Измерения и ручной инструмент"}'::jsonb where name = 'מדידה וכלים ידניים';
update public.categories set name_i18n = '{"en": "Handling, access & safety", "ar": "النقل والوصول والسلامة", "ru": "Транспортировка, доступ и безопасность"}'::jsonb where name = 'שינוע, גישה ובטיחות';
update public.equipment_types set name_i18n = '{"en": "Demolition hammer 5 kg", "ar": "مطرقة هدم 5 كغ", "ru": "Отбойный молоток 5 кг"}'::jsonb where catalog_no = 1;
update public.equipment_types set name_i18n = '{"en": "Demolition hammer 10 kg", "ar": "مطرقة هدم 10 كغ", "ru": "Отбойный молоток 10 кг"}'::jsonb where catalog_no = 2;
update public.equipment_types set name_i18n = '{"en": "Cordless rotary hammer", "ar": "مطرقة دوارة لاسلكية", "ru": "Аккумуляторный перфоратор"}'::jsonb where catalog_no = 3;
update public.equipment_types set name_i18n = '{"en": "Corded rotary hammer", "ar": "مطرقة دوارة كهربائية", "ru": "Сетевой перфоратор"}'::jsonb where catalog_no = 4;
update public.equipment_types set name_i18n = '{"en": "Angle grinder 9\"", "ar": "صاروخ جلخ 9 إنش", "ru": "Угловая шлифмашина 9\""}'::jsonb where catalog_no = 5;
update public.equipment_types set name_i18n = '{"en": "Angle grinder 4.5\"", "ar": "صاروخ جلخ 4.5 إنش", "ru": "Угловая шлифмашина 4,5\""}'::jsonb where catalog_no = 6;
update public.equipment_types set name_i18n = '{"en": "Circular saw", "ar": "منشار دائري للخشب", "ru": "Циркулярная пила"}'::jsonb where catalog_no = 7;
update public.equipment_types set name_i18n = '{"en": "Jigsaw", "ar": "منشار أركت (جيكسو)", "ru": "Электролобзик"}'::jsonb where catalog_no = 8;
update public.equipment_types set name_i18n = '{"en": "Die grinder", "ar": "جلاخة مستقيمة", "ru": "Прямая шлифмашина"}'::jsonb where catalog_no = 9;
update public.equipment_types set name_i18n = '{"en": "Diamond core drill with stand", "ar": "مثقاب ماسي مع حامل", "ru": "Установка алмазного бурения со стойкой"}'::jsonb where catalog_no = 10;
update public.equipment_types set name_i18n = '{"en": "Paint and mortar mixer", "ar": "خلاط دهان وملاط", "ru": "Миксер для краски и раствора"}'::jsonb where catalog_no = 11;
update public.equipment_types set name_i18n = '{"en": "Concrete vibrator", "ar": "هزاز خرسانة", "ru": "Глубинный вибратор для бетона"}'::jsonb where catalog_no = 12;
update public.equipment_types set name_i18n = '{"en": "Concrete bucket", "ar": "قادوس خرسانة", "ru": "Бадья для бетона"}'::jsonb where catalog_no = 13;
update public.equipment_types set name_i18n = '{"en": "Concrete mixer", "ar": "خلاطة باطون", "ru": "Бетономешалка"}'::jsonb where catalog_no = 14;
update public.equipment_types set name_i18n = '{"en": "Floor polishing machine", "ar": "ماكينة جلي أرضيات", "ru": "Полировальная машина для пола"}'::jsonb where catalog_no = 15;
update public.equipment_types set name_i18n = '{"en": "Manual tile cutter", "ar": "قطاعة سيراميك يدوية", "ru": "Ручной плиткорез"}'::jsonb where catalog_no = 16;
update public.equipment_types set name_i18n = '{"en": "Wet tile saw", "ar": "منشار سيراميك مائي", "ru": "Плиткорез с водяным охлаждением"}'::jsonb where catalog_no = 17;
update public.equipment_types set name_i18n = '{"en": "Plate compactor", "ar": "مدحلة صفيحة هزازة", "ru": "Виброплита"}'::jsonb where catalog_no = 18;
update public.equipment_types set name_i18n = '{"en": "Plastering trowel", "ar": "مالج قصارة", "ru": "Штукатурная кельма"}'::jsonb where catalog_no = 19;
update public.equipment_types set name_i18n = '{"en": "Caulking gun", "ar": "مسدس سيليكون", "ru": "Пистолет для герметика"}'::jsonb where catalog_no = 20;
update public.equipment_types set name_i18n = '{"en": "Small drainage pump", "ar": "مضخة تصريف صغيرة", "ru": "Дренажный насос, малый"}'::jsonb where catalog_no = 21;
update public.equipment_types set name_i18n = '{"en": "Large drainage pump", "ar": "مضخة تصريف كبيرة", "ru": "Дренажный насос, большой"}'::jsonb where catalog_no = 22;
update public.equipment_types set name_i18n = '{"en": "Blower", "ar": "منفاخ", "ru": "Воздуходувка"}'::jsonb where catalog_no = 23;
update public.equipment_types set name_i18n = '{"en": "Industrial vacuum cleaner", "ar": "مكنسة كهربائية صناعية", "ru": "Промышленный пылесос"}'::jsonb where catalog_no = 24;
update public.equipment_types set name_i18n = '{"en": "Pressure washer", "ar": "ماكينة غسيل بالضغط", "ru": "Мойка высокого давления"}'::jsonb where catalog_no = 25;
update public.equipment_types set name_i18n = '{"en": "Air compressor", "ar": "كمبروسر هواء", "ru": "Компрессор"}'::jsonb where catalog_no = 26;
update public.equipment_types set name_i18n = '{"en": "Portable generator", "ar": "مولد كهرباء متنقل", "ru": "Переносной генератор"}'::jsonb where catalog_no = 27;
update public.equipment_types set name_i18n = '{"en": "Extension cable reel", "ar": "بكرة كابل تمديد", "ru": "Удлинитель на катушке"}'::jsonb where catalog_no = 28;
update public.equipment_types set name_i18n = '{"en": "Work light", "ar": "كشاف عمل", "ru": "Рабочий прожектор"}'::jsonb where catalog_no = 29;
update public.equipment_types set name_i18n = '{"en": "Drill driver", "ar": "مفك كهربائي (دريل)", "ru": "Дрель-шуруповёрт"}'::jsonb where catalog_no = 30;
update public.equipment_types set name_i18n = '{"en": "Impact driver", "ar": "مفك صدمي", "ru": "Ударный шуруповёрт"}'::jsonb where catalog_no = 31;
update public.equipment_types set name_i18n = '{"en": "Laser level", "ar": "ميزان ليزر", "ru": "Лазерный уровень"}'::jsonb where catalog_no = 32;
update public.equipment_types set name_i18n = '{"en": "Laser distance meter", "ar": "جهاز قياس مسافة بالليزر", "ru": "Лазерный дальномер"}'::jsonb where catalog_no = 33;
update public.equipment_types set name_i18n = '{"en": "Aluminium spirit level", "ar": "ميزان ماء ألمنيوم", "ru": "Алюминиевый уровень"}'::jsonb where catalog_no = 34;
update public.equipment_types set name_i18n = '{"en": "Tape measure", "ar": "شريط قياس", "ru": "Рулетка"}'::jsonb where catalog_no = 35;
update public.equipment_types set name_i18n = '{"en": "Bricklayer''s hammer", "ar": "مطرقة بنّاء", "ru": "Молоток каменщика"}'::jsonb where catalog_no = 36;
update public.equipment_types set name_i18n = '{"en": "Pipe wrench", "ar": "مفتاح مواسير", "ru": "Трубный ключ"}'::jsonb where catalog_no = 37;
update public.equipment_types set name_i18n = '{"en": "Aviation snips", "ar": "مقص صاج", "ru": "Ножницы по металлу"}'::jsonb where catalog_no = 38;
update public.equipment_types set name_i18n = '{"en": "Wrecking bar", "ar": "عتلة فك", "ru": "Лом-гвоздодёр"}'::jsonb where catalog_no = 39;
update public.equipment_types set name_i18n = '{"en": "Wheelbarrow", "ar": "عربة يد", "ru": "Тачка"}'::jsonb where catalog_no = 40;
update public.equipment_types set name_i18n = '{"en": "Pallet jack", "ar": "رافعة منصات يدوية", "ru": "Гидравлическая тележка"}'::jsonb where catalog_no = 41;
update public.equipment_types set name_i18n = '{"en": "Aluminium ladder", "ar": "سلم ألمنيوم", "ru": "Алюминиевая лестница"}'::jsonb where catalog_no = 42;
update public.equipment_types set name_i18n = '{"en": "Mobile scaffold tower", "ar": "برج سقالة متنقل", "ru": "Передвижная вышка-тура"}'::jsonb where catalog_no = 43;
update public.equipment_types set name_i18n = '{"en": "Safety harness", "ar": "حزام أمان للجسم", "ru": "Страховочная привязь"}'::jsonb where catalog_no = 44;
update public.equipment_types set name_i18n = '{"en": "Safety helmet", "ar": "خوذة أمان", "ru": "Защитная каска"}'::jsonb where catalog_no = 45;
update public.equipment_types set name_i18n = '{"en": "Safety glasses", "ar": "نظارات واقية", "ru": "Защитные очки"}'::jsonb where catalog_no = 46;
update public.equipment_types set name_i18n = '{"en": "Ear defenders", "ar": "واقيات أذن", "ru": "Защитные наушники"}'::jsonb where catalog_no = 47;
update public.equipment_types set name_i18n = '{"en": "First aid kit", "ar": "حقيبة إسعافات أولية", "ru": "Аптечка первой помощи"}'::jsonb where catalog_no = 48;
update public.equipment_types set name_i18n = '{"en": "Waste skip (approx. 2 m³)", "ar": "حاوية نفايات (نحو 2 م³)", "ru": "Контейнер для мусора (около 2 м³)"}'::jsonb where catalog_no = 49;
