-- =====================================================================
-- Okumkom Data Dashboard — Step 3: import history
-- Run AFTER 002_records.sql. Safe to run again.
-- =====================================================================
-- Every spreadsheet import leaves one row here: who imported which file,
-- for which month, and how many rows were saved or skipped.
-- Each imported record also keeps source_file + source_row (added in step 2),
-- so any number can be traced back to its cell in the original file.

create table if not exists public.import_runs (
  id                uuid primary key default gen_random_uuid(),
  workspace         text not null check (workspace in ('bsf', 'ffaa')),
  kind              text not null,                 -- bsf_monthly, ffaa_inventory, ffaa_beneficiary
  file_name         text not null,
  month             text,                          -- 'YYYY-MM' the user said the file covers
  sheets            text[] not null default '{}',
  rows_found        int not null default 0,
  rows_imported     int not null default 0,
  rows_skipped      int not null default 0,
  rows_failed       int not null default 0,
  names_created     jsonb not null default '[]',   -- new suppliers, products, batches … created by the import
  summary           jsonb not null default '{}',   -- rows imported per record type
  created_at        timestamptz not null default now(),
  created_by        uuid default auth.uid(),
  created_by_email  text default (auth.jwt() ->> 'email')
);

create index if not exists import_runs_ws_date on public.import_runs (workspace, created_at desc);

-- Fast duplicate check: "was this file + row already imported?"
do $$
declare t text;
begin
  foreach t in array array[
    'bsf_batches', 'bsf_egg_collections', 'bsf_feedings', 'bsf_harvests', 'bsf_larvae_allocations',
    'bsf_frass_processing', 'bsf_waste_receipts', 'bsf_env_readings', 'bsf_sales',
    'ffaa_stock_receipts', 'ffaa_stock_issues', 'ffaa_beneficiary_counts'
  ] loop
    execute format('create index if not exists %I on public.%I (source_file, source_row) where source_file is not null', t || '_source', t);
  end loop;
end
$$;

alter table public.import_runs enable row level security;

drop policy if exists "read" on public.import_runs;
create policy "read" on public.import_runs for select to authenticated
  using (public.has_permission(workspace || '.view'));

drop policy if exists "add" on public.import_runs;
create policy "add" on public.import_runs for insert to authenticated
  with check (public.has_permission(workspace || '.import'));

drop policy if exists "remove" on public.import_runs;
create policy "remove" on public.import_runs for delete to authenticated
  using (public.is_admin());
