import { useState } from 'react'
import { motion } from 'framer-motion'
import { Navigate } from 'react-router-dom'
import { ShieldCheck, Sprout, HandHeart } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { isSupabaseConfigured, configProblem } from '../lib/supabase'
import { Logo } from '../components/ui'

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.5 2.4-7.2 2.4-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

export default function Login() {
  const { session, loading, signInWithGoogle, error } = useAuth()
  const [localError, setLocalError] = useState(null)
  const handleSignIn = () => {
    if (!isSupabaseConfigured) return setLocalError(configProblem)
    signInWithGoogle()
  }
  if (!loading && session) return <Navigate to="/" replace />

  return (
    <div className="grid min-h-screen bg-brand-cream lg:grid-cols-[1.1fr_1fr]">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-brand-green p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <motion.div
          className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-brand-orange/90"
          animate={{ scale: [1, 1.06, 1] }}
          transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.div
          className="absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-brand-green-dark"
          animate={{ scale: [1, 1.05, 1] }}
          transition={{ duration: 10, repeat: Infinity, ease: 'easeInOut' }}
        />
        <div className="relative z-10 inline-flex w-fit rounded-[24px] bg-brand-cream px-6 py-4">
          <Logo className="h-16" />
        </div>
        <div className="relative z-10 max-w-md">
          <h2 className="text-4xl font-extrabold leading-tight">Every record in one place. Every report calculated.</h2>
          <div className="mt-8 flex flex-col gap-3 text-sm text-white/80">
            <p className="flex items-center gap-3"><Sprout size={18} className="text-brand-orange" /> Okumkom BSF Farm: waste, larvae and frass</p>
            <p className="flex items-center gap-3"><HandHeart size={18} className="text-brand-orange" /> Food For All Africa: stock and people served</p>
            <p className="flex items-center gap-3"><ShieldCheck size={18} className="text-brand-orange" /> Access approved by an admin</p>
          </div>
        </div>
        <p className="relative z-10 text-xs text-white/50">Okumkom Biodigital Investment Ltd · Spintex, Accra</p>
      </div>

      {/* Sign-in card */}
      <div className="flex items-center justify-center p-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="card w-full max-w-sm p-8"
        >
          <div className="mb-8 flex justify-center lg:hidden">
            <Logo className="h-14" />
          </div>
          <h1 className="text-2xl font-extrabold">Sign in</h1>
          <p className="mt-1 text-sm text-brand-muted">Use your Google account. New accounts need an admin's approval before first use.</p>

          {!isSupabaseConfigured && (
            <div className="mt-5 rounded-xl border border-brand-orange/50 bg-brand-orange/10 p-3 text-xs text-[#7a4f00]">
              <strong>Supabase isn't connected yet.</strong> {configProblem} See SETUP.md, step 4.
            </div>
          )}

          <button
            onClick={handleSignIn}
            disabled={loading}
            className="btn mt-6 w-full border border-brand-line bg-white py-3 text-brand-ink hover:bg-brand-paper"
          >
            <GoogleIcon /> Continue with Google
          </button>

          {(localError || error) && <p className="mt-4 text-sm text-red-700">{localError || error}</p>}

          <p className="mt-8 text-center text-xs text-brand-muted">Company data is confidential. Only use this system on approved devices.</p>
        </motion.div>
      </div>
    </div>
  )
}
