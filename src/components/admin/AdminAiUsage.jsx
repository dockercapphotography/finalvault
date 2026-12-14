import { useEffect, useState } from 'react'
import { supabase } from '../../supabaseClient.js'
import Badge from '../ui/Badge.jsx'
import { formatDate } from '../../utils/formatters.js'

// ── Admin: AI usage and estimated cost (v1.7.0, sql/132) ─────────────────
// Workers AI bills in neurons. Cloudflare's published rates (checked Dec
// 2026): $0.011 per 1,000 neurons, with 10,000 free neurons per day per
// Cloudflare account, resetting at 00:00 UTC. The free allowance is shared
// with anything else on the account that uses Workers AI, so these are
// estimates; the real bill is in the Cloudflare dashboard.
const PRICE_PER_NEURON = 0.011 / 1000
const FREE_NEURONS_PER_DAY = 10000

const PERIODS = [
  { id: 'today', label: 'Today (UTC)' },
  { id: '7d', label: 'Last 7 days' },
  { id: 'month', label: 'This month' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'all', label: 'All time' },
]

function periodStart(id) {
  const now = new Date()
  if (id === 'today') return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  if (id === '7d') return new Date(now.getTime() - 7 * 86400000)
  if (id === 'month') return new Date(now.getFullYear(), now.getMonth(), 1)
  if (id === '30d') return new Date(now.getTime() - 30 * 86400000)
  return new Date('2020-01-01T00:00:00Z')
}

function money(amount) {
  if (amount === 0) return '$0.00'
  if (amount < 0.01) return `$${amount.toFixed(4)}`
  return `$${amount.toFixed(2)}`
}

const number = n => Math.round(Number(n) || 0).toLocaleString()

// The bill is worked out per UTC day: only neurons over the daily free
// allowance cost anything.
function billedCost(byDay) {
  return byDay.reduce((sum, d) => sum + Math.max(0, Number(d.neurons) - FREE_NEURONS_PER_DAY) * PRICE_PER_NEURON, 0)
}

const selectStyle = {
  background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)',
  borderRadius: '8px', padding: '7px 10px', fontSize: '13px', outline: 'none',
}

function Section({ title, children }) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)', margin: 0 }}>{title}</p>
      <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)' }}>{children}</div>
    </div>
  )
}

function Row({ first, children, testId }) {
  return (
    <div className="flex items-center gap-4 px-4 py-3 text-sm" data-testid={testId}
      style={{ borderTop: first ? 'none' : '1px solid var(--border)', background: 'var(--surface)' }}>
      {children}
    </div>
  )
}

export default function AdminAiUsage() {
  const [period, setPeriod] = useState('30d')
  const [result, setResult] = useState({ period: null, data: null, error: null })
  const loading = result.period !== period

  useEffect(() => {
    let cancelled = false
    supabase.rpc('admin_ai_usage', { p_from: periodStart(period).toISOString(), p_to: new Date().toISOString() })
      .then(({ data, error }) => {
        if (cancelled) return
        setResult({ period, data: error ? null : data, error: error ? (error.message || 'Could not load AI usage') : null })
      })
    return () => { cancelled = true }
  }, [period])

  const data = loading ? null : result.data
  const totals = data?.totals
  const byDay = data?.by_day || []
  const byPhotographer = data?.by_photographer || []
  const neurons = Number(totals?.neurons || 0)
  const calls = Number(totals?.calls || 0)
  const daysOver = byDay.filter(d => Number(d.neurons) > FREE_NEURONS_PER_DAY).length

  return (
    <div className="space-y-4" data-testid="admin-ai-usage">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-sm" style={{ color: 'var(--text-secondary)', margin: 0 }}>
          AI tag suggestions (Gemma 4 on Workers AI). Costs are estimates.
        </p>
        <select value={period} onChange={e => setPeriod(e.target.value)} style={selectStyle} aria-label="Period" data-testid="admin-ai-period">
          {PERIODS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </div>

      {loading && <p className="text-sm py-6 text-center" style={{ color: 'var(--text-muted)' }}>Loading…</p>}
      {!loading && result.error && <p className="text-sm py-6 text-center" style={{ color: 'var(--danger)' }}>{result.error}</p>}

      {!loading && totals && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'AI calls', value: number(calls), sub: totals.failed ? `${totals.failed} failed` : 'none failed', id: 'calls' },
              { label: 'Neurons', value: number(neurons), sub: calls ? `about ${number(neurons / calls)} per call` : '—', id: 'neurons' },
              { label: 'Estimated bill', value: money(billedCost(byDay)), sub: daysOver ? `${daysOver} day${daysOver === 1 ? '' : 's'} over the free allowance` : 'within the free 10,000 a day', id: 'billed' },
              { label: 'Without the free allowance', value: money(neurons * PRICE_PER_NEURON), sub: `${number(totals.tokens_in)} tokens in · ${number(totals.tokens_out)} out`, id: 'list' },
            ].map(s => (
              <div key={s.id} className="rounded-xl p-4" data-testid={`admin-ai-stat-${s.id}`}
                style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                <p className="text-xl font-bold" style={{ color: 'var(--text)', margin: 0 }}>{s.value}</p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)', margin: 0 }}>{s.label}</p>
                <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)', margin: 0 }}>{s.sub}</p>
              </div>
            ))}
          </div>

          {calls === 0 ? (
            <p className="text-sm py-6 text-center" style={{ color: 'var(--text-secondary)' }}>No AI calls in this period.</p>
          ) : (
            <>
              <Section title="By photographer">
                {byPhotographer.map((p, i) => (
                  <Row key={p.photographer_id} first={i === 0} testId="admin-ai-photographer">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate" style={{ color: 'var(--text)', margin: 0 }}>{p.display_name || 'Unnamed photographer'}</p>
                      <p className="text-xs" style={{ color: 'var(--text-muted)', margin: 0 }}>
                        {number(p.calls)} call{Number(p.calls) === 1 ? '' : 's'}{Number(p.failed) ? ` · ${p.failed} failed` : ''} · last {formatDate(p.last_used)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p style={{ color: 'var(--text)', margin: 0 }}>{number(p.neurons)} neurons</p>
                      <p className="text-xs" style={{ color: 'var(--text-muted)', margin: 0 }}>{money(Number(p.neurons) * PRICE_PER_NEURON)} before allowance</p>
                    </div>
                  </Row>
                ))}
              </Section>

              <Section title="By day (UTC)">
                {byDay.map((d, i) => {
                  const over = Number(d.neurons) > FREE_NEURONS_PER_DAY
                  return (
                    <Row key={d.day} first={i === 0} testId="admin-ai-day">
                      <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
                        <p className="font-medium" style={{ color: 'var(--text)', margin: 0 }}>{formatDate(d.day)}</p>
                        {over && <Badge>Over free allowance</Badge>}
                      </div>
                      <p className="text-xs shrink-0" style={{ color: 'var(--text-muted)', margin: 0 }}>
                        {number(d.calls)} call{Number(d.calls) === 1 ? '' : 's'}{Number(d.failed) ? ` · ${d.failed} failed` : ''}
                      </p>
                      <div className="text-right shrink-0" style={{ minWidth: 110 }}>
                        <p style={{ color: 'var(--text)', margin: 0 }}>{number(d.neurons)} neurons</p>
                        <p className="text-xs" style={{ color: 'var(--text-muted)', margin: 0 }}>
                          {over ? `${money((Number(d.neurons) - FREE_NEURONS_PER_DAY) * PRICE_PER_NEURON)} billed` : `${Math.round(Number(d.neurons) / FREE_NEURONS_PER_DAY * 100)}% of free`}
                        </p>
                      </div>
                    </Row>
                  )
                })}
              </Section>
            </>
          )}

          <p className="text-xs" style={{ color: 'var(--text-muted)', margin: 0 }}>
            Workers AI: $0.011 per 1,000 neurons after 10,000 free neurons a day (reset 00:00 UTC), shared with any other Workers AI use on the Cloudflare account.
            {Number(totals.estimated_calls) ? ` ${totals.estimated_calls} call${Number(totals.estimated_calls) === 1 ? ' had' : 's had'} no neuron count and ${Number(totals.estimated_calls) === 1 ? 'was' : 'were'} estimated from tokens.` : ''}
            {' '}The Cloudflare dashboard has the real bill.
          </p>
        </>
      )}
    </div>
  )
}
