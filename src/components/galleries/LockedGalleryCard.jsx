import { useState } from 'react'
import { Lock } from 'lucide-react'
import PinDialog from '../poses/PoseUnlock.jsx'
import { formatDate } from '../../utils/formatters.js'

// v1.7.3: what the home page shows for a locked gallery while the account is
// locked. Just the title, client and date: no photo, no menu, no link. Click
// to enter the PIN; the page then reloads with the real card.
export default function LockedGalleryCard({ gallery }) {
  const [asking, setAsking] = useState(false)
  const meta = [gallery.client_name, gallery.event_date ? formatDate(gallery.event_date) : null].filter(Boolean).join(' · ')
  return (
    <>
      <button
        type="button"
        onClick={() => setAsking(true)}
        data-testid="locked-gallery-card"
        data-gallery-id={gallery.id}
        className="text-left transition-all hover:shadow-md w-full"
        style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '0.75rem', overflow: 'hidden', cursor: 'pointer', padding: 0 }}
      >
        <div className="aspect-[4/3] flex flex-col items-center justify-center gap-2" style={{ background: 'var(--surface-raised)' }}>
          <Lock size={26} style={{ color: 'var(--text-muted)' }} />
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Locked</span>
        </div>
        <div className="p-4">
          <h3 className="font-medium text-sm truncate mb-0.5" style={{ color: 'var(--text)' }}>{gallery.title}</h3>
          {meta && <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{meta}</p>}
        </div>
      </button>
      {asking && (
        <PinDialog mode="enter" title="Enter your PIN" description={`To open “${gallery.title}”.`} onClose={() => setAsking(false)} />
      )}
    </>
  )
}
