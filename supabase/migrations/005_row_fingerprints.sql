-- =====================================================================
-- Okumkom Data Dashboard — row fingerprints for safe re-imports
-- Run AFTER 004_agency_types.sql. Safe to run again.
-- =====================================================================
-- The stock officer keeps ONE workbook that grows every month (all months as tabs).
-- Each imported row now stores a fingerprint of its tab name + values, so when the
-- same workbook is uploaded again (under any file name), rows already imported are
-- recognised and skipped instead of being counted twice.

do $$
declare t text;
begin
  foreach t in array array[
    'bsf_batches', 'bsf_egg_collections', 'bsf_feedings', 'bsf_harvests', 'bsf_larvae_allocations',
    'bsf_frass_processing', 'bsf_waste_receipts', 'bsf_env_readings', 'bsf_sales',
    'ffaa_stock_receipts', 'ffaa_stock_issues', 'ffaa_beneficiary_counts'
  ] loop
    execute format('alter table public.%I add column if not exists row_hash text', t);
    execute format('create index if not exists %I on public.%I (row_hash) where row_hash is not null', t || '_row_hash', t);
  end loop;
end
$$;
