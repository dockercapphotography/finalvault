import { Folder, MoreVertical, Lock } from 'lucide-react'
import PortalMenu from '../ui/PortalMenu.jsx'

// A folder on the Pose Library home page. Same card as the Gallery folders
// (cover on top, a "Folder" tag, a ⋮ menu, name, count, created date).
//
// The cover is the folder's own cover when it has one (customCover: a
// picture and its focus point), otherwise a 2x2 collage of its newest poses,
// otherwise a folder icon. "All poses" and "Not in a folder" use the same
// card without the tag, menu or date.

function Cover({ poses, previewUrls, customCover, lock }) {
  // A locked folder shows no pictures at all, just the lock.
  if (lock === 'locked') {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2">
        <Lock size={30} style={{ color: 'var(--text-muted)', opacity: 0.5 }} />
      </div>
    )
  }
  // A folder with its own cover shows only that, blank while it loads.
  if (customCover) {
    if (!customCover.url) return null
    return (
      <img src={customCover.url} alt="" draggable={false}
        style={{
          width: '100%', height: '100%', objectFit: 'cover', display: 'block',
          objectPosition: `${(customCover.focusX ?? 0.5) * 100}% ${(customCover.focusY ?? 0.5) * 100}%`,
        }} />
    )
  }
  if (poses.length === 0) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2">
        <Folder size={32} style={{ color: 'var(--text-muted)', opacity: 0.35 }} />
      </div>
    )
  }
  const cells = [...poses.slice(0, 4), null, null, null, null].slice(0, 4)
  return (
    <div className="w-full h-full grid grid-cols-2 grid-rows-2 gap-0.5 p-0.5">
      {cells.map((pose, i) => {
        const url = pose ? previewUrls[pose.id] : null
        return (
          <div key={pose ? pose.id : `blank-${i}`} className="overflow-hidden"
            style={{
              background: 'var(--surface)',
              borderRadius: i === 0 ? '6px 0 0 0' : i === 1 ? '0 6px 0 0' : i === 2 ? '0 0 0 6px' : '0 0 6px 0',
            }}>
            {url
              ? <img src={url} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
              : <div style={{ width: '100%', height: '100%', background: 'var(--surface-raised)' }} />}
          </div>
        )
      })}
    </div>
  )
}

export default function PoseFolderCard({
  name, countLine, createdAt = null, poses = [], previewUrls = {}, customCover = null,
  showTag = false, lock = null, menuItems = null, menuLabel = 'Folder menu', onOpen, testId = 'pose-folder-card',
}) {
  return (
    <div
      role="button" tabIndex={0} data-testid={testId}
      className="rounded-xl overflow-visible relative cursor-pointer transition-all hover:shadow-md"
      style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
      onClick={onOpen}
      onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen() }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--border-strong)' }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border)' }}
    >
      <div className="aspect-[4/3] relative overflow-hidden rounded-t-xl" style={{ background: 'var(--surface-raised)' }}>
        <Cover poses={poses} previewUrls={previewUrls} customCover={customCover} lock={lock} />
        {showTag && (
          <div className="absolute bottom-2 left-2 flex items-center gap-1.5 px-2 py-1 rounded-full"
            style={{ background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(4px)' }}>
            {lock ? <Lock size={11} style={{ color: '#fff' }} /> : <Folder size={11} style={{ color: '#fff' }} />}
            <span className="text-xs font-medium" style={{ color: '#fff' }}>{lock ? 'Locked' : 'Folder'}</span>
          </div>
        )}
      </div>

      {/* Outside the cover's overflow-hidden box so the menu isn't clipped. */}
      {menuItems && (
        <div className="absolute top-2 right-2" onClick={e => e.stopPropagation()}>
          <PortalMenu
            trigger={<MoreVertical size={13} />}
            triggerClassName="w-7 h-7 rounded-full flex items-center justify-center"
            triggerStyle={{ background: 'rgba(0,0,0,0.35)', color: '#fff', cursor: 'pointer', backdropFilter: 'blur(4px)' }}
            triggerLabel={menuLabel}
            items={menuItems}
          />
        </div>
      )}

      <div className="px-4 py-3">
        <h3 className="text-sm font-medium truncate" style={{ color: 'var(--text)' }}>{name}</h3>
        <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>{countLine}</p>
        {createdAt && (
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)', opacity: 0.6 }}>
            Created {new Date(createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
          </p>
        )}
      </div>
    </div>
  )
}
