-- =====================================================================
-- Okumkom Data Dashboard — take back an import
-- Supabase Dashboard > SQL Editor > New query > paste > Run
-- Safe to run again.
-- =====================================================================
-- Removes records that were IMPORTED from one file. Records typed into the
-- app are never touched. Use the file name exactly as it appears in
-- Import > Recent imports (e.g. 'FFAA inventory OCTOBER 2026.xlsx').
--
-- Optionally limit it to a date range, e.g. to remove only the 2025 rows
-- that came in with a file, and keep the rest.
--
-- Batches are removed last, and only if no other record still uses them.
-- Names created by the import (suppliers, products …) are kept: they are
-- harmless and may already be used by other records.
--
-- HOW TO USE (scroll to the bottom):
--   1. Run the whole file once. It creates the helper and shows nothing.
--   2. Preview:  select * from public.undo_import('FILE NAME.xlsx');
--   3. Remove:   select * from public.undo_import('FILE NAME.xlsx', p_dry_run => false);
-- =====================================================================

create or replace function public.undo_import(
  p_file    text,
  p_from    date    default null,   -- first date to remove (inclusive); null = no limit
  p_to      date    default null,   -- last date to remove (inclusive); null = no limit
  p_dry_run boolean default true    -- true = only count, false = really delete
)
returns table (table_name text, rows_affected bigint, note text)
language plpgsql
set search_path = public
as $$
declare
  t       record;
  n       bigint;
  prefix  text;
  whole   boolean := p_from is null and p_to is null;
  cond    text;
begin
  if coalesce(trim(p_file), '') = '' then
    raise exception 'Put the file name in, e.g. select * from public.undo_import(''FFAA inventory OCTOBER 2026.xlsx'');';
  end if;
  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception 'p_from (%) is after p_to (%).', p_from, p_to;
  end if;

  -- Imported rows store source_file as '<file name> › <tab name>'.
  prefix := p_file || ' › ';

  -- Children first, batches last (feedings, harvests, allocations and frass point at batches).
  for t in
    select * from (values
      (1,  'bsf_harvests',            'harvested_on'),
      (2,  'bsf_feedings',            'fed_on'),
      (3,  'bsf_larvae_allocations',  'allocated_on'),
      (4,  'bsf_frass_processing',    'processed_on'),
      (5,  'bsf_egg_collections',     'collected_on'),
      (6,  'bsf_waste_receipts',      'received_on'),
      (7,  'bsf_env_readings',        'read_on'),
      (8,  'bsf_sales',               'sold_on'),
      (9,  'ffaa_stock_receipts',     'received_on'),
      (10, 'ffaa_stock_issues',       'issued_on'),
      (11, 'ffaa_beneficiary_counts', 'week_start'),
      (12, 'bsf_batches',             'start_date')
    ) v(ord, tbl, dcol)
    order by ord
  loop
    cond := format(
      'source = ''import'' and left(source_file, %s) = %L and (%L::date is null or %I >= %L::date) and (%L::date is null or %I <= %L::date)',
      length(prefix), prefix, p_from, t.dcol, p_from, p_to, t.dcol, p_to
    );

    if t.tbl = 'bsf_batches' then
      -- Keep batches still used by any record that is not being removed.
      cond := cond || ' and not exists (select 1 from bsf_feedings x where x.batch_id = bsf_batches.id)'
                   || ' and not exists (select 1 from bsf_harvests x where x.batch_id = bsf_batches.id)'
                   || ' and not exists (select 1 from bsf_larvae_allocations x where x.batch_id = bsf_batches.id)'
                   || ' and not exists (select 1 from bsf_frass_processing x where x.batch_id = bsf_batches.id)';
    end if;

    if p_dry_run then
      execute format('select count(*) from public.%I where %s', t.tbl, cond) into n;
    else
      execute format('with d as (delete from public.%I where %s returning 1) select count(*) from d', t.tbl, cond) into n;
    end if;

    if n > 0 then
      table_name := t.tbl;
      rows_affected := n;
      note := case
        when t.tbl = 'bsf_batches' and p_dry_run then 'batches not used by other records (preview counts records above as still there)'
        when p_dry_run then 'would be removed'
        else 'removed'
      end;
      return next;
    end if;
  end loop;

  -- A whole-file undo also clears the file from Import > Recent imports.
  if whole then
    if p_dry_run then
      select count(*) into n from import_runs where file_name = p_file;
    else
      with d as (delete from import_runs where file_name = p_file returning 1) select count(*) into n from d;
    end if;
    if n > 0 then
      table_name := 'import_runs';
      rows_affected := n;
      note := case when p_dry_run then 'import history entries that would be removed' else 'import history entries removed' end;
      return next;
    end if;
  else
    table_name := 'import_runs';
    rows_affected := 0;
    note := 'date range given, so the import history entry is kept';
    return next;
  end if;

  if p_dry_run then
    table_name := '— preview only —';
    rows_affected := null;
    note := 'Nothing was deleted. Run again with p_dry_run => false to remove.';
    return next;
  end if;
end;
$$;

-- Only for the SQL Editor: the app and signed-in users cannot call it.
revoke all on function public.undo_import(text, date, date, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Examples (remove the leading -- from the line you want, then Run)
-- ---------------------------------------------------------------------
-- Preview a whole file:
--   select * from public.undo_import('FFAA inventory OCTOBER 2026.xlsx');
--
-- Remove a whole file, then import it again in the app:
--   select * from public.undo_import('FFAA inventory OCTOBER 2026.xlsx', p_dry_run => false);
--
-- Remove only the 2025 rows that came in with a file, keep the rest:
--   select * from public.undo_import('December inventory reports.xlsx', p_to => '2025-12-31', p_dry_run => false);
