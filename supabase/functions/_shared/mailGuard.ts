// Never email test addresses.
//
// Playwright and other test runs create clients and photographers on
// *.test / example.com addresses. Those emails can't reach anyone, but every
// attempt still counts against the Resend daily quota (v1.7.0 ran it out).
// resendFetch is a drop-in for fetch('https://api.resend.com/emails', ...):
// addresses that look like test addresses are dropped from "to", and when
// none are left nothing is sent and a fake 200 answer comes back, so the
// caller carries on as if it had been sent. The database has the same rule
// (sql/156, fv_resend_post).

const TEST_ADDRESS = /(@example\.(com|org|net)|\.(test|invalid|localhost|example))$/i

export function isTestAddress(address: unknown): boolean {
  return typeof address === 'string' && TEST_ADDRESS.test(address.trim())
}

export async function resendFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    const body = JSON.parse(String(init.body ?? ''))
    const to = Array.isArray(body.to) ? body.to : body.to ? [body.to] : null
    if (to) {
      const kept = to.filter((a: unknown) => !isTestAddress(a))
      if (kept.length === 0) {
        console.log('Skipped an email to a test address')
        return new Response(JSON.stringify({ id: 'skipped-test-address' }), {
          status: 200, headers: { 'Content-Type': 'application/json' },
        })
      }
      if (kept.length !== to.length) init = { ...init, body: JSON.stringify({ ...body, to: kept }) }
    }
  } catch { /* not JSON: send as it is */ }
  return fetch(url, init)
}
