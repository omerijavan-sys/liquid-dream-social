import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { createClient } from 'npm:@supabase/supabase-js@2'

// Free WhatsApp phone verification for sign-up (the user messages us, so no paid OTP is sent).
//  start    { phone, nonce }                 -> { id, code, link }   (503 when WhatsApp isn't set up yet)
//  check    { id, nonce }                    -> { status }           (pending | verified | expired)
//  complete { id, nonce, password, meta }    -> { ok }               (creates the confirmed account; the app then signs in with phone + password)
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
const admin = () => createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))).map((b) => b.toString(16).padStart(2, '0')).join('')
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '')
const rand6 = () => String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000))

// only plain values, small, from the sign-up form
function cleanMeta(m: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {}
  if (m && typeof m === 'object') {
    for (const [k, v] of Object.entries(m as Record<string, unknown>).slice(0, 20)) {
      if (!/^[A-Za-z0-9_]{1,40}$/.test(k)) continue
      if (typeof v === 'string') out[k] = v.slice(0, 200)
      else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v
    }
  }
  return out
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const action = String(body.action ?? '')
  const db = admin()
  const nonce = String(body.nonce ?? '')
  if (nonce.length < 16 || nonce.length > 100) return json({ error: 'Bad request' }, 400)

  if (action === 'start') {
    const business = digits(Deno.env.get('WA_BUSINESS_NUMBER'))
    if (!business || !Deno.env.get('WA_APP_SECRET')) return json({ error: 'WhatsApp verification is not set up yet' }, 503)
    const phone = digits(body.phone)
    if (phone.length < 9 || phone.length > 15) return json({ error: 'Enter a valid phone number' }, 400)
    const { data: taken } = await db.rpc('wa_phone_taken', { _phone: phone })
    if (taken) return json({ error: 'That number already has an account. Sign in with your password.' }, 409)
    const since = new Date(Date.now() - 10 * 60_000).toISOString()
    const { count } = await db.from('wa_verifications').select('id', { count: 'exact', head: true }).eq('phone', phone).gte('created_at', since)
    if ((count ?? 0) >= 5) return json({ error: 'Too many tries. Please wait a few minutes.' }, 429)
    for (let i = 0; i < 5; i++) {
      const code = rand6()
      const { data, error } = await db.from('wa_verifications').insert({ phone, code, nonce_hash: await sha(nonce) }).select('id').single()
      if (!error && data) {
        const text = `Verify my Primegram number: ${code}`
        return json({ id: data.id, code, link: `https://wa.me/${business}?text=${encodeURIComponent(text)}` })
      }
    }
    return json({ error: 'Could not start verification' }, 500)
  }

  const id = String(body.id ?? '')
  const { data: row } = await db.from('wa_verifications').select('id, phone, status, expires_at, nonce_hash').eq('id', id).maybeSingle()
  if (!row || row.nonce_hash !== (await sha(nonce))) return json({ error: 'Not found' }, 404)
  const expired = new Date(row.expires_at).getTime() < Date.now()

  if (action === 'check') return json({ status: row.status === 'used' ? 'used' : expired ? 'expired' : row.status })

  if (action === 'complete') {
    if (row.status !== 'verified' || expired) return json({ error: 'This number is not verified yet' }, 409)
    const password = String(body.password ?? '')
    if (password.length < 8 || password.length > 72) return json({ error: 'Choose a password of at least 8 characters' }, 400)
    // claim the verification first so it can only ever create one account
    const { data: claimed } = await db.from('wa_verifications').update({ status: 'used' }).eq('id', row.id).eq('status', 'verified').select('id')
    if (!claimed?.length) return json({ error: 'Already used' }, 409)
    const { data: taken } = await db.rpc('wa_phone_taken', { _phone: row.phone })
    if (taken) return json({ error: 'That number already has an account. Sign in with your password.' }, 409)
    const { error } = await db.auth.admin.createUser({ phone: row.phone, password, phone_confirm: true, user_metadata: { ...cleanMeta(body.meta), phone_verified_via: 'whatsapp' } })
    if (error) { await db.from('wa_verifications').update({ status: 'verified' }).eq('id', row.id); return json({ error: error.message }, 400) }
    return json({ ok: true, phone: row.phone })
  }
  return json({ error: 'Unknown action' }, 400)
})
