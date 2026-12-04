-- =====================================================================
-- Make yourself the first admin (run ONCE, after you have signed in
-- to the app with Google at least once, so your profile exists).
-- Supabase Dashboard > SQL Editor > New query > paste > Run
-- =====================================================================

update public.profiles
set status      = 'approved',
    role_id     = (select id from public.roles where name = 'Admin'),
    approved_at = now()
where email = 'YOUR_GOOGLE_EMAIL@gmail.com';   -- <-- change this

-- Check it worked: you should see one row with status 'approved' and role 'Admin'.
select p.email, p.status, r.name as role
from public.profiles p
left join public.roles r on r.id = p.role_id;
