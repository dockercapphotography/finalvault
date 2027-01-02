import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Users, Database, Shield, ChevronDown, Check, X, Plus, Pencil, Sparkles } from 'lucide-react'
import { supabase } from '../supabaseClient.js'
import Badge from '../components/ui/Badge.jsx'
import Toast from '../components/ui/Toast.jsx'
import PaginationFooter from '../components/ui/PaginationFooter.jsx'
import AdminAiUsage from '../components/admin/AdminAiUsage.jsx'
import AccountControls from '../components/admin/AccountControls.jsx'
import { listAccounts, isDisabled } from '../utils/adminAccountsApi.js'
import { usePagination } from '../hooks/usePagination.js'
import { formatDate } from '../utils/formatters.js'

function formatBytes(bytes) {
  if (!bytes) return '0 B'
  const gb = bytes / (1024 ** 3)
  if (gb >= 1) return `${gb.toFixed(2)} GB`
  const mb = bytes / (1024 ** 2)
  if (mb >= 1) return `${mb.toFixed(1)} MB`
  return `${(bytes / 1024).toFixed(0)} KB`
}

const selectStyle = {
  width: '100%',
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  color: 'var(--text)',
  borderRadius: '8px',
  padding: '9px 12px',
  fontSize: '14px',
  outline: 'none',
  cursor: 'pointer',
  appearance: 'none',
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`,
  backgroundRepeat: 'no-repeat',
  backgroundPosition: 'right 12px center',
  paddingRight: '36px',
}

// ── Tier Modal ────────────────────────────────────────────────────────────────

function TierModal({ tier, onSave, onClose }) {
  const [name, setName] = useState(tier?.name || '')
  const [storageGb, setStorageGb] = useState(tier?.storage_gb || 2)
  const [priceMonthly, setPriceMonthly] = useState(tier?.price_monthly || 0)
  const [allowPremiumFeatures, setAllowPremiumFeatures] = useState(tier?.allow_premium_features || false)
  const [saving, setSaving] = useState(false)
  const isEdit = !!tier?.id

  async function handleSave() {
    if (!name.trim()) return
    setSaving(true)
    try {
      await onSave({ id: tier?.id, name: name.trim(), storage_gb: Number(storageGb), price_monthly: Number(priceMonthly), allow_premium_features: allowPremiumFeatures })
      onClose()
    } catch (err) {
      console.error(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4"
      style={{ background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}>
      <div className="w-full max-w-sm rounded-2xl p-6 space-y-4"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
        onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="font-semibold" style={{ color: 'var(--text)' }}>
            {isEdit ? 'Edit Tier' : 'New Tier'}
          </h3>
          <button onClick={onClose} style={{ color: 'var(--text-muted)', cursor: 'pointer' }}>
            <X size={16} />
          </button>
        </div>

        <div className="space-y-3">
          {[
            { label: 'Tier Name', value: name, onChange: setName, type: 'text', placeholder: 'e.g. Pro' },
            { label: 'Storage (GB)', value: storageGb, onChange: setStorageGb, type: 'number', placeholder: '50' },
            { label: 'Price / Month ($)', value: priceMonthly, onChange: setPriceMonthly, type: 'number', placeholder: '10' },
          ].map(f => (
            <div key={f.label}>
              <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>{f.label}</label>
              <input
                type={f.type}
                value={f.value}
                onChange={e => f.onChange(e.target.value)}
                placeholder={f.placeholder}
                className="w-full rounded-lg px-3 py-2 text-sm"
                style={{ background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }}
              />
            </div>
          ))}
          <label className="flex items-center gap-2 text-sm" style={{ color: 'var(--text)' }}>
            <input
              type="checkbox"
              checked={allowPremiumFeatures}
              onChange={e => setAllowPremiumFeatures(e.target.checked)}
            />
            Custom Domain + Microsite (premium features)
          </label>
        </div>

        <div className="flex gap-2 pt-1">
          <button
            onClick={handleSave}
            disabled={!name.trim() || saving}
            className="flex-1 py-2 rounded-xl text-sm font-medium"
            style={{ background: '#6366f1', color: '#fff', opacity: !name.trim() || saving ? 0.5 : 1, cursor: !name.trim() || saving ? 'not-allowed' : 'pointer' }}>
            {saving ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Tier'}
          </button>
          <button onClick={onClose} className="px-4 py-2 rounded-xl text-sm"
            style={{ background: 'var(--surface-raised)', color: 'var(--text)', cursor: 'pointer' }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Main Admin ────────────────────────────────────────────────────────────────

const TABS = [
  { id: 'users', label: 'Users', icon: Users },
  { id: 'tiers', label: 'Storage Tiers', icon: Database },
  { id: 'ai', label: 'AI Usage', icon: Sparkles },
]

export default function Admin() {
  const navigate = useNavigate()
  const [tab, setTab] = useState('users')
  const [photographers, setPhotographers] = useState([])
  const [tiers, setTiers] = useState([])
  const [storage, setStorage] = useState({})
  const [galleryCounts, setGalleryCounts] = useState({})
  const [loading, setLoading] = useState(true)
  const [isAdmin, setIsAdmin] = useState(false)
  const [toast, setToast] = useState(null)
  const [tierModal, setTierModal] = useState(null)
  const [search, setSearch] = useState('')
  const [aiSwitch, setAiSwitch] = useState({}) // photographer id -> AI tag suggestions switched on
  const [accounts, setAccounts] = useState({}) // photographer id -> email, sign-in and disabled state (sql/167)
  const [accountsError, setAccountsError] = useState(false)
  const [selfId, setSelfId] = useState(null)

  useEffect(() => { load() }, [])

  async function load() {
    try {
      setLoading(true)
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { navigate('/login'); return }

      const { data: self } = await supabase
        .from('photographers')
        .select('is_admin')
        .eq('id', user.id)
        .single()

      if (!self?.is_admin) { navigate('/'); return }
      setIsAdmin(true)
      setSelfId(user.id)

      const [{ data: photogs }, { data: tierRows }, { data: storageRows }, { data: galleryRows }, { data: imageRows }, { data: featureRows }] = await Promise.all([
        supabase.from('photographers').select('id, display_name, created_at, is_admin'),
        supabase.from('storage_tiers').select('*').order('name'),
        supabase.from('photographer_storage').select('*'),
        supabase.from('galleries').select('id, photographer_id'),
        supabase.from('gallery_images').select('gallery_id, file_size, preview_size').is('deleted_at', null),
        supabase.from('photographer_features').select('photographer_id, enabled').eq('feature', 'ai_tag_suggestions'),
      ])

      setPhotographers(photogs || [])
      try { setAccounts(await listAccounts()); setAccountsError(false) } catch (err) { console.error(err); setAccountsError(true) }
      setTiers(tierRows || [])
      setAiSwitch(Object.fromEntries((featureRows || []).map(r => [r.photographer_id, r.enabled])))

      const galleryToPhotog = {}
      const countMap = {}
      for (const g of galleryRows || []) {
        galleryToPhotog[g.id] = g.photographer_id
        countMap[g.photographer_id] = (countMap[g.photographer_id] || 0) + 1
      }
      setGalleryCounts(countMap)

      const bytesMap = {}
      for (const img of imageRows || []) {
        const pid = galleryToPhotog[img.gallery_id]
        if (pid) bytesMap[pid] = (bytesMap[pid] || 0) + (img.file_size || 0) + (img.preview_size || 0)
      }

      const storageMap = {}
      for (const s of storageRows || []) {
        storageMap[s.photographer_id] = { ...s, bytes_used: bytesMap[s.photographer_id] || s.bytes_used || 0 }
      }
      for (const pid of Object.keys(bytesMap)) {
        if (!storageMap[pid]) storageMap[pid] = { photographer_id: pid, bytes_used: bytesMap[pid], tier_id: null }
      }
      setStorage(storageMap)
    } catch (err) {
      console.error(err)
    } finally {
      setLoading(false)
    }
  }

  // The update rule on photographers only covers your own row, so a direct
  // update silently changed nothing for anyone else. sql/177 adds an
  // admin-only function that does it properly (and refuses your own row).
  async function handleToggleAdmin(photographer) {
    if (photographer.id === selfId) return
    const next = !photographer.is_admin
    const { error } = await supabase.rpc('admin_set_photographer_admin', {
      p_photographer_id: photographer.id, p_admin: next,
    })
    if (error) { setToast({ message: 'Failed to update admin status', type: 'error' }); return }
    setPhotographers(prev => prev.map(p =>
      p.id === photographer.id ? { ...p, is_admin: next } : p
    ))
    setToast({ message: `${photographer.display_name || 'User'} ${next ? 'is now an admin' : 'is no longer an admin'}`, type: 'success' })
  }

  // v1.7.0: AI tag suggestions run only with this switch on AND a premium
  // plan (sql/128). set_photographer_feature refuses anyone but an admin.
  async function handleToggleAi(photographer) {
    const next = !aiSwitch[photographer.id]
    const { error } = await supabase.rpc('set_photographer_feature', {
      p_photographer_id: photographer.id, p_feature: 'ai_tag_suggestions', p_enabled: next,
    })
    if (error) { setToast({ message: 'Failed to change AI tagging', type: 'error' }); return }
    setAiSwitch(prev => ({ ...prev, [photographer.id]: next }))
    setToast({ message: `AI tagging ${next ? 'on' : 'off'} for ${photographer.display_name || 'this user'}`, type: 'success' })
  }

  async function handleSetTier(photographerId, tierId) {
    try {
      const { error } = await supabase.rpc('admin_set_photographer_tier', {
        p_photographer_id: photographerId,
        p_tier_id: tierId || null,
      })
      if (error) throw error
      setStorage(prev => ({
        ...prev,
        [photographerId]: { ...(prev[photographerId] || {}), photographer_id: photographerId, tier_id: tierId || null }
      }))
      setToast({ message: 'Tier updated', type: 'success' })
    } catch (err) {
      setToast({ message: 'Failed to update tier', type: 'error' })
    }
  }

  async function handleSaveTier({ id, name, storage_gb, price_monthly, allow_premium_features }) {
    if (id) {
      const { data } = await supabase.from('storage_tiers')
        .update({ name, storage_gb, price_monthly, allow_premium_features })
        .eq('id', id).select().single()
      setTiers(prev => prev.map(t => t.id === id ? data : t))
      setToast({ message: 'Tier updated', type: 'success' })
    } else {
      const { data } = await supabase.from('storage_tiers')
        .insert({ name, storage_gb, price_monthly, allow_premium_features }).select().single()
      setTiers(prev => [...prev, data])
      setToast({ message: 'Tier created', type: 'success' })
    }
  }

  function handleAccountChanged(id, patch) {
    setAccounts(prev => ({ ...prev, [id]: { ...prev[id], ...patch } }))
  }

  function handleAccountDeleted(id) {
    setPhotographers(prev => prev.filter(p => p.id !== id))
    setAccounts(prev => { const next = { ...prev }; delete next[id]; return next })
    setStorage(prev => { const next = { ...prev }; delete next[id]; return next })
  }

  const filtered = photographers.filter(p => {
    if (!search) return true
    const q = search.toLowerCase()
    return (p.display_name || p.id).toLowerCase().includes(q) || (accounts[p.id]?.email || '').toLowerCase().includes(q)
  })

  // Client-side pagination over the already-fetched photographer list --
  // unlike zip_jobs (which grows unbounded per download click), the
  // photographer roster is small/bounded (one row per signup), and the
  // storage/gallery-count stats already require fetching every
  // photographer's data in one shot regardless of which page is shown.
  // Real server-side range() pagination here would mean restructuring
  // those joined aggregate queries to scope by a page-window of
  // photographer ids -- not worth it for a bounded admin list; slicing
  // what's already in memory gets the same "don't show 500 rows at
  // once" UX for a fraction of the complexity.
  const pagination = usePagination({ totalCount: filtered.length, initialPageSize: 10, resetKey: search })
  const pageItems = filtered.slice(pagination.from, pagination.to + 1)

  const totalStorage = Object.values(storage).reduce((sum, s) => sum + (s.bytes_used || 0), 0)

  if (loading) return (
    <div className="flex items-center justify-center py-24">
      <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin"
        style={{ borderColor: '#6366f1', borderTopColor: 'transparent' }} />
    </div>
  )

  if (!isAdmin) return null

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold flex items-center gap-2" style={{ color: 'var(--text)' }}>
          <Shield size={20} style={{ color: 'var(--ink-accent, #6366f1)' }} />
          Admin Panel
        </h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--text-muted)' }}>
          Manage users, storage tiers, and platform settings
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'Photographers', value: photographers.length },
          { label: 'Total Storage Used', value: formatBytes(totalStorage) },
          { label: 'Storage Tiers', value: tiers.length },
        ].map(s => (
          <div key={s.label} className="rounded-xl p-4"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
            <p className="text-xl font-bold" style={{ color: 'var(--text)' }}>{s.value}</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{s.label}</p>
          </div>
        ))}
      </div>

      {/* Tabs — dropdown on mobile, buttons on desktop */}
      <div className="md:hidden">
        <select value={tab} onChange={e => setTab(e.target.value)} style={selectStyle}>
          {TABS.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </div>
      <div className="hidden md:flex gap-2">
        {TABS.map(t => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium"
            style={{
              background: tab === t.id ? '#6366f1' : 'var(--surface)',
              color: tab === t.id ? '#fff' : 'var(--text-muted)',
              border: `1px solid ${tab === t.id ? '#6366f1' : 'var(--border)'}`,
              cursor: 'pointer',
            }}>
            <t.icon size={14} />
            {t.label}
          </button>
        ))}
      </div>

      {/* Users tab */}
      {tab === 'users' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search users…"
              className="text-sm px-3 py-2 rounded-lg flex-1 max-w-xs"
              style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }}
            />
            <p className="text-xs shrink-0" style={{ color: 'var(--text-muted)' }}>{filtered.length} users</p>
          </div>

          {accountsError && (
            <p className="text-xs rounded-lg p-3" role="alert" data-testid="admin-accounts-error"
              style={{ background: 'var(--warning-subtle)', color: 'var(--warning)' }}>
              Email and account controls couldn't be loaded. If you just updated, the database migration 167 may not have been run yet.
            </p>
          )}

          <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)' }}>
            {filtered.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No users found</div>
            ) : pageItems.map((p, i) => {
              const storageRow = storage[p.id]
              const tier = tiers.find(t => t.id === storageRow?.tier_id)
              const bytesUsed = storageRow?.bytes_used || 0
              const limitBytes = tier ? tier.storage_gb * 1024 ** 3 : null
              const usagePct = limitBytes ? Math.min(100, (bytesUsed / limitBytes) * 100) : 0

              return (
                <div key={p.id} className="p-4 space-y-3 text-sm"
                  style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none', background: 'var(--surface)' }}>

                  {/* Row 1: name + admin toggle */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium truncate" style={{ color: 'var(--text)' }}>
                        {p.display_name || <span style={{ color: 'var(--text-muted)' }}>No name</span>}
                        {isDisabled(accounts[p.id]) && <span className="ml-2 align-middle"><Badge variant="danger">Disabled</Badge></span>}
                      </p>
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        Joined {formatDate(p.created_at)} · {galleryCounts[p.id] || 0} galleries
                      </p>
                    </div>
                    <button
                      onClick={() => handleToggleAdmin(p)}
                      disabled={p.id === selfId}
                      title={p.id === selfId ? 'You cannot change your own admin access' : undefined}
                      className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium"
                      style={{
                        background: p.is_admin ? 'rgba(var(--tint, 99,102,241),0.12)' : 'var(--surface-raised)',
                        color: p.is_admin ? 'var(--ink-accent, #6366f1)' : 'var(--text-muted)',
                        cursor: p.id === selfId ? 'default' : 'pointer', border: 'none',
                      }}>
                      {p.is_admin ? <><Check size={11} /> Admin</> : 'Not admin'}
                    </button>
                  </div>

                  {/* Row 2: storage + tier */}
                  <div className="flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs mb-1" style={{ color: 'var(--text-muted)' }}>
                        {formatBytes(bytesUsed)}{limitBytes ? ` / ${tier.storage_gb}GB` : ''}
                      </p>
                      {limitBytes && (
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-raised)' }}>
                          <div className="h-full rounded-full"
                            style={{ width: `${usagePct}%`, background: usagePct > 90 ? '#ef4444' : '#6366f1' }} />
                        </div>
                      )}
                    </div>
                    <select
                      value={storageRow?.tier_id || ''}
                      onChange={e => handleSetTier(p.id, e.target.value)}
                      className="text-xs rounded-lg px-2 py-1.5 shrink-0"
                      style={{ background: 'var(--surface-raised)', border: '1px solid var(--border)', color: 'var(--text)', cursor: 'pointer', outline: 'none' }}>
                      <option value="">No tier</option>
                      {tiers.map(t => (
                        <option key={t.id} value={t.id}>{t.name} ({t.storage_gb}GB)</option>
                      ))}
                    </select>
                  </div>

                  {/* Row 3: account (email, sign-in, disable / delete) -- sql/167 */}
                  {accounts[p.id] && (
                    <AccountControls
                      person={p} account={accounts[p.id]} isSelf={p.id === selfId}
                      galleries={galleryCounts[p.id] || 0} bytes={bytesUsed}
                      onChanged={handleAccountChanged} onDeleted={handleAccountDeleted}
                      onToast={(message, type) => setToast({ message, type })}
                    />
                  )}

                  {/* Row 4: AI tag suggestions -- needs this switch AND a premium plan (sql/128) */}
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      AI tag suggestions
                      {aiSwitch[p.id] && !tier?.allow_premium_features && (
                        <span style={{ color: 'var(--ink-amber, #b45309)' }}> · on, but their plan isn't premium, so it won't run</span>
                      )}
                    </p>
                    <button
                      onClick={() => handleToggleAi(p)}
                      data-testid={`admin-ai-toggle-${p.id}`}
                      aria-pressed={!!aiSwitch[p.id]}
                      aria-label={`AI tag suggestions for ${p.display_name || 'this user'}`}
                      className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium"
                      style={{
                        background: aiSwitch[p.id] ? 'rgba(var(--tint, 99,102,241),0.12)' : 'var(--surface-raised)',
                        color: aiSwitch[p.id] ? 'var(--ink-accent, #6366f1)' : 'var(--text-muted)',
                        cursor: 'pointer', border: 'none',
                      }}>
                      {aiSwitch[p.id] ? <><Check size={11} /> On</> : 'Off'}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>

          <PaginationFooter
            page={pagination.page} setPage={pagination.setPage}
            pageSize={pagination.pageSize} setPageSize={pagination.setPageSize}
            totalPages={pagination.totalPages} rangeStart={pagination.rangeStart} rangeEnd={pagination.rangeEnd}
            totalCount={filtered.length}
          />
        </div>
      )}

      {/* Tiers tab */}
      {tab === 'tiers' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              onClick={() => setTierModal({})}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium"
              style={{ background: '#6366f1', color: '#fff', cursor: 'pointer' }}>
              <Plus size={14} /> New Tier
            </button>
          </div>

          <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)' }}>
            {tiers.map((tier, i) => {
              const userCount = Object.values(storage).filter(s => tier && s.tier_id === tier.id).length
              return (
                <div key={tier.id} className="flex items-center gap-4 px-4 py-3 text-sm"
                  style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none', background: 'var(--surface)' }}>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium" style={{ color: 'var(--text)' }}>{tier.name}</p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {tier.storage_gb}GB · {tier.price_monthly === 0 ? 'Free' : `$${Number(tier.price_monthly).toFixed(2)}/mo`} · {userCount} users
                    </p>
                  </div>
                  <button
                    onClick={() => setTierModal(tier)}
                    className="p-1.5 rounded-lg shrink-0"
                    style={{ background: 'var(--surface-raised)', cursor: 'pointer' }}>
                    <Pencil size={13} style={{ color: 'var(--text-muted)' }} />
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* AI usage tab (v1.7.0) */}
      {tab === 'ai' && <AdminAiUsage />}

      {tierModal !== null && (
        <TierModal tier={tierModal} onSave={handleSaveTier} onClose={() => setTierModal(null)} />
      )}

      {toast && (
        <div className="fixed bottom-6 right-6 z-50">
          <Toast message={toast.message} type={toast.type} onDismiss={() => setToast(null)} />
        </div>
      )}
    </div>
  )
}
