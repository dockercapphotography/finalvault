import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Button from '../ui/Button.jsx'
import Modal from '../ui/Modal.jsx'
import { getGalleries } from '../../utils/galleryApi.js'

// From a session to the gallery its photos are in, where they are matched and sent.
export default function SendPhotos({ session, onClose }) {
  const navigate = useNavigate()
  const [galleries, setGalleries] = useState(null) // false: could not load
  const [query, setQuery] = useState('')
  useEffect(() => { getGalleries().then(setGalleries, () => setGalleries(false)) }, [])
  const linked = new Set((session.linked || []).map(g => g.gallery_id))
  const q = query.trim().toLowerCase()
  const list = (galleries || []).filter(g => !q || `${g.title} ${g.event_name || ''}`.toLowerCase().includes(q)).sort((a, b) => linked.has(b.id) - linked.has(a.id))
  return (
    <Modal title="Which gallery are the edited photos in?" onClose={onClose}>
      <div className="flex flex-col gap-3" data-testid="send-photos">
        <p className="text-sm" style={{ margin: 0, color: 'var(--text-secondary)' }}>Each photo goes to the person in it. Not uploaded yet? <Link to="/galleries/new" style={{ color: 'var(--accent-ink, var(--accent))' }}>Make a gallery</Link> and press Send to people there.</p>
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search galleries" aria-label="Search galleries" className="text-sm rounded-lg px-3 py-2" style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)' }} />
        {galleries === false && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>Your galleries couldn&rsquo;t be loaded.</p>}
        <div className="overflow-y-auto flex flex-col" style={{ height: 300 }}>
          {list.slice(0, 60).map(g => (
            <div key={g.id} className="flex items-center gap-3 py-2 text-sm" style={{ borderBottom: '1px solid var(--border)', color: 'var(--text)' }}>
              <span className="flex-1 min-w-0"><span className="block font-medium truncate">{g.title}</span><span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>{g.image_count?.[0]?.count ?? 0} photos{linked.has(g.id) ? ', linked to this session' : ''}</span></span>
              <Button size="sm" variant="secondary" onClick={() => navigate(`/galleries/${g.id}/people?session=${session.id}`)}>Choose</Button>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  )
}
