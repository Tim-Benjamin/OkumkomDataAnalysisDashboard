-- =====================================================================
-- Okumkom Data Dashboard — Step 2: record tables for BSF and FFAA
-- Run AFTER 001_auth_roles.sql: Dashboard > SQL Editor > New query > Run
-- Safe to run again.
-- =====================================================================
--
-- Design rules
--   * One table per kind of event (not per month). Months are a filter.
--   * Field names follow the stock officer's spreadsheets, so records map 1:1.
--   * Totals are calculated (generated columns), never typed.
--   * Every row remembers who added it, when, and where it came from
--     (typed in the app, or imported from a file + row number).
--   * Officers can add and edit. Only admins can delete, so originals are kept.
-- =====================================================================

-- ---------- Shared: audit columns are added to every record table by this helper ----------
create or replace function public.touch_record()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

-- =====================================================================
-- Reference lists
-- =====================================================================

-- Suppliers, donors, customers, agencies, schools (one list, tagged by workspace and kind)
create table if not exists public.ref_partners (
  id          uuid primary key default gen_random_uuid(),
  workspace   text not null check (workspace in ('bsf', 'ffaa')),
  kind        text not null check (kind in ('supplier', 'donor', 'customer', 'agency', 'school', 'other')),
  name        text not null check (length(trim(name)) > 0),
  phone       text,
  location    text,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid()
);
create unique index if not exists ref_partners_unique_name on public.ref_partners (workspace, kind, lower(trim(name)));

create table if not exists public.ffaa_categories (
  id        uuid primary key default gen_random_uuid(),
  name      text not null unique,
  examples  text,
  sort      int not null default 100
);

create table if not exists public.ffaa_sectors (
  id      uuid primary key default gen_random_uuid(),
  name    text not null unique,
  active  boolean not null default true,
  sort    int not null default 100
);

create table if not exists public.ffaa_programmes (
  id      uuid primary key default gen_random_uuid(),
  name    text not null unique,
  active  boolean not null default true,
  sort    int not null default 100
);

create table if not exists public.ffaa_products (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null check (length(trim(name)) > 0),
  category_id          uuid references public.ffaa_categories(id),
  default_unit         text,
  default_kg_per_unit  numeric(12,4) check (default_kg_per_unit is null or default_kg_per_unit >= 0),
  active               boolean not null default true,
  created_at           timestamptz not null default now(),
  created_by           uuid default auth.uid()
);
create unique index if not exists ffaa_products_unique_name on public.ffaa_products (lower(trim(name)));

-- =====================================================================
-- Okumkom BSF Farm (mirrors the Offinso BSF Production Tracking tabs)
-- =====================================================================

-- "Incubation" tab. A batch is created here and referenced by feeding and harvest.
create table if not exists public.bsf_batches (
  id                   uuid primary key default gen_random_uuid(),
  batch_code           text not null unique check (batch_code = upper(trim(batch_code)) and length(batch_code) > 0),
  start_date           date not null,
  egg_source           text,
  initial_weight_g     numeric(12,2) check (initial_weight_g >= 0),
  temp_c               numeric(5,2),
  humidity_pct         numeric(5,2) check (humidity_pct between 0 and 100),
  hatch_date           date check (hatch_date is null or hatch_date >= start_date),
  hatch_rate_pct       numeric(5,2) check (hatch_rate_pct between 0 and 100),
  hatch_rate_measured  boolean not null default false,  -- false = estimated
  remarks              text
);

-- "Egg Collection" tab
create table if not exists public.bsf_egg_collections (
  id              uuid primary key default gen_random_uuid(),
  collected_on    date not null,
  cage_id         text not null,
  time_collected  time,
  clutches        int check (clutches >= 0),
  weight_g        numeric(12,2) check (weight_g >= 0),
  condition       text,
  transferred_to  text,
  remarks         text
);

-- "Larvae Rearing" tab
create table if not exists public.bsf_feedings (
  id                uuid primary key default gen_random_uuid(),
  fed_on            date not null,
  tray_id           text,
  batch_id          uuid references public.bsf_batches(id),
  day_of_rearing    int check (day_of_rearing >= 0),
  feed_type         text,
  feed_qty_kg       numeric(12,2) not null check (feed_qty_kg >= 0),
  temp_c            numeric(5,2),
  humidity_pct      numeric(5,2) check (humidity_pct between 0 and 100),
  larvae_condition  text,
  est_weight_kg     numeric(12,2) check (est_weight_kg >= 0),
  remarks           text
);

-- "Harvesting" tab. Batch is REQUIRED so conversion ratios can be calculated.
create table if not exists public.bsf_harvests (
  id                uuid primary key default gen_random_uuid(),
  harvested_on      date not null,
  batch_id          uuid not null references public.bsf_batches(id),
  rearing_days      int check (rearing_days >= 0),
  larvae_kg         numeric(12,2) not null default 0 check (larvae_kg >= 0),
  frass_kg          numeric(12,2) not null default 0 check (frass_kg >= 0),
  residue_kg        numeric(12,2) not null default 0 check (residue_kg >= 0),
  larvae_quality    text,
  frass_quality     text,
  storage_location  text,
  remarks           text
);

-- New: where harvested larvae went (asked for in the job description, section 3C-8)
create table if not exists public.bsf_larvae_allocations (
  id            uuid primary key default gen_random_uuid(),
  allocated_on  date not null,
  batch_id      uuid references public.bsf_batches(id),
  destination   text not null check (destination in ('drying', 'live_sale', 'internal_use', 'other')),
  quantity_kg   numeric(12,2) not null check (quantity_kg >= 0),
  remarks       text
);

-- "Frass Processing" tab
create table if not exists public.bsf_frass_processing (
  id                uuid primary key default gen_random_uuid(),
  processed_on      date not null,
  batch_id          uuid references public.bsf_batches(id),
  raw_frass_kg      numeric(12,2) check (raw_frass_kg >= 0),
  dried_frass_kg    numeric(12,2) check (dried_frass_kg >= 0),
  moisture_pct      numeric(5,2) check (moisture_pct between 0 and 100),
  packaged_kg       numeric(12,2) check (packaged_kg >= 0),
  bags              int check (bags >= 0),
  storage_location  text,
  remarks           text
);

-- "Waste Input" tab
create table if not exists public.bsf_waste_receipts (
  id            uuid primary key default gen_random_uuid(),
  received_on   date not null,
  supplier_id   uuid references public.ref_partners(id),
  waste_type    text,
  quantity_kg   numeric(12,2) not null check (quantity_kg >= 0),
  quality       text,
  contaminants  text,
  accepted      boolean not null default true,
  payment_ghs   numeric(12,2) not null default 0 check (payment_ghs >= 0),
  remarks       text
);

-- "Environment" tab
create table if not exists public.bsf_env_readings (
  id             uuid primary key default gen_random_uuid(),
  read_on        date not null,
  read_at        time,
  area           text not null,
  temp_c         numeric(5,2),
  humidity_pct   numeric(5,2) check (humidity_pct between 0 and 100),
  ventilation    text,
  pest_observed  text,
  action_taken   text,
  recorded_by    text
);

-- Sales (Daily Summary had Sales kg and Revenue columns). Quotations are kept but never counted as sales.
create table if not exists public.bsf_sales (
  id              uuid primary key default gen_random_uuid(),
  sold_on         date not null,
  customer_id     uuid references public.ref_partners(id),
  product         text not null check (product in ('live_larvae', 'dried_larvae', 'frass', 'other')),
  quantity_kg     numeric(12,2) not null check (quantity_kg >= 0),
  unit_price_ghs  numeric(12,2) check (unit_price_ghs >= 0),
  total_ghs       numeric(14,2) generated always as (round(quantity_kg * coalesce(unit_price_ghs, 0), 2)) stored,
  invoice_no      text,
  status          text not null default 'confirmed' check (status in ('quotation', 'confirmed', 'cancelled')),
  remarks         text
);

-- =====================================================================
-- Food For All Africa
-- =====================================================================

-- DONATED and PURCHASED tabs combined into one table (receipt_type tells them apart).
create table if not exists public.ffaa_stock_receipts (
  id            uuid primary key default gen_random_uuid(),
  received_on   date not null,
  receipt_type  text not null check (receipt_type in ('donated', 'purchased')),
  partner_id    uuid references public.ref_partners(id),      -- donor or supplier
  sector_id     uuid references public.ffaa_sectors(id),
  product_id    uuid not null references public.ffaa_products(id),
  category_id   uuid references public.ffaa_categories(id),
  unit          text,                                         -- box, bottle, pack, bag, kg …
  kg_per_unit   numeric(12,4) not null check (kg_per_unit >= 0),  -- the old "UoM" column
  quantity      numeric(12,2) not null check (quantity >= 0),
  total_kg      numeric(14,3) generated always as (round(kg_per_unit * quantity, 3)) stored,
  value_ghs     numeric(14,2) check (value_ghs >= 0),         -- the old "Price Estimation"
  value_basis   text not null default 'total' check (value_basis in ('total', 'per_unit')),
  value_total_ghs numeric(14,2) generated always as (
                  case when value_basis = 'per_unit' then round(coalesce(value_ghs, 0) * quantity, 2)
                       else coalesce(value_ghs, 0) end) stored,
  expiry_date   date,
  expiry_type   text not null default 'unknown' check (expiry_type in ('expiry', 'best_before', 'unknown')),
  remarks       text
);

-- New: food going out. Needed for stock on hand.
create table if not exists public.ffaa_stock_issues (
  id                uuid primary key default gen_random_uuid(),
  issued_on         date not null,
  product_id        uuid not null references public.ffaa_products(id),
  quantity          numeric(12,2) check (quantity >= 0),
  total_kg          numeric(14,3) not null check (total_kg >= 0),
  reason            text not null default 'distribution' check (reason in ('distribution', 'spoilage', 'transfer', 'other')),
  programme_id      uuid references public.ffaa_programmes(id),
  partner_id        uuid references public.ref_partners(id),  -- agency or school receiving it
  remarks           text
);

-- Beneficiary Weekly Record: one row per programme, per channel, per week.
create table if not exists public.ffaa_beneficiary_counts (
  id            uuid primary key default gen_random_uuid(),
  week_start    date not null,
  programme_id  uuid not null references public.ffaa_programmes(id),
  channel       text not null check (channel in ('agency', 'school', 'direct')),
  partner_id    uuid references public.ref_partners(id),      -- the agency or school, if known
  people_count  int not null check (people_count >= 0),
  count_type    text not null default 'visits' check (count_type in ('visits', 'unique')),
  remarks       text
);

-- =====================================================================
-- Audit columns, triggers and security for every record table
-- =====================================================================
do $$
declare
  t text;
  ws text;
  record_tables text[] := array[
    'bsf_batches', 'bsf_egg_collections', 'bsf_feedings', 'bsf_harvests', 'bsf_larvae_allocations',
    'bsf_frass_processing', 'bsf_waste_receipts', 'bsf_env_readings', 'bsf_sales',
    'ffaa_stock_receipts', 'ffaa_stock_issues', 'ffaa_beneficiary_counts'
  ];
begin
  foreach t in array record_tables loop
    ws := split_part(t, '_', 1);  -- 'bsf' or 'ffaa'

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
    execute format('drop policy if exists "read" on public.%I', t);
    execute format('create policy "read" on public.%I for select to authenticated using (public.has_permission(%L))', t, ws || '.view');
    execute format('drop policy if exists "add" on public.%I', t);
    execute format('create policy "add" on public.%I for insert to authenticated with check (public.has_permission(%L) or public.has_permission(%L))', t, ws || '.edit', ws || '.import');
    execute format('drop policy if exists "change" on public.%I', t);
    execute format('create policy "change" on public.%I for update to authenticated using (public.has_permission(%L)) with check (public.has_permission(%L))', t, ws || '.edit', ws || '.edit');
    execute format('drop policy if exists "remove" on public.%I', t);
    execute format('create policy "remove" on public.%I for delete to authenticated using (public.is_admin())', t);
  end loop;
end
$$;

-- Indexes for the date filters used on every page
create index if not exists bsf_egg_collections_date on public.bsf_egg_collections (collected_on);
create index if not exists bsf_feedings_date        on public.bsf_feedings (fed_on);
create index if not exists bsf_harvests_date        on public.bsf_harvests (harvested_on);
create index if not exists bsf_alloc_date           on public.bsf_larvae_allocations (allocated_on);
create index if not exists bsf_frass_date           on public.bsf_frass_processing (processed_on);
create index if not exists bsf_waste_date           on public.bsf_waste_receipts (received_on);
create index if not exists bsf_env_date             on public.bsf_env_readings (read_on);
create index if not exists bsf_sales_date           on public.bsf_sales (sold_on);
create index if not exists bsf_batches_date         on public.bsf_batches (start_date);
create index if not exists ffaa_receipts_date       on public.ffaa_stock_receipts (received_on);
create index if not exists ffaa_issues_date         on public.ffaa_stock_issues (issued_on);
create index if not exists ffaa_benef_date          on public.ffaa_beneficiary_counts (week_start);

-- ---------- Security for reference lists ----------
alter table public.ref_partners     enable row level security;
alter table public.ffaa_categories  enable row level security;
alter table public.ffaa_sectors     enable row level security;
alter table public.ffaa_programmes  enable row level security;
alter table public.ffaa_products    enable row level security;

drop policy if exists "read" on public.ref_partners;
create policy "read" on public.ref_partners for select to authenticated
  using (public.has_permission(workspace || '.view'));
drop policy if exists "add" on public.ref_partners;
create policy "add" on public.ref_partners for insert to authenticated
  with check (public.has_permission(workspace || '.edit') or public.has_permission(workspace || '.import'));
drop policy if exists "change" on public.ref_partners;
create policy "change" on public.ref_partners for update to authenticated
  using (public.has_permission(workspace || '.edit')) with check (public.has_permission(workspace || '.edit'));
drop policy if exists "remove" on public.ref_partners;
create policy "remove" on public.ref_partners for delete to authenticated using (public.is_admin());

do $$
declare t text;
begin
  foreach t in array array['ffaa_categories', 'ffaa_sectors', 'ffaa_programmes', 'ffaa_products'] loop
    execute format('drop policy if exists "read" on public.%I', t);
    execute format($f$create policy "read" on public.%I for select to authenticated using (public.has_permission('ffaa.view'))$f$, t);
    execute format('drop policy if exists "add" on public.%I', t);
    execute format($f$create policy "add" on public.%I for insert to authenticated with check (public.has_permission('ffaa.edit') or public.has_permission('ffaa.import'))$f$, t);
    execute format('drop policy if exists "change" on public.%I', t);
    execute format($f$create policy "change" on public.%I for update to authenticated using (public.has_permission('ffaa.edit')) with check (public.has_permission('ffaa.edit'))$f$, t);
    execute format('drop policy if exists "remove" on public.%I', t);
    execute format('create policy "remove" on public.%I for delete to authenticated using (public.is_admin())', t);
  end loop;
end
$$;

-- =====================================================================
-- Starting lists, taken from the FFAA workbooks (PRODUCT CATEGORIES tab,
-- dashboard sector list, and the Beneficiary Weekly Record programmes)
-- =====================================================================
insert into public.ffaa_categories (name, examples, sort) values
  ('Dairy Products', 'Cheese, yogurt, ice cream, milk, drinkable yogurt (not plant-based drinks)', 1),
  ('Fats & Oils', 'Cooking oil', 2),
  ('Fruits & Vegetables', 'Fruits, vegetables, roots, tubers, salads', 3),
  ('Confectionery', 'Sweets, chocolate', 4),
  ('Grains', 'Rice, maize, fonio, wheat, beans, barley', 5),
  ('Pasta', 'Spaghetti, macaroni, penne', 6),
  ('Cereals/Cereal Products', 'Breakfast cereals, infant cereals, granola bars, pancake mix', 7),
  ('Bakery', 'Bread, cakes, cookies', 8),
  ('Proteins', 'Meat, fish, eggs and their products', 9),
  ('Sweeteners (inc honey & sugar)', 'Honey, sugar', 10),
  ('Sauces', 'Sauces, condiments, seasonings, salt', 11),
  ('Foodstuffs', 'Baby formula, nutrition supplement drinks', 12),
  ('Beverages', 'Juices, sodas, coffee, tea, non-dairy drinks (not water)', 13),
  ('Water', 'Water', 14),
  ('Ready-to-eat savories', 'Crackers, chips', 15),
  ('Prepared Food', 'Ready-to-eat meals, soups', 16),
  ('Personal Care', 'Toiletries, soap, shampoo, feminine care', 17),
  ('Home Care', 'Cleaning products, detergents', 18),
  ('Non-Food', 'Toys, books, pet food', 19),
  ('Other', 'Anything that does not fit the other categories', 20)
on conflict (name) do nothing;

insert into public.ffaa_sectors (name, sort) values
  ('Agriculture', 1),
  ('Processing / Manufacturing', 2),
  ('Distribution', 3),
  ('Retail/Wholesale/Markets', 4),
  ('Food Service', 5),
  ('Food Drives', 6),
  ('Hospitality', 7),
  ('Other', 99)
on conflict (name) do nothing;

insert into public.ffaa_programmes (name, sort) values
  ('LunchBox School Feeding', 1),
  ('Hot Meals Program', 2),
  ('MINIP Program', 3),
  ('Vocational Training', 4),
  ('School Caterers Training', 5),
  ('Emergency Relief Service', 6),
  ('Monthly Food Box Program', 7),
  ('Monthly Food Bag Program', 8),
  ('Beneficiary Agency Allocation', 9),
  ('Food Procurement Assistance Program', 10),
  ('COVID-19 Intervention', 11),
  ('GIZ Food4Ghana Frontline', 12),
  ('School Breakfast Project', 13)
on conflict (name) do nothing;
