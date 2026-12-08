-- =====================================================================
-- Okumkom Data Dashboard — clear a month before importing it again
-- Run AFTER 007_analyst_tools.sql: Dashboard > SQL Editor > New query > Run
-- Safe to run again.
-- =====================================================================
-- clear_month() removes one workspace's records for one month, so the latest
-- version of a workbook can be imported cleanly. Used by Import > Clear a month.
--
--   * Admins only.
--   * Imported records only, unless p_include_manual is true.
--   * Optionally only some record types (p_types), e.g. '{feedings,harvests}'.
--   * All or nothing: either every record is removed or none is.
--   * p_dry_run (the default) does the whole removal and then undoes it,
--     so the preview counts are exactly what a real run would remove.
--   * Batches (by start date) are removed last, and only if no remaining
--     record (feeding, harvest, allocation, frass) still points at them.
--   * Every removed record is in Edit history and can be restored there.
-- =====================================================================

create or replace function public.clear_month(
  p_workspace       text,
  p_month           text,                 -- 'YYYY-MM'
  p_types           text[]  default null, -- record type keys; null = all of the workspace
  p_include_manual  boolean default false,
  p_dry_run         boolean default true
)
returns table (type_key text, removed bigint, kept bigint, note text)
language plpgsql
security definer
set search_path = public
as $$
declare
  t        record;
  d_from   date;
  d_to     date;
  n        bigint;
  k        bigint;
  b        bigint;
  res_key  text[]   := '{}';
  res_rem  bigint[] := '{}';
  res_kept bigint[] := '{}';
  res_note text[]   := '{}';
  i        int;
  cond     text;
  src      text;
begin
  if not public.is_admin() then
    raise exception 'Only admins can clear a month.';
  end if;
  if p_workspace not in ('bsf', 'ffaa') then
    raise exception 'Unknown workspace %', p_workspace;
  end if;
  if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Month must look like 2026-11.';
  end if;
  d_from := (p_month || '-01')::date;
  d_to   := (d_from + interval '1 month')::date;
  src    := case when p_include_manual then 'true' else 'source = ''import''' end;

  begin
    -- Children first, batches last (feedings, harvests, allocations and frass point at batches).
    for t in
      select * from (values
        ('bsf',  1,  'harvests',    'bsf_harvests',            'harvested_on'),
        ('bsf',  2,  'feedings',    'bsf_feedings',            'fed_on'),
        ('bsf',  3,  'allocations', 'bsf_larvae_allocations',  'allocated_on'),
        ('bsf',  4,  'frass',       'bsf_frass_processing',    'processed_on'),
        ('bsf',  5,  'eggs',        'bsf_egg_collections',     'collected_on'),
        ('bsf',  6,  'waste',       'bsf_waste_receipts',      'received_on'),
        ('bsf',  7,  'env',         'bsf_env_readings',        'read_on'),
        ('bsf',  8,  'sales',       'bsf_sales',               'sold_on'),
        ('bsf',  9,  'batches',     'bsf_batches',             'start_date'),
        ('ffaa', 1,  'receipts',    'ffaa_stock_receipts',     'received_on'),
        ('ffaa', 2,  'issues',      'ffaa_stock_issues',       'issued_on'),
        ('ffaa', 3,  'people',      'ffaa_beneficiary_counts', 'week_start')
      ) v(ws, ord, key, tbl, dcol)
      where ws = p_workspace and (p_types is null or key = any (p_types))
      order by ord
    loop
      cond := format('%I >= %L::date and %I < %L::date', t.dcol, d_from, t.dcol, d_to);

      -- Records in the month that stay because they were typed into the app.
      execute format('select count(*) from public.%I where %s and not (%s)', t.tbl, cond, src) into k;

      if t.tbl = 'bsf_batches' then
        execute format(
          'with d as (delete from public.bsf_batches b where %s and %s'
          || ' and not exists (select 1 from bsf_feedings x where x.batch_id = b.id)'
          || ' and not exists (select 1 from bsf_harvests x where x.batch_id = b.id)'
          || ' and not exists (select 1 from bsf_larvae_allocations x where x.batch_id = b.id)'
          || ' and not exists (select 1 from bsf_frass_processing x where x.batch_id = b.id)'
          || ' returning 1) select count(*) from d', cond, src) into n;
        -- Batches of this month left behind because other records still use them.
        execute format('select count(*) from public.bsf_batches where %s and %s', cond, src) into b;
        res_key  := res_key  || t.key;
        res_rem  := res_rem  || n;
        res_kept := res_kept || (k + b);
        res_note := res_note || case
          when b > 0 then b || ' batch(es) kept: records that are not being removed still use them'
          when k > 0 then 'typed-in batches kept'
          else null end;
      else
        execute format('with d as (delete from public.%I where %s and %s returning 1) select count(*) from d', t.tbl, cond, src) into n;
        res_key  := res_key  || t.key;
        res_rem  := res_rem  || n;
        res_kept := res_kept || k;
        res_note := res_note || case when k > 0 then 'typed-in records kept' else null end;
      end if;
    end loop;

    if p_dry_run then
      raise exception using errcode = 'P0001', message = 'clear_month_preview';
    end if;
  exception
    when raise_exception then
      if sqlerrm <> 'clear_month_preview' then raise; end if;
      -- Preview: everything above has been rolled back; the counts are kept.
  end;

  for i in 1 .. coalesce(array_length(res_key, 1), 0) loop
    type_key := res_key[i];
    removed  := res_rem[i];
    kept     := res_kept[i];
    note     := res_note[i];
    return next;
  end loop;
end;
$$;

revoke all on function public.clear_month(text, text, text[], boolean, boolean) from public, anon;
grant execute on function public.clear_month(text, text, text[], boolean, boolean) to authenticated;
