'use server'

import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { captureServerEvent } from '@/lib/posthog-server'
import { logToPostHog } from '@/lib/posthog-logger'

export async function login(formData: FormData) {
  const supabase = await createClient()
  const email = formData.get('email') as string
  const password = formData.get('password') as string
  const redirectTo = (formData.get('redirectTo') as string) || '/dashboard'

  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) {
    logToPostHog('warn', 'Password login failed', { method: 'password' })
    redirect(`/login?error=${encodeURIComponent('Invalid email or password')}`)
  }

  if (data.user) {
    await captureServerEvent(data.user.id, 'user_logged_in', { method: 'password' })
  }

  redirect(redirectTo)
}

export async function loginWithGoogle(formData: FormData) {
  const supabase = await createClient()
  const redirectTo = (formData.get('redirectTo') as string) || '/dashboard'

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL}/auth/callback?next=${redirectTo}`,
    },
  })

  if (error || !data.url) {
    redirect(`/login?error=${encodeURIComponent('Google sign-in failed')}`)
  }

  redirect(data.url)
}
