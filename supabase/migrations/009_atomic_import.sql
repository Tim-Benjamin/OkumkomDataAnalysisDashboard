-- =====================================================================
-- Okumkom Data Dashboard — imports that save completely or not at all
-- Run AFTER 008_clear_month.sql: Dashboard > SQL Editor > New query > Run
-- Safe to run again.
-- =====================================================================
-- Before this, an import was many separate saves from the browser: a dropped
-- connection or one bad row could leave a month half-imported, and Replace
-- deleted the old records before the new ones were safely in.
--
-- run_import() takes the whole import plan in one call and saves it in one
-- transaction: Replace deletions, new names, batches, records and the
-- import_runs entry. If any row fails, NOTHING is saved and the failing rows
-- are returned so they can be fixed (or left out) and the import tried again.
--
-- It runs with the caller's own permissions (security invoker): the same
-- row-level security as before decides who may import, replace and create names.
-- =====================================================================

-- Which table and date column each record type uses (the only tables an import may touch).
create or replace function public.import_table(p_workspace text, p_type text, out tbl text, out dcol text)
language sql immutable
as $$
  select v.tbl, v.dcol from (values
    ('bsf',  'batches',     'bsf_batches',             'start_date'),
    ('bsf',  'eggs',        'bsf_egg_collections',     'collected_on'),
    ('bsf',  'feedings',    'bsf_feedings',            'fed_on'),
    ('bsf',  'harvests',    'bsf_harvests',            'harvested_on'),
    ('bsf',  'allocations', 'bsf_larvae_allocations',  'allocated_on'),
    ('bsf',  'frass',       'bsf_frass_processing',    'processed_on'),
    ('bsf',  'waste',       'bsf_waste_receipts',      'received_on'),
    ('bsf',  'env',         'bsf_env_readings',        'read_on'),
    ('bsf',  'sales',       'bsf_sales',               'sold_on'),
    ('ffaa', 'receipts',    'ffaa_stock_receipts',     'received_on'),
    ('ffaa', 'issues',      'ffaa_stock_issues',       'issued_on'),
    ('ffaa', 'people',      'ffaa_beneficiary_counts', 'week_start')
  ) v(ws, key, tbl, dcol)
  where v.ws = p_workspace and v.key = p_type
$$;

-- Replace "new:<key>" placeholders in a payload with the ids created earlier in the same import.
create or replace function public.import_resolve(p_payload jsonb, p_ids jsonb)
returns jsonb language sql immutable
as $$
  select coalesce(jsonb_object_agg(k,
           case when jsonb_typeof(v) = 'string' and (v #>> '{}') like 'new:%'
                then coalesce(p_ids -> substr(v #>> '{}', 5), 'null'::jsonb)
                else v end), '{}'::jsonb)
  from jsonb_each(p_payload) e(k, v)
$$;

-- The payload keys that are real, writable columns of the table, as a column list.
create or replace function public.import_cols(p_table text, p_keys text[])
returns text language sql stable
as $$
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum)
  from pg_attribute a
  where a.attrelid = ('public.' || quote_ident(p_table))::regclass
    and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
    and a.attname = any (p_keys)
$$;

create or replace function public.import_insert(p_table text, p_payload jsonb)
returns uuid language plpgsql
as $$
declare cols text; new_id uuid;
begin
  cols := public.import_cols(p_table, array(select jsonb_object_keys(p_payload)));
  execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) returning id',
                 p_table, cols, cols, p_table)
    using p_payload into new_id;
  return new_id;
end;
$$;

create or replace function public.import_update(p_table text, p_id uuid, p_payload jsonb)
returns void language plpgsql
as $$
declare cols text; n int;
begin
  cols := public.import_cols(p_table, array(select jsonb_object_keys(p_payload) except select 'id'));
  if cols is null then return; end if;
  execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where id = $2',
                 p_table, cols, cols, p_table)
    using p_payload, p_id;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'The saved batch to update was not found, or you may not change it.'; end if;
end;
$$;

-- p_plan:
-- { workspace, kind, file_name, month, sheets[], rows_found, rows_skipped,
--   replace:      [{ type, month }],                         imported records of these months are removed first
--   names:        [{ key, table, group, name, payload }],    new suppliers, products, programmes …
--   batches:      [{ ref, mode: insert|fill|update, key, id, payload }],
--   placeholders: [{ key, name, payload }],                  batches only mentioned (made if not saved above)
--   records:      [{ ref, type, payload }] }
-- Payload values "new:<key>" are replaced by the id made for that key.
-- Returns { ok, imported, summary, created, replaced, failed: [{ ref, reason }] }.
create or replace function public.run_import(p_plan jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  ws        text := p_plan ->> 'workspace';
  ids       jsonb := '{}';
  failed    jsonb := '[]';
  created   jsonb := '[]';
  summary   jsonb := '{}';
  replaced  bigint := 0;
  imported  bigint := 0;
  x         jsonb;
  t         record;
  d_from    date;
  new_id    uuid;
  n         bigint;
  payloads  jsonb;
  cols      text;
  name_tables constant text[] := array['ref_partners', 'ffaa_products', 'ffaa_programmes'];
begin
  if ws is null or ws not in ('bsf', 'ffaa') then
    raise exception 'Unknown workspace %', ws;
  end if;

  begin
    -- 1. Replace: remove the imported records of the chosen months. Batches are updated, never removed here.
    for x in select * from jsonb_array_elements(coalesce(p_plan -> 'replace', '[]')) loop
      select * into t from public.import_table(ws, x ->> 'type');
      if t.tbl is null then raise exception 'Unknown record type %', x ->> 'type'; end if;
      continue when x ->> 'type' = 'batches';
      if coalesce(x ->> 'month', '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Bad month %', x ->> 'month'; end if;
      d_from := ((x ->> 'month') || '-01')::date;
      execute format('with d as (delete from public.%I where source = ''import'' and %I >= $1 and %I < $2 returning 1) select count(*) from d',
                     t.tbl, t.dcol, t.dcol)
        using d_from, (d_from + interval '1 month')::date into n;
      replaced := replaced + n;
    end loop;

    -- 2. New names. A failure here stops the import (with its own message).
    for x in select * from jsonb_array_elements(coalesce(p_plan -> 'names', '[]')) loop
      if not (x ->> 'table' = any (name_tables)) then raise exception 'Names cannot be added to %', x ->> 'table'; end if;
      begin
        new_id := public.import_insert(x ->> 'table', x -> 'payload');
      exception when others then
        raise exception 'Could not add % "%": %', lower(coalesce(x ->> 'group', 'name')), x ->> 'name', sqlerrm;
      end;
      ids := ids || jsonb_build_object(x ->> 'key', new_id);
      created := created || jsonb_build_object('group', x ->> 'group', 'name', x ->> 'name');
    end loop;

    -- 3. Batches from the Incubation tab: new ones, placeholders to fill in, saved ones to update.
    for x in select * from jsonb_array_elements(coalesce(p_plan -> 'batches', '[]')) loop
      begin
        if x ->> 'mode' = 'insert' then
          new_id := public.import_insert('bsf_batches', public.import_resolve(x -> 'payload', ids));
          ids := ids || jsonb_build_object(x ->> 'key', new_id);
          summary := jsonb_set(summary, '{batches}', to_jsonb(coalesce((summary ->> 'batches')::int, 0) + 1));
        else
          perform public.import_update('bsf_batches', (x ->> 'id')::uuid, public.import_resolve(x -> 'payload', ids) - 'batch_code');
          summary := jsonb_set(summary, array[case when x ->> 'mode' = 'fill' then 'batches_filled' else 'batches_updated' end],
                               to_jsonb(coalesce((summary ->> case when x ->> 'mode' = 'fill' then 'batches_filled' else 'batches_updated' end)::int, 0) + 1));
        end if;
      exception when others then
        failed := failed || jsonb_build_object('ref', x -> 'ref', 'reason', sqlerrm);
      end;
    end loop;

    -- 4. Batches only mentioned (e.g. in Harvesting) and not saved yet: create them with just their ID.
    for x in select * from jsonb_array_elements(coalesce(p_plan -> 'placeholders', '[]')) loop
      continue when ids ? (x ->> 'key');
      begin
        new_id := public.import_insert('bsf_batches', x -> 'payload');
      exception when others then
        raise exception 'Could not create batch %: %', x ->> 'name', sqlerrm;
      end;
      ids := ids || jsonb_build_object(x ->> 'key', new_id);
      created := created || jsonb_build_object('group', 'Batches', 'name', x ->> 'name');
    end loop;

    -- 5. Records, one table at a time: all rows in one statement; if that fails, row by row to find the bad ones.
    for t in
      select r ->> 'type' as type_key, (public.import_table(ws, r ->> 'type')).tbl as tbl,
             jsonb_agg(r order by ord) as rows
      from jsonb_array_elements(coalesce(p_plan -> 'records', '[]')) with ordinality a(r, ord)
      group by 1, 2
    loop
      if t.tbl is null or t.type_key = 'batches' then raise exception 'Unknown record type %', t.type_key; end if;
      select jsonb_agg(public.import_resolve(r -> 'payload', ids)) into payloads from jsonb_array_elements(t.rows) r;
      cols := public.import_cols(t.tbl, array(select distinct jsonb_object_keys(p) from jsonb_array_elements(payloads) p));
      begin
        execute format('insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1)', t.tbl, cols, cols, t.tbl)
          using payloads;
        get diagnostics n = row_count;
      exception when others then
        n := 0;
        for x in select * from jsonb_array_elements(t.rows) loop
          begin
            perform public.import_insert(t.tbl, public.import_resolve(x -> 'payload', ids));
            n := n + 1;
          exception when others then
            failed := failed || jsonb_build_object('ref', x -> 'ref', 'reason', sqlerrm);
          end;
        end loop;
      end;
      summary := summary || jsonb_build_object(t.type_key, n);
    end loop;

    if jsonb_array_length(failed) > 0 then
      raise exception using errcode = 'P0001', message = 'run_import_failed_rows';
    end if;

    select coalesce(sum(value::bigint), 0) into imported from jsonb_each_text(summary);

    insert into public.import_runs (workspace, kind, file_name, month, sheets, rows_found, rows_imported, rows_skipped, rows_failed, names_created, summary)
    values (ws, p_plan ->> 'kind', p_plan ->> 'file_name', p_plan ->> 'month',
            array(select jsonb_array_elements_text(coalesce(p_plan -> 'sheets', '[]'))),
            coalesce((p_plan ->> 'rows_found')::int, 0), imported, coalesce((p_plan ->> 'rows_skipped')::int, 0), 0,
            created,
            summary || case when replaced > 0
                            then jsonb_build_object('replaced_records', replaced, 'replaced_months', coalesce(p_plan -> 'replace', '[]'))
                            else '{}'::jsonb end);
  exception
    when raise_exception then
      if sqlerrm <> 'run_import_failed_rows' then raise; end if;
      -- Everything above has been undone. Report the rows that failed.
      return jsonb_build_object('ok', false, 'failed', failed, 'imported', 0, 'summary', '{}'::jsonb, 'created', '[]'::jsonb, 'replaced', 0);
  end;

  return jsonb_build_object('ok', true, 'failed', '[]'::jsonb, 'imported', imported, 'summary', summary, 'created', created, 'replaced', replaced);
end;
$$;

revoke all on function public.run_import(jsonb) from public, anon;
revoke all on function public.import_insert(text, jsonb) from public, anon;
revoke all on function public.import_update(text, uuid, jsonb) from public, anon;
grant execute on function public.run_import(jsonb) to authenticated;
grant execute on function public.import_insert(text, jsonb) to authenticated;
grant execute on function public.import_update(text, uuid, jsonb) to authenticated;
