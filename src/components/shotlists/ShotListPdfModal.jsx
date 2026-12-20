import { useEffect, useState } from 'react'
import { FileDown } from 'lucide-react'
import Modal from '../ui/Modal.jsx'
import Button from '../ui/Button.jsx'
import Toggle from '../ui/Toggle.jsx'
import { supabase } from '../../supabaseClient.js'
import { buildShotListPdf, shotListPdfFilename } from '../../utils/shotListPdf.js'

// Download the shot list as a PDF for shoot day (v1.7.0 step 10). The
// card hands over its groups already in order (sections, then "From
// clients"), each item as { id, name, note, favoritedBy, imageUrl() }.
//
//   session   the session row (name, session_date)
//   groups    [{ title, items }]
//   onClose, onToast
export default function ShotListPdfModal({ session, groups, onClose, onToast }) {
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [studioName, setStudioName] = useState('')
  const [progress, setProgress] = useState(null) // null idle, { done, total } working
  const [error, setError] = useState('')

  const poseCount = groups.reduce((n, g) => n + g.items.length, 0)
  const favoriteCount = groups.reduce((n, g) => n + g.items.filter(i => i.favoritedBy.length).length, 0)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return
      const { data } = await supabase.from('photographers').select('business_name, display_name').eq('id', user.id).single()
      if (!cancelled) setStudioName(data?.business_name || data?.display_name || '')
    })()
    return () => { cancelled = true }
  }, [])

  async function handleDownload() {
    setError('')
    const picked = groups.map(g => ({ ...g, items: favoritesOnly ? g.items.filter(i => i.favoritedBy.length) : g.items }))
    const total = picked.reduce((n, g) => n + g.items.length, 0)
    setProgress({ done: 0, total })
    try {
      // Photos the card hasn't loaded yet are fetched here.
      const resolved = await Promise.all(picked.map(async g => ({
        title: g.title,
        items: await Promise.all(g.items.map(async i => ({ ...i, imageUrl: await i.imageUrl().catch(() => null) }))),
      })))
      const blob = await buildShotListPdf({
        studioName,
        sessionName: session.name,
        sessionDate: session.session_date,
        groups: resolved,
        favoritesOnly,
        onProgress: (done, t) => setProgress({ done, total: t }),
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = shotListPdfFilename(session.name, favoritesOnly)
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      onToast?.({ message: 'Shot list PDF downloaded', type: 'success' })
      onClose()
    } catch (err) {
      console.error('Shot list PDF failed:', err)
      setError('The PDF couldn’t be made. Try again in a moment.')
      setProgress(null)
    }
  }

  const working = !!progress
  return (
    <Modal title="Download PDF" onClose={working ? () => {} : onClose} size="sm">
      <div className="space-y-4" data-testid="shot-list-pdf">
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          A list for shoot day: each pose with its photo, your note, who favorited it and a box to tick off, grouped by section.
        </p>
        <Toggle
          checked={favoritesOnly}
          onChange={setFavoritesOnly}
          label="Favorites only"
          description={favoriteCount
            ? `Just the ${favoriteCount} pose${favoriteCount === 1 ? '' : 's'} someone favorited (of ${poseCount}).`
            : 'Nobody has favorited a pose yet.'}
          testId="shot-list-pdf-favorites"
        />
        {error && <p className="text-sm" style={{ color: 'var(--danger)' }}>{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={working}>Cancel</Button>
          <Button onClick={handleDownload} disabled={working || (favoritesOnly ? !favoriteCount : !poseCount)}>
            <FileDown size={14} />
            {working ? `Preparing ${progress.done} of ${progress.total}…` : 'Download PDF'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
