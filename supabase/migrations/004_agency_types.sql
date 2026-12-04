-- =====================================================================
-- Okumkom Data Dashboard — Step 4: agency types
-- Run AFTER 003_imports.sql. Safe to run again.
-- =====================================================================
-- Agencies are beneficiary organisations other than schools: prisons,
-- orphanages, churches, hospitals, community groups and so on.
-- This lets reports group people served and food distributed by agency type.

alter table public.ref_partners add column if not exists sub_type text;

comment on column public.ref_partners.sub_type is
  'For agencies: Prison, Orphanage, Church/Faith group, Hospital/Clinic, Community group, Other. Free text with suggestions.';
