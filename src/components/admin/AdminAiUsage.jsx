import { useEffect, useState } from 'react'
import { CheckCircle2, AlertTriangle } from 'lucide-react'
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
  const toPay = billedCost(byDay)
  const busiest = byDay.reduce((max, d) => Math.max(max, Number(d.neurons)), 0)
  const busiestPct = Math.round(busiest / FREE_NEURONS_PER_DAY * 100)
  const pct = n => `${Math.round(Number(n) / FREE_NEURONS_PER_DAY * 100)}%`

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
          {/* The answer first: is anything owed? */}
          {calls > 0 && (
            <div className="flex items-start gap-3 rounded-xl p-4" data-testid="admin-ai-status"
              style={daysOver
                ? { background: 'rgba(217,119,6,0.08)', border: '1px solid rgba(217,119,6,0.35)' }
                : { background: 'rgba(22,163,74,0.08)', border: '1px solid rgba(22,163,74,0.35)' }}>
              {daysOver
                ? <AlertTriangle size={20} style={{ color: 'var(--ink-amber, #b45309)', flexShrink: 0, marginTop: 1 }} />
                : <CheckCircle2 size={20} style={{ color: 'var(--ink-green, #15803d)', flexShrink: 0, marginTop: 1 }} />}
              <div>
                <p className="text-sm font-semibold" style={{ color: 'var(--text)', margin: 0 }}>
                  {daysOver
                    ? `Over the free allowance on ${daysOver} day${daysOver === 1 ? '' : 's'}: about ${money(toPay)} to pay`
                    : 'Within the free allowance: nothing to pay'}
                </p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)', margin: 0 }}>
                  Cloudflare gives 10,000 free neurons (its billing unit) every day. Your busiest day used {number(busiest)} of them ({busiestPct}%).
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'To pay (estimate)', value: money(toPay), sub: daysOver ? `${daysOver} day${daysOver === 1 ? '' : 's'} over the free 10,000` : 'every day under the free 10,000', id: 'billed' },
              { label: 'Busiest day, of the free allowance', value: `${busiestPct}%`, sub: `${number(busiest)} of 10,000 neurons`, id: 'busiest' },
              { label: 'AI calls', value: number(calls), sub: `${totals.failed ? `${totals.failed} failed · ` : ''}about ${calls ? number(neurons / calls) : 0} neurons each`, id: 'calls' },
              { label: 'Cost if none of it were free', value: money(neurons * PRICE_PER_NEURON), sub: `${number(neurons)} neurons in total`, id: 'list' },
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
                      <p className="text-xs" style={{ color: 'var(--text-muted)', margin: 0 }}>{money(Number(p.neurons) * PRICE_PER_NEURON)} if none were free</p>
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
                        {over && <Badge>Over the free allowance</Badge>}
                      </div>
                      <p className="text-xs shrink-0" style={{ color: 'var(--text-muted)', margin: 0 }}>
                        {number(d.calls)} call{Number(d.calls) === 1 ? '' : 's'}{Number(d.failed) ? ` · ${d.failed} failed` : ''}
                      </p>
                      <div className="text-right shrink-0" style={{ minWidth: 110 }}>
                        <p style={{ color: 'var(--text)', margin: 0 }}>{number(d.neurons)} neurons</p>
                        <p className="text-xs" style={{ color: 'var(--text-muted)', margin: 0 }}>
                          {over ? `${number(Number(d.neurons) - FREE_NEURONS_PER_DAY)} over · ${money((Number(d.neurons) - FREE_NEURONS_PER_DAY) * PRICE_PER_NEURON)} to pay` : `${pct(d.neurons)} of the free 10,000`}
                        </p>
                      </div>
                    </Row>
                  )
                })}
              </Section>
            </>
          )}

          <p className="text-xs" style={{ color: 'var(--text-muted)', margin: 0 }}>
            How it’s worked out: Workers AI bills in neurons. The first 10,000 each day (resetting at 00:00 UTC) are free; after that it’s $0.011 per 1,000. The free 10,000 are shared with anything else on the Cloudflare account that uses Workers AI.
            {Number(totals.estimated_calls) ? ` ${totals.estimated_calls} call${Number(totals.estimated_calls) === 1 ? ' had' : 's had'} no neuron count and ${Number(totals.estimated_calls) === 1 ? 'was' : 'were'} estimated from tokens.` : ''}
            {' '}The Cloudflare dashboard has the real bill.
          </p>
        </>
      )}
    </div>
  )
}
