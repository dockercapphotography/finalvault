import fs from 'fs'
import { photographerState, test, expect } from '../../fixtures/base.js'
import { sb, getPhotographerId, createInvoiceClient, cleanupInvoices } from '../../fixtures/invoices.js'

/**
 * v1.7.3: a contract that isn't fully signed can be downloaded as a PDF, for
 * a client who signs with their own software. The PDF is made in the browser,
 * so nothing is stored; a fully signed contract keeps its own signed PDF.
 */

test.use({ storageState: photographerState })

const BODY = ['## PW UNSIGNED AGREEMENT', '', '**1. FEES**', '- Retainer: *non-refundable*'].join('\n')

async function createContract(clientId, status) {
  const { data, error } = await sb().from('contracts').insert({
    photographer_id: await getPhotographerId(),
    client_id: clientId,
    title: 'PW Unsigned PDF Contract',
    body: BODY,
    body_hash: 'abc123',
    status,
    sign_token: crypto.randomUUID().replace(/-/g, ''),
    sent_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...(status === 'signed' ? {
      signed_name: 'PW Client', signed_at: new Date().toISOString(),
      photographer_signed_name: 'PW Photographer', photographer_signed_at: new Date().toISOString(),
    } : {}),
  }).select().single()
  if (error) throw new Error(error.message)
  return data
}

test('an unsigned contract can be downloaded as a PDF', async ({ page }) => {
  const client = await createInvoiceClient()
  const contract = await createContract(client.id, 'sent')
  try {
    await page.goto(`/contracts/${contract.id}`)
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }),
      page.getByRole('button', { name: 'Download unsigned PDF' }).click(),
    ])
    expect(download.suggestedFilename()).toBe('PW_Unsigned_PDF_Contract_unsigned.pdf')
    const bytes = fs.readFileSync(await download.path())
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
    expect(bytes.length).toBeGreaterThan(2000)
    // Stored nothing: the contract has no PDF of its own.
    const { data } = await sb().from('contracts').select('pdf_r2_key').eq('id', contract.id).single()
    expect(data.pdf_r2_key).toBeNull()
  } finally {
    await sb().from('contracts').delete().eq('id', contract.id)
    await cleanupInvoices({ clientIds: [client.id] })
  }
})

test('a fully signed contract has no unsigned PDF button', async ({ page }) => {
  const client = await createInvoiceClient()
  const contract = await createContract(client.id, 'signed')
  try {
    await page.goto(`/contracts/${contract.id}`)
    await expect(page.getByTestId('contract-body')).toBeVisible({ timeout: 15000 })
    await expect(page.getByRole('button', { name: 'Download unsigned PDF' })).toHaveCount(0)
  } finally {
    await sb().from('contracts').delete().eq('id', contract.id)
    await cleanupInvoices({ clientIds: [client.id] })
  }
})
