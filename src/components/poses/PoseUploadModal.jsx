import { useRef, useState } from 'react'
import { Upload, Check, AlertCircle } from 'lucide-react'
import Modal from '../ui/Modal.jsx'
import Button from '../ui/Button.jsx'
import TagInput from '../ui/TagInput.jsx'
import { uploadPose } from '../../utils/poseApi.js'

// Upload poses: pick files, optionally choose folders and tags for the whole
// batch, then each file is resized to 1200px WebP in the browser and
// uploaded, three at a time. When a folder is open in the library it's
// ticked here to begin with.
const RAW_EXT = /\.(cr2|cr3|nef|nrw|arw|sr2|dng|raf|orf|rw2|pef|srw)$/i
const CONCURRENCY = 3

export default function PoseUploadModal({ folders, initialFolderIds = [], allTags, onUploaded, onClose }) {
  const [files, setFiles] = useState([])            // { file, status: 'ready'|'uploading'|'done'|'error', error }
  const [folderIds, setFolderIds] = useState(initialFolderIds)
  const [tags, setTags] = useState([])
  const [running, setRunning] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef(null)

  function addFiles(list) {
    const next = [...list].map(file => RAW_EXT.test(file.name)
      ? { file, status: 'error', error: 'RAW files can’t be read in the browser. Export a JPEG first.' }
      : !file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)
        ? { file, status: 'error', error: 'Not an image.' }
        : { file, status: 'ready' })
    setFiles(prev => [...prev.filter(f => f.status !== 'done'), ...next])
  }

  function setStatus(index, patch) {
    setFiles(prev => prev.map((f, i) => i === index ? { ...f, ...patch } : f))
  }

  async function handleUpload() {
    setRunning(true)
    const queue = files.map((f, i) => ({ ...f, i })).filter(f => f.status === 'ready')
    async function worker() {
      while (queue.length) {
        const item = queue.shift()
        setStatus(item.i, { status: 'uploading' })
        try {
          const pose = await uploadPose(item.file, { folderIds, tags })
          setStatus(item.i, { status: 'done' })
          onUploaded(pose)
        } catch (err) {
          setStatus(item.i, { status: 'error', error: err.message || 'Upload failed' })
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker))
    setRunning(false)
  }

  const ready = files.filter(f => f.status === 'ready').length
  const done = files.filter(f => f.status === 'done').length
  const finished = files.length > 0 && !running && ready === 0

  return (
    <Modal title="Upload poses" onClose={running ? () => {} : onClose} size="md">
      <div className="space-y-4" data-testid="pose-upload-modal">
        <button type="button" onClick={() => inputRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files) }}
          disabled={running}
          className="w-full flex flex-col items-center gap-1 rounded-xl p-5"
          style={{ border: `2px dashed ${dragOver ? '#6366f1' : '#c7d2fe'}`, background: 'rgba(99,102,241,0.04)', color: '#3730a3', cursor: 'pointer' }}>
          <Upload size={20} />
          <span className="text-sm font-medium">Drop photos here or choose files</span>
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>JPEG, PNG or WebP. Each is resized to 1200 px and saved as WebP before it uploads.</span>
        </button>
        <input ref={inputRef} type="file" accept="image/*" multiple hidden data-testid="pose-file-input"
          onChange={e => { addFiles(e.target.files); e.target.value = '' }} />

        {files.length > 0 && (
          <ul className="space-y-1" style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 220, overflowY: 'auto' }}>
            {files.map((f, i) => (
              <li key={i} className="flex items-center gap-2 py-1.5 text-sm" style={{ borderBottom: '1px solid var(--border)' }}>
                <span className="flex-1 min-w-0 truncate" style={{ color: 'var(--text)' }}>{f.file.name}</span>
                {f.status === 'ready' && <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Ready</span>}
                {f.status === 'uploading' && <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Uploading…</span>}
                {f.status === 'done' && <span className="flex items-center gap-1 text-xs" style={{ color: 'var(--success)' }}><Check size={12} />Done</span>}
                {f.status === 'error' && <span className="flex items-center gap-1 text-xs text-right" style={{ color: 'var(--danger)', maxWidth: '60%' }}><AlertCircle size={12} className="shrink-0" />{f.error}</span>}
              </li>
            ))}
          </ul>
        )}

        <div className="space-y-3 rounded-xl p-3" style={{ background: 'var(--bg-subtle)' }}>
          {folders.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium" style={{ color: 'var(--text)', margin: 0 }}>Add to folders</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {folders.map(folder => (
                  <label key={folder.id} className="flex items-center gap-1.5 text-sm" style={{ color: 'var(--text)', cursor: 'pointer' }}>
                    <input type="checkbox" checked={folderIds.includes(folder.id)} disabled={running}
                      onChange={e => setFolderIds(prev => e.target.checked ? [...prev, folder.id] : prev.filter(id => id !== folder.id))}
                      style={{ width: 16, height: 16, accentColor: '#6366f1' }} />
                    {folder.name}
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <p className="text-xs font-medium" style={{ color: 'var(--text)', margin: 0 }}>Add tags to all of these (optional)</p>
            <TagInput value={tags} onChange={setTags} allTags={allTags} placeholder="e.g. couple, outdoor" />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <p className="flex-1 text-xs" style={{ color: 'var(--text-secondary)', margin: 0 }}>
            {files.length === 0 ? 'No files chosen yet' : `${done} uploaded · ${ready} ready`}
          </p>
          {finished ? (
            <Button onClick={onClose}>Done</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={onClose} disabled={running}>Cancel</Button>
              <Button onClick={handleUpload} disabled={running || ready === 0}>
                {running ? 'Uploading…' : ready ? `Upload ${ready} pose${ready === 1 ? '' : 's'}` : 'Upload'}
              </Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
