import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { callbackToken, creditTopup, failTopup, queryStkStatus, serviceClient } from '../_shared/mpesa.ts'

// Webhook called by Safaricom after the customer enters their M-Pesa PIN.
// A payment is only credited when the request carries the secret token we gave Safaricom in the callback URL,
// or, failing that, when Safaricom itself confirms the payment when asked directly. Each top-up is credited once.
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

interface StkCallback {
  Body?: {
    stkCallback?: {
      MerchantRequestID?: string
      CheckoutRequestID?: string
      ResultCode?: number
      ResultDesc?: string
      CallbackMetadata?: { Item?: Array<{ Name: string; Value?: string | number }> }
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ ResultCode: 0, ResultDesc: 'Accepted' })

  try {
    const payload = (await req.json().catch(() => ({}))) as StkCallback
    const cb = payload.Body?.stkCallback
    if (!cb?.CheckoutRequestID) return json({ ResultCode: 0, ResultDesc: 'Accepted' })

    const trusted = new URL(req.url).searchParams.get('k') === (await callbackToken())
    const admin = serviceClient()
    const { data: row } = await admin
      .from('mpesa_topups')
      .select('id, status, amount, mpesa_receipt')
      .eq('checkout_request_id', cb.CheckoutRequestID)
      .maybeSingle()

    if (!row) {
      console.error('Callback for unknown checkout id')
      return json({ ResultCode: 0, ResultDesc: 'Accepted' })
    }

    if (cb.ResultCode === 0) {
      const items = cb.CallbackMetadata?.Item ?? []
      const receipt = String(items.find((i) => i.Name === 'MpesaReceiptNumber')?.Value ?? '')
      const amount = Number(items.find((i) => i.Name === 'Amount')?.Value ?? 0)
      // Already credited by the status check: just keep the receipt number.
      if (row.status === 'paid') {
        if (!row.mpesa_receipt && receipt && trusted) await admin.from('mpesa_topups').update({ mpesa_receipt: receipt }).eq('id', row.id)
        return json({ ResultCode: 0, ResultDesc: 'Accepted' })
      }
      if (!trusted) {
        // No valid token (forged, or an old request started before this check existed): ask Safaricom directly.
        const q = await queryStkStatus(cb.CheckoutRequestID).catch(() => null)
        if (String(q?.ResultCode ?? '') !== '0') {
          console.error(`Rejected unverified payment callback for top-up ${row.id}`)
          return json({ ResultCode: 0, ResultDesc: 'Accepted' })
        }
      }
      if (amount > 0 && Math.abs(Number(row.amount) - amount) > 1) {
        console.error(`Amount mismatch for top-up ${row.id}: expected ${row.amount}, got ${amount}. Not credited.`)
        await failTopup(admin, row.id, 'failed')
        return json({ ResultCode: 0, ResultDesc: 'Accepted' })
      }
      await creditTopup(admin, row.id, receipt || null)
      console.log(`Top-up ${row.id} paid (receipt ${receipt})`)
    } else if (trusted) {
      const status = cb.ResultCode === 1032 ? 'cancelled' : 'failed'
      await failTopup(admin, row.id, status)
      console.log(`Top-up ${row.id} ${status}: ${cb.ResultDesc ?? ''}`)
    }

    return json({ ResultCode: 0, ResultDesc: 'Accepted' })
  } catch (e) {
    console.error('mpesa-callback error:', e)
    // Always accept so Safaricom does not retry indefinitely.
    return json({ ResultCode: 0, ResultDesc: 'Accepted' })
  }
})
