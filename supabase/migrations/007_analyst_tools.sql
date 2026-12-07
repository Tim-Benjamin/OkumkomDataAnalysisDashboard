-- =====================================================================
-- Okumkom Data Dashboard — Step 7: tools for the data analyst
-- Run AFTER 006_data_quality.sql: Dashboard > SQL Editor > New query > Run
-- Safe to run again.
-- =====================================================================
--   1. name_aliases   other spellings of a supplier, product or batch, so imports match them
--   2. merge_names()  merge a duplicate into the name you keep (admins only)
--   3. audit_log      edit history: who added, changed or deleted which record, and the old values
--   4. targets        monthly targets for the Overview
--   5. report_notes   the analyst's comments on the monthly management report
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Other spellings
-- ---------------------------------------------------------------------
create table if not exists public.name_aliases (
  id          uuid primary key default gen_random_uuid(),
  list        text not null check (list in ('partner', 'product', 'batch')),
  target_id   uuid not null,
  alias       text not null check (length(trim(alias)) > 0),
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid()
);
create unique index if not exists name_aliases_unique on public.name_aliases (list, lower(regexp_replace(trim(alias), '\s+', ' ', 'g')));
create index if not exists name_aliases_target on public.name_aliases (target_id);

alter table public.name_aliases enable row level security;
drop policy if exists "read" on public.name_aliases;
create policy "read" on public.name_aliases for select to authenticated
  using (public.has_permission('bsf.view') or public.has_permission('ffaa.view'));
drop policy if exists "add" on public.name_aliases;
create policy "add" on public.name_aliases for insert to authenticated with check (public.is_admin());
drop policy if exists "remove" on public.name_aliases;
create policy "remove" on public.name_aliases for delete to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------
-- 2. Merge a duplicate name into the one you keep
--    Every record that used the duplicate is moved to the kept name,
--    the duplicate's spelling is saved as an alias, then the duplicate is deleted.
-- ---------------------------------------------------------------------
create or replace function public.merge_names(p_list text, p_keep uuid, p_drop uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  moved      bigint := 0;
  n          bigint;
  drop_name  text;
  keep_name  text;
  keep_ws    text;
  drop_ws    text;
  keep_row   bsf_batches;
  drop_row   bsf_batches;
begin
  if not public.is_admin() then
    raise exception 'Only admins can merge names.';
  end if;
  if p_keep is null or p_drop is null or p_keep = p_drop then
    raise exception 'Pick two different names.';
  end if;

  if p_list = 'partner' then
    select name, workspace into keep_name, keep_ws from ref_partners where id = p_keep;
    select name, workspace into drop_name, drop_ws from ref_partners where id = p_drop;
    if keep_name is null or drop_name is null then raise exception 'Name not found.'; end if;
    if keep_ws <> drop_ws then raise exception 'Both names must be in the same workspace.'; end if;
    update bsf_waste_receipts       set supplier_id = p_keep where supplier_id = p_drop; get diagnostics n = row_count; moved := moved + n;
    update bsf_sales                set customer_id = p_keep where customer_id = p_drop; get diagnostics n = row_count; moved := moved + n;
    update ffaa_stock_receipts      set partner_id  = p_keep where partner_id  = p_drop; get diagnostics n = row_count; moved := moved + n;
    update ffaa_stock_issues        set partner_id  = p_keep where partner_id  = p_drop; get diagnostics n = row_count; moved := moved + n;
    update ffaa_beneficiary_counts  set partner_id  = p_keep where partner_id  = p_drop; get diagnostics n = row_count; moved := moved + n;
    update ref_partners k set
      phone    = coalesce(k.phone, d.phone),
      location = coalesce(k.location, d.location),
      sub_type = coalesce(k.sub_type, d.sub_type)
    from ref_partners d where k.id = p_keep and d.id = p_drop;

  elsif p_list = 'product' then
    select name into keep_name from ffaa_products where id = p_keep;
    select name into drop_name from ffaa_products where id = p_drop;
    if keep_name is null or drop_name is null then raise exception 'Product not found.'; end if;
    update ffaa_stock_receipts set product_id = p_keep where product_id = p_drop; get diagnostics n = row_count; moved := moved + n;
    update ffaa_stock_issues   set product_id = p_keep where product_id = p_drop; get diagnostics n = row_count; moved := moved + n;
    update ffaa_products k set
      category_id         = coalesce(k.category_id, d.category_id),
      default_unit        = coalesce(k.default_unit, d.default_unit),
      default_kg_per_unit = coalesce(k.default_kg_per_unit, d.default_kg_per_unit)
    from ffaa_products d where k.id = p_keep and d.id = p_drop;

  elsif p_list = 'batch' then
    select * into keep_row from bsf_batches where id = p_keep;
    select * into drop_row from bsf_batches where id = p_drop;
    if keep_row.id is null or drop_row.id is null then raise exception 'Batch not found.'; end if;
    keep_name := keep_row.batch_code;
    drop_name := drop_row.batch_code;
    update bsf_feedings           set batch_id = p_keep where batch_id = p_drop; get diagnostics n = row_count; moved := moved + n;
    update bsf_harvests           set batch_id = p_keep where batch_id = p_drop; get diagnostics n = row_count; moved := moved + n;
    update bsf_larvae_allocations set batch_id = p_keep where batch_id = p_drop; get diagnostics n = row_count; moved := moved + n;
    update bsf_frass_processing   set batch_id = p_keep where batch_id = p_drop; get diagnostics n = row_count; moved := moved + n;
    -- Fill the kept batch's empty details from the duplicate. A placeholder (made by an import
    -- with only an ID) takes the duplicate's start date and source as well.
    update bsf_batches k set
      start_date          = case when k.source_file like '% › referenced batch' and drop_row.source_file not like '% › referenced batch' then drop_row.start_date else k.start_date end,
      egg_source          = coalesce(k.egg_source, drop_row.egg_source),
      initial_weight_g    = coalesce(k.initial_weight_g, drop_row.initial_weight_g),
      temp_c              = coalesce(k.temp_c, drop_row.temp_c),
      humidity_pct        = coalesce(k.humidity_pct, drop_row.humidity_pct),
      hatch_date          = coalesce(k.hatch_date, drop_row.hatch_date),
      hatch_rate_pct      = coalesce(k.hatch_rate_pct, drop_row.hatch_rate_pct),
      hatch_rate_measured = k.hatch_rate_measured or drop_row.hatch_rate_measured,
      remarks             = concat_ws(' · ',
                              case when k.source_file like '% › referenced batch' then drop_row.remarks else coalesce(k.remarks, drop_row.remarks) end,
                              'Merged with ' || drop_row.batch_code),
      source_file         = case when k.source_file like '% › referenced batch' then coalesce(drop_row.source_file, k.source_file) else k.source_file end,
      source_row          = case when k.source_file like '% › referenced batch' then coalesce(drop_row.source_row, k.source_row) else k.source_row end
    where k.id = p_keep;
  else
    raise exception 'Unknown list %', p_list;
  end if;

  -- Spellings that pointed at the duplicate now point at the kept name; the duplicate's own spelling is added.
  update name_aliases set target_id = p_keep where list = p_list and target_id = p_drop;
  insert into name_aliases (list, target_id, alias)
  values (p_list, p_keep, drop_name)
  on conflict (list, lower(regexp_replace(trim(alias), '\s+', ' ', 'g'))) do update set target_id = excluded.target_id;

  if p_list = 'partner' then delete from ref_partners where id = p_drop;
  elsif p_list = 'product' then delete from ffaa_products where id = p_drop;
  else delete from bsf_batches where id = p_drop;
  end if;

  return jsonb_build_object('kept', keep_name, 'merged', drop_name, 'records_moved', moved);
end;
$$;
revoke all on function public.merge_names(text, uuid, uuid) from public, anon;
grant execute on function public.merge_names(text, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Edit history
--    Written only by the trigger below, so nobody can edit or delete history.
--    Inserts: who and when (imports add many rows, so values are not copied).
--    Updates: only the fields that changed, old and new.
--    Deletes: the whole record as it was, so it can be put back.
-- ---------------------------------------------------------------------
create table if not exists public.audit_log (
  id                bigserial primary key,
  at                timestamptz not null default now(),
  workspace         text,
  table_name        text not null,
  record_id         uuid,
  action            text not null check (action in ('insert', 'update', 'delete')),
  changed_by        uuid default auth.uid(),
  changed_by_email  text default (auth.jwt() ->> 'email'),
  source            text,
  old_values        jsonb,
  new_values        jsonb
);
create index if not exists audit_log_at on public.audit_log (at desc);
create index if not exists audit_log_record on public.audit_log (record_id);

alter table public.audit_log enable row level security;
drop policy if exists "read" on public.audit_log;
create policy "read" on public.audit_log for select to authenticated
  using (public.is_admin() or public.has_permission('quality.edit'));

create or replace function public.log_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  o     jsonb;
  nw    jsonb;
  k     text;
  oldv  jsonb := '{}';
  newv  jsonb := '{}';
  ws    text;
  skip  text[] := array['updated_at', 'updated_by', 'created_at', 'created_by', 'created_by_email'];
begin
  if tg_op in ('UPDATE', 'DELETE') then o := to_jsonb(old); end if;
  if tg_op in ('UPDATE', 'INSERT') then nw := to_jsonb(new); end if;

  ws := case
    when tg_table_name like 'bsf\_%' then 'bsf'
    when tg_table_name like 'ffaa\_%' then 'ffaa'
    else coalesce(nw ->> 'workspace', o ->> 'workspace')
  end;

  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(nw) loop
      if k = any (skip) then continue; end if;
      if (o -> k) is distinct from (nw -> k) then
        oldv := oldv || jsonb_build_object(k, o -> k);
        newv := newv || jsonb_build_object(k, nw -> k);
      end if;
    end loop;
    if newv = '{}' then return null; end if;
    insert into audit_log (workspace, table_name, record_id, action, source, old_values, new_values)
    values (ws, tg_table_name, (nw ->> 'id')::uuid, 'update', nw ->> 'source', oldv, newv);
  elsif tg_op = 'INSERT' then
    insert into audit_log (workspace, table_name, record_id, action, source)
    values (ws, tg_table_name, (nw ->> 'id')::uuid, 'insert', nw ->> 'source');
  else
    insert into audit_log (workspace, table_name, record_id, action, source, old_values)
    values (ws, tg_table_name, (o ->> 'id')::uuid, 'delete', o ->> 'source', o);
  end if;
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'bsf_batches', 'bsf_egg_collections', 'bsf_feedings', 'bsf_harvests', 'bsf_larvae_allocations',
    'bsf_frass_processing', 'bsf_waste_receipts', 'bsf_env_readings', 'bsf_sales',
    'ffaa_stock_receipts', 'ffaa_stock_issues', 'ffaa_beneficiary_counts',
    'ref_partners', 'ffaa_products', 'dq_discrepancies'
  ] loop
    execute format('drop trigger if exists %I on public.%I', t || '_history', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.log_change()', t || '_history', t);
  end loop;
end
$$;

-- ---------------------------------------------------------------------
-- 4. Monthly targets. month = '*' means "every month" (the default);
--    a target for one month, e.g. '2026-12', overrides it.
-- ---------------------------------------------------------------------
create table if not exists public.targets (
  id          uuid primary key default gen_random_uuid(),
  workspace   text not null check (workspace in ('bsf', 'ffaa')),
  metric      text not null,
  month       text not null default '*' check (month = '*' or month ~ '^\d{4}-\d{2}$'),
  value       numeric(14,2) not null check (value >= 0),
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid(),
  unique (workspace, metric, month)
);
alter table public.targets enable row level security;
drop policy if exists "read" on public.targets;
create policy "read" on public.targets for select to authenticated using (public.has_permission(workspace || '.view'));
drop policy if exists "add" on public.targets;
create policy "add" on public.targets for insert to authenticated with check (public.has_permission('quality.edit'));
drop policy if exists "change" on public.targets;
create policy "change" on public.targets for update to authenticated using (public.has_permission('quality.edit')) with check (public.has_permission('quality.edit'));
drop policy if exists "remove" on public.targets;
create policy "remove" on public.targets for delete to authenticated using (public.has_permission('quality.edit'));

-- ---------------------------------------------------------------------
-- 5. Comments on the monthly management report
-- ---------------------------------------------------------------------
create table if not exists public.report_notes (
  id          uuid primary key default gen_random_uuid(),
  month       text not null check (month ~ '^\d{4}-\d{2}$'),
  section     text not null default 'summary',
  body        text not null default '',
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid(),
  updated_by_email text default (auth.jwt() ->> 'email'),
  unique (month, section)
);
alter table public.report_notes enable row level security;
drop policy if exists "read" on public.report_notes;
create policy "read" on public.report_notes for select to authenticated
  using (public.has_permission('bsf.view') or public.has_permission('ffaa.view'));
drop policy if exists "add" on public.report_notes;
create policy "add" on public.report_notes for insert to authenticated with check (public.has_permission('quality.edit'));
drop policy if exists "change" on public.report_notes;
create policy "change" on public.report_notes for update to authenticated using (public.has_permission('quality.edit')) with check (public.has_permission('quality.edit'));

-- ---------------------------------------------------------------------
-- 6. Hardening (Supabase security advisor)
--    Trigger functions are only run by their triggers; nobody needs to call them through the API.
--    (Postgres checks EXECUTE when a trigger is created, not when it fires, so the triggers keep working.)
-- ---------------------------------------------------------------------
revoke execute on function public.log_change() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.guard_profile_update() from public, anon, authenticated;
alter function public.touch_updated_at() set search_path = public;
alter function public.guard_role_change() set search_path = public;
alter function public.touch_record() set search_path = public;
