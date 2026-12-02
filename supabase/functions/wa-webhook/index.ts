import { createClient } from 'npm:@supabase/supabase-js@2'

// WhatsApp Cloud API webhook. When someone sends "Verify my Primegram number: 123456" from the number they are signing up
// with, that number is marked verified. Only Meta can call this successfully: every request is checked against the app secret.
const enc = new TextEncoder()
async function validSignature(raw: string, header: string | null): Promise<boolean> {
  const secret = Deno.env.get('WA_APP_SECRET')
  if (!secret || !header?.startsWith('sha256=')) return false
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(raw)))
  const hex = Array.from(mac).map((b) => b.toString(16).padStart(2, '0')).join('')
  const given = header.slice(7)
  if (given.length !== hex.length) return false
  let diff = 0
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i)
  return diff === 0
}

async function reply(to: string, text: string) {
  const token = Deno.env.get('WA_ACCESS_TOKEN'), phoneId = Deno.env.get('WA_PHONE_NUMBER_ID')
  if (!token || !phoneId) return
  // a free-form reply inside the 24h window the user just opened
  await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text } }),
  }).catch(() => undefined)
}

Deno.serve(async (req) => {
  if (req.method === 'GET') {
    const u = new URL(req.url)
    const ok = u.searchParams.get('hub.mode') === 'subscribe' && !!Deno.env.get('WA_VERIFY_TOKEN') && u.searchParams.get('hub.verify_token') === Deno.env.get('WA_VERIFY_TOKEN')
    return ok ? new Response(u.searchParams.get('hub.challenge') ?? '', { status: 200 }) : new Response('Forbidden', { status: 403 })
  }
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const raw = await req.text()
  if (!(await validSignature(raw, req.headers.get('x-hub-signature-256')))) return new Response('Forbidden', { status: 403 })

  try {
    const payload = JSON.parse(raw)
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
    for (const entry of payload.entry ?? []) for (const ch of entry.changes ?? []) for (const m of ch.value?.messages ?? []) {
      if (m.type !== 'text') continue
      const from = String(m.from ?? '').replace(/\D/g, '')
      const code = String(m.text?.body ?? '').match(/\b(\d{6})\b/)?.[1]
      if (!from || !code) continue
      const { data: row } = await db.from('wa_verifications').select('id, phone, expires_at').eq('code', code).eq('status', 'pending').maybeSingle()
      if (!row || new Date(row.expires_at).getTime() < Date.now()) { await reply(from, 'That code has expired. Go back to Primegram and tap Verify again.'); continue }
      if (row.phone !== from) { await reply(from, 'This WhatsApp number is different from the one you entered in Primegram. Please check the number and try again.'); continue }
      await db.from('wa_verifications').update({ status: 'verified', verified_at: new Date().toISOString() }).eq('id', row.id).eq('status', 'pending')
      await reply(from, '✅ Number verified. Go back to Primegram to finish creating your account.')
    }
  } catch (e) { console.error('wa-webhook', e) }
  return new Response('ok', { status: 200 }) // always acknowledge so Meta doesn't retry
})
