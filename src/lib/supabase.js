import { createClient } from '@supabase/supabase-js'

const clean = (v) => (v || '').trim().replace(/^['"]|['"]$/g, '')

const env = import.meta.env
const url = clean(env.VITE_SUPABASE_URL)
// Supabase's newer dashboard calls this the "publishable" key; accept either name.
const key = clean(env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY)

// Explains exactly what is wrong with .env, or null when it looks fine.
export const configProblem = (() => {
  if (!url && !key) return 'No settings found. Create a file named exactly ".env" (not ".env.txt" or ".env.example") in the project folder, next to package.json, then stop and restart "npm run dev".'
  if (!url) return 'VITE_SUPABASE_URL is missing from .env.'
  if (!key) return 'VITE_SUPABASE_ANON_KEY is missing from .env.'
  if (url.includes('your-project-ref')) return '.env still has the example URL. Paste your real Project URL from Supabase.'
  if (!/^https:\/\/.+\.supabase\.co\/?$/.test(url)) return `VITE_SUPABASE_URL should look like https://abcd1234.supabase.co (it is "${url}"). Remove any extra path such as /rest/v1.`
  if (key.startsWith('sb_secret_') || key.includes('service_role')) return 'That is the secret (service_role) key. Use the anon / publishable key instead; the secret key must never be in the app.'
  return null
})()

export const isSupabaseConfigured = configProblem === null

export const supabase = createClient(isSupabaseConfigured ? url.replace(/\/$/, '') : 'http://localhost', key || 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})
