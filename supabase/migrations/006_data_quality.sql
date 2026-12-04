-- =====================================================================
-- Okumkom Data Dashboard — Step 5: data quality
-- Run AFTER 005_row_fingerprints.sql. Safe to run again.
-- =====================================================================
--   dq_discrepancies   the Data Quality and Discrepancy Register (job offer, section 5C)
--   dq_data_sources    the data-source register (Month 1 deliverable)
--   dq_kpi_entries     the 20 monthly KPIs (job offer, section 4)
--
-- New permission key: quality.edit  = manage the data-source register and the KPI tracker.
-- Anyone who can EDIT a workspace can log and update discrepancies for it.
-- =====================================================================

create table if not exists public.dq_discrepancies (
  id                     uuid primary key default gen_random_uuid(),
  identified_on          date not null,
  workspace              text not null check (workspace in ('bsf', 'ffaa')),
  dataset                text not null,                -- dataset or system affected
  description            text not null,
  likely_cause           text,
  responsible            text,                         -- team or person for follow-up
  follow_up_due          date,                         -- 2 working days after identified_on (KPI 12)
  follow_up_assigned_on  date,                         -- when a follow-up action was assigned or recommended
  corrective_action      text,
  status                 text not null default 'open'
                         check (status in ('open', 'in_progress', 'awaiting_approval', 'resolved')),
  resolved_on            date,
  remarks                text,
  constraint resolved_has_date check (status <> 'resolved' or resolved_on is not null)
);

create table if not exists public.dq_data_sources (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  workspace      text not null check (workspace in ('bsf', 'ffaa')),
  origin         text,            -- system, site or document it comes from
  responsible    text,            -- who submits it
  frequency      text,
  format         text,
  access_status  text not null default 'requested' check (access_status in ('requested', 'approved', 'not_available')),
  last_received  date,
  remarks        text
);
create unique index if not exists dq_data_sources_name on public.dq_data_sources (workspace, lower(name));

create table if not exists public.dq_kpi_entries (
  id          uuid primary key default gen_random_uuid(),
  month       text not null check (month ~ '^\d{4}-\d{2}$'),
  kpi_no      int not null check (kpi_no between 1 and 20),
  actual      numeric(12,2),
  evidence    text,
  remarks     text,
  unique (month, kpi_no)
);

-- Audit columns, same as the record tables
do $$
declare t text;
begin
  foreach t in array array['dq_discrepancies', 'dq_data_sources', 'dq_kpi_entries'] loop
    execute format('alter table public.%I add column if not exists created_at timestamptz not null default now()', t);
    execute format('alter table public.%I add column if not exists created_by uuid default auth.uid()', t);
    execute format($f$alter table public.%I add column if not exists created_by_email text default (auth.jwt() ->> 'email')$f$, t);
    execute format('alter table public.%I add column if not exists updated_at timestamptz not null default now()', t);
    execute format('alter table public.%I add column if not exists updated_by uuid', t);
    execute format($f$alter table public.%I add column if not exists source text not null default 'manual' check (source in ('manual', 'import'))$f$, t);
    execute format('alter table public.%I add column if not exists source_file text', t);
    execute format('alter table public.%I add column if not exists source_row int', t);
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.touch_record()', t || '_touch', t);
    execute format('alter table public.%I enable row level security', t);
  end loop;
end
$$;

create index if not exists dq_discrepancies_date on public.dq_discrepancies (identified_on);
create index if not exists dq_discrepancies_status on public.dq_discrepancies (status);

-- Discrepancies: see with the workspace's view permission; log/update with its edit permission.
drop policy if exists "read" on public.dq_discrepancies;
create policy "read" on public.dq_discrepancies for select to authenticated using (public.has_permission(workspace || '.view'));
drop policy if exists "add" on public.dq_discrepancies;
create policy "add" on public.dq_discrepancies for insert to authenticated
  with check (public.has_permission(workspace || '.edit') or public.has_permission('quality.edit'));
drop policy if exists "change" on public.dq_discrepancies;
create policy "change" on public.dq_discrepancies for update to authenticated
  using (public.has_permission(workspace || '.edit') or public.has_permission('quality.edit'))
  with check (public.has_permission(workspace || '.edit') or public.has_permission('quality.edit'));
drop policy if exists "remove" on public.dq_discrepancies;
create policy "remove" on public.dq_discrepancies for delete to authenticated using (public.is_admin());

-- Data sources: see with the workspace's view permission; manage with quality.edit.
drop policy if exists "read" on public.dq_data_sources;
create policy "read" on public.dq_data_sources for select to authenticated using (public.has_permission(workspace || '.view'));
drop policy if exists "add" on public.dq_data_sources;
create policy "add" on public.dq_data_sources for insert to authenticated with check (public.has_permission('quality.edit'));
drop policy if exists "change" on public.dq_data_sources;
create policy "change" on public.dq_data_sources for update to authenticated
  using (public.has_permission('quality.edit')) with check (public.has_permission('quality.edit'));
drop policy if exists "remove" on public.dq_data_sources;
create policy "remove" on public.dq_data_sources for delete to authenticated using (public.is_admin());

-- KPI tracker: the analyst's own performance record; quality.edit (and admins) only.
drop policy if exists "read" on public.dq_kpi_entries;
create policy "read" on public.dq_kpi_entries for select to authenticated using (public.has_permission('quality.edit'));
drop policy if exists "add" on public.dq_kpi_entries;
create policy "add" on public.dq_kpi_entries for insert to authenticated with check (public.has_permission('quality.edit'));
drop policy if exists "change" on public.dq_kpi_entries;
create policy "change" on public.dq_kpi_entries for update to authenticated
  using (public.has_permission('quality.edit')) with check (public.has_permission('quality.edit'));
drop policy if exists "remove" on public.dq_kpi_entries;
create policy "remove" on public.dq_kpi_entries for delete to authenticated using (public.is_admin());

-- The data sources known so far (from the November 2026 review). Edit them in the app.
insert into public.dq_data_sources (name, workspace, origin, responsible, frequency, format, access_status, remarks) values
  ('Offinso BSF Production Tracking (monthly workbook)', 'bsf', 'Okumkom BSF farm, Offinso', 'Stock Data Officer', 'Monthly', 'Excel workbook (Google Drive)', 'approved',
   '7 log tabs imported: Egg Collection, Incubation, Larvae Rearing, Harvesting, Frass Processing, Waste Input, Environment. Summary tabs are recalculated by the app.'),
  ('Okumkom BSF 12-Month Dashboard', 'bsf', 'Spintex office', 'Stock Data Officer', 'Monthly', 'Excel workbook (Google Drive)', 'approved',
   'Legacy monthly totals for Jan to Oct 2026, typed by hand. Not imported; replaced by the app''s reports.'),
  ('FFAA inventory workbook (DONATED / PURCHASED tabs)', 'ffaa', 'FFAA warehouse', 'Stock Data Officer', 'Monthly', 'Excel workbook (Google Drive)', 'approved',
   'One workbook that grows every month. Import the month that just ended; replace a past month if rows were edited.'),
  ('FFAA Beneficiary Weekly Record', 'ffaa', 'FFAA programmes', 'Stock Data Officer', 'Weekly', 'Excel workbook (Google Drive)', 'approved',
   'People served per programme per week (agency, school, direct). Counts are visits, not unique people.'),
  ('FFAA food going out (distributions, spoilage)', 'ffaa', 'FFAA warehouse', 'Stock Data Officer', 'Per delivery', 'App form', 'requested',
   'Not recorded anywhere yet. Needed for stock on hand.'),
  ('BioDigital BSF Farm application database', 'bsf', 'phpMyAdmin (MySQL)', 'Software developer', 'Live', 'Database (read-only access)', 'approved',
   'Read-only access granted. Data structures still to be mapped.')
on conflict do nothing;

-- Starting entries: discrepancies found in the 30 November 2026 review of the spreadsheets.
-- Added only once (skipped if the register already has entries). Assign each one in the app.
insert into public.dq_discrepancies (identified_on, workspace, dataset, description, likely_cause, follow_up_due, status)
select * from (values
  (date '2026-11-30', 'bsf', 'Offinso BSF Production Tracking, October: Daily Summary',
   'Feed used in the Daily Summary is 680 kg, but the Larvae Rearing log adds up to 630 kg. Larvae harvested: 74.5 kg in the summary vs 74.3 kg in the log.',
   'Summary rows are typed by hand instead of calculated from the logs', date '2026-12-02', 'open'),
  (date '2026-11-30', 'bsf', 'Offinso BSF Production Tracking, November: Monthly Summary',
   'Monthly Summary shows 0 for everything although the logs have data (waste 782.7 kg, larvae 25.7 kg, frass 61.3 kg).',
   'Daily Summary not filled in, so the Monthly Summary links to empty cells', date '2026-12-02', 'open'),
  (date '2026-11-30', 'bsf', 'Offinso BSF Production Tracking, November: dates',
   'Dates typed as text in several formats: "14/08/26" (an August date in the November file), "14-20/11/26" (a range), "16/11" (no year), "14-20/11/27" (wrong year).',
   'Free-text date entry', date '2026-12-02', 'open'),
  (date '2026-11-30', 'bsf', 'Offinso BSF Production Tracking: Harvesting',
   'Most harvest rows have no batch ID, so larvae cannot be traced to a batch and its feed; conversion per batch is not possible.',
   'Batch ID not required in the sheet', date '2026-12-02', 'open'),
  (date '2026-11-30', 'bsf', 'Okumkom BSF 12-Month Dashboard',
   'Dashboard Overview rows 8 and 15 type "Good" over the input (input says "Pale"/"Okay"); hatch rate and price per kg are summed instead of averaged; monthly averages divide by 12 with only 10 months of data; October clutches = 286 (egg grams copied), log shows 462.',
   'Hand-typed and mis-copied cells and formulas', date '2026-12-02', 'open'),
  (date '2026-11-30', 'ffaa', 'FFAA inventory: JULY_PURCHASED total',
   'Total formula SUM(H4:H100) skips rows 2 and 3, so July purchases are understated by GHS 140 (655, not 515).',
   'Formula range starts at the wrong row', date '2026-12-02', 'open'),
  (date '2026-11-30', 'ffaa', 'FFAA inventory: DEC_DASHBOARD and JAN_DASHBOARD',
   'DEC_DASHBOARD J4 divides by I11 and N4:N6 by M11:M13 (empty cells); JAN_DASHBOARD T3 uses S5 instead of S3. Will show wrong % or #DIV/0! once December has data.',
   'Wrong row references', date '2026-12-02', 'open'),
  (date '2026-11-30', 'ffaa', 'FFAA inventory: expiry dates',
   '160 donated lines have an expiry/best-before date earlier than the date received (Aug 44, Nov 36, Mar 17).',
   'Either expired food accepted, or the column means best-before; policy to confirm', date '2026-12-02', 'open'),
  (date '2026-11-30', 'ffaa', 'FFAA Beneficiary Weekly Record: end-of-year report',
   'People served differs between the monthly tabs (sum of weeks, 47,186 Jan to Nov) and the year-end table (28,857). Year-end "kilos distributed" equals kilos received.',
   'Visits vs unique people not defined; no record of food going out', date '2026-12-02', 'open'),
  (date '2026-11-30', 'ffaa', 'FFAA inventory: October rows',
   'Price estimations were added to 14 of the 17 October rows after the first copy was shared. Any October figures reported before then are understated.',
   'Rows edited after the month was reported', date '2026-12-02', 'open')
) as v(identified_on, workspace, dataset, description, likely_cause, follow_up_due, status)
where not exists (select 1 from public.dq_discrepancies);
