import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Copy, Download, GalleryHorizontal, ImagePlus, Images, Pencil, Redo2, Trash2, Undo2, Upload, X } from 'lucide-react'
import Button from '../components/ui/Button.jsx'
import PortalMenu from '../components/ui/PortalMenu.jsx'
import RenameModal from '../components/ui/RenameModal.jsx'
import Modal from '../components/ui/Modal.jsx'
import { IconButton } from '../components/tools/controls.jsx'
import GalleryPhotoPicker from '../components/tools/GalleryPhotoPicker.jsx'
import CollageCanvas from '../components/collage/CollageCanvas.jsx'
import CollagePanel, { PresetGrid } from '../components/collage/CollagePanel.jsx'
import PhotoThumb from '../components/collage/PhotoThumb.jsx'
import CollageExport from '../components/collage/CollageExport.jsx'
import { CollageEditor as Editor, SPLIT } from '../components/collage/editor.js'
import { SIZES, sizeKey } from '../components/collage/engine.js'
import { PHOTO_ACCEPT } from '../components/collage/photos.js'
import { duplicateProject } from '../components/collage/store.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { APP_HEIGHT, useAppHeight } from '../hooks/useAppHeight.js'

// The fonts a collage can use. Loaded only here, not on every page.
const FONT_LINK = 'https://fonts.googleapis.com/css2?family=Anton&family=Bangers&family=Bebas+Neue&family=Courier+Prime&family=Montserrat:wght@700&family=Permanent+Marker&family=Playfair+Display:wght@600&display=swap'
function useCollageFonts() {
  useEffect(() => {
    if (document.querySelector('link[data-collage-fonts]')) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = FONT_LINK
    link.dataset.collageFonts = ''
    document.head.append(link)
  }, [])
}

function StripPhoto({ photo, used, editor }) {
  return (
    <div className="relative shrink-0 group" data-testid="collage-strip-photo">
      <button type="button" draggable title={photo.name} aria-label={`Place ${photo.name}`} onClick={() => editor.put(photo.id)}
        onDragStart={e => { e.dataTransfer.setData('text/x-collage-photo', photo.id); e.dataTransfer.effectAllowed = 'move' }}
        className="block rounded-lg overflow-hidden w-12 h-12 md:w-15 md:h-15"
        style={{ padding: 0, border: 'none', background: 'var(--surface-raised)', opacity: used ? 0.4 : 1 }}>
        <PhotoThumb photo={photo} />
      </button>
      <button type="button" aria-label={`Remove ${photo.name}`} title="Remove from this collage" onClick={() => editor.removePhoto(photo.id)}
        className="absolute top-1 right-1 flex items-center justify-center rounded-full md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
        style={{ width: 20, height: 20, padding: 0, border: 'none', background: 'var(--surface)', color: 'var(--text)', boxShadow: '0 1px 3px rgba(0,0,0,0.3)' }}>
        <X size={12} />
      </button>
    </div>
  )
}

// Buttons above the collage: the sizes being exported together, and slides.
function ViewBar({ editor }) {
  const { S, collage } = editor
  if (!S.set.length && S.slides < 2) return null
  const current = `${collage.slideW}x${S.H}`
  const group = 'flex items-center gap-0.5 p-1 rounded-xl'
  const pill = on => ({ height: 32, padding: '0 12px', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 500, background: on ? 'var(--accent)' : 'transparent', color: on ? 'var(--accent-fg)' : 'var(--text)' })
  return (
    <div className="flex flex-wrap justify-center gap-2 px-3 pt-3 shrink-0">
      {S.set.length > 0 && (
        <div className={group} style={{ background: 'var(--surface)' }} role="group" aria-label="Export sizes">
          {S.set.map(key => {
            const size = SIZES.find(s => sizeKey(s) === key)
            return <button key={key} type="button" aria-pressed={key === current} style={pill(key === current)} onClick={() => editor.setSize(size.w, size.h)}>{size.short}</button>
          })}
        </div>
      )}
      {S.slides > 1 && (
        <div className={group} style={{ background: 'var(--surface)' }} role="group" aria-label="Slides">
          <IconButton size={32} icon={ChevronLeft} label="Previous slide" disabled={editor.slide === 0} onClick={() => editor.showSlide(Math.max(0, editor.slide - 1))} />
          <span className="text-sm text-center" style={{ minWidth: 88, color: 'var(--text)' }}>{editor.slide < 0 ? `${S.slides} slides` : `Slide ${editor.slide + 1} of ${S.slides}`}</span>
          <IconButton size={32} icon={ChevronRight} label="Next slide" disabled={editor.slide === S.slides - 1} onClick={() => editor.showSlide(editor.slide + 1)} />
          <button type="button" aria-pressed={editor.slide < 0} style={pill(editor.slide < 0)} onClick={() => editor.showSlide(-1)}>All</button>
        </div>
      )}
    </div>
  )
}

function Welcome({ editor, onGallery, onUpload, onSplit }) {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto flex p-4 md:p-6">
      <div className="m-auto w-full rounded-2xl p-5 md:p-9 text-center" style={{ maxWidth: 580, background: 'var(--surface)', boxShadow: '0 1px 3px rgba(0,0,0,0.12), 0 10px 34px rgba(0,0,0,0.12)' }} data-testid="collage-welcome">
        <div className="flex flex-col items-center gap-2 rounded-xl px-4 py-8" style={{ border: '2px dashed var(--border-strong)' }}>
          <ImagePlus size={32} strokeWidth={1.5} style={{ color: 'var(--text-secondary)' }} />
          <h2 className="text-xl font-semibold" style={{ margin: 0, color: 'var(--text)' }}>Add your photos</h2>
          <div className="flex flex-wrap justify-center gap-2 mt-2">
            <Button onClick={onGallery}><Images size={15} />Choose from a gallery</Button>
            <Button variant="secondary" onClick={onUpload}><Upload size={15} />Upload photos</Button>
          </div>
          <p className="text-sm" style={{ margin: '4px 0 0', color: 'var(--text-secondary)' }}>You can also drop files here. JPG, PNG, WEBP or camera RAW.</p>
        </div>
        <button type="button" onClick={onSplit} className="fv-ghost flex items-center gap-3 w-full text-left rounded-xl mt-3 p-3" style={{ background: 'none', border: '1px solid var(--border)', color: 'var(--text)' }}>
          <GalleryHorizontal size={22} strokeWidth={1.6} className="shrink-0" style={{ color: 'var(--accent)' }} />
          <span className="text-sm"><span className="block font-medium">Split one photo into a carousel</span><span style={{ color: 'var(--text-secondary)' }}>Cuts a wide photo into slides that line up when people swipe.</span></span>
        </button>
        <h3 className="text-sm font-semibold mt-6 mb-2" style={{ color: 'var(--text)' }}>Start with a layout</h3>
        <div className="hidden md:block"><PresetGrid editor={editor} columns={10} /></div>
        <div className="md:hidden"><PresetGrid editor={editor} /></div>
      </div>
    </div>
  )
}

// Shown when the saved collage is no longer the one this page opened.
function ConflictModal({ editor, onReload }) {
  const navigate = useNavigate()
  const [state, setState] = useState('') // '' | 'busy' | 'failed'
  const deleted = editor.conflict === 'deleted'
  async function copy() {
    setState('busy')
    try {
      navigate(`/tools/collage/${await editor.saveCopy()}`, { replace: true })
    } catch {
      setState('failed')
    }
  }
  return (
    <Modal title={deleted ? 'This collage was deleted' : 'This collage was changed somewhere else'} size="sm" closable={false} onClose={() => {}}>
      <p className="text-sm" style={{ margin: '0 0 16px', color: 'var(--text-secondary)' }}>
        {deleted ? 'It was deleted in another tab or on another device. You can keep what you have here as a new collage.'
          : 'A newer version was saved in another tab or on another device. Your last changes here are not saved yet.'}
      </p>
      {state === 'failed' && <p role="alert" className="text-sm" style={{ margin: '0 0 16px', color: 'var(--danger)' }}>That didn&rsquo;t work. Check your connection and try again.</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" disabled={state === 'busy'} onClick={deleted ? () => navigate('/tools/collage') : onReload}>{deleted ? 'Your collages' : 'Open newer version'}</Button>
        <Button disabled={state === 'busy'} onClick={copy}>{state === 'busy' ? 'Saving…' : 'Keep mine as a copy'}</Button>
      </div>
    </Modal>
  )
}

function OpenCollage({ editor, onReload }) {
  const navigate = useNavigate()
  const version = useSyncExternalStore(editor.subscribe, editor.getVersion)
  const phone = useMediaQuery('(max-width: 767px)')
  const fileRef = useRef(null)
  const pickFor = useRef(-1)
  const [picker, setPicker] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [leaving, setLeaving] = useState(false)
  useDocumentTitle(editor.name)

  const openPicker = useCallback(cell => { pickFor.current = cell; setPicker(true) }, [])
  const upload = files => { setPicker(false); editor.addFiles(files, pickFor.current) }

  useEffect(() => {
    function onKey(e) {
      if (!(e.metaKey || e.ctrlKey) || /^(text|number|textarea)$/.test(e.target.type)) return
      const k = e.key.toLowerCase()
      if (k !== 'z' && k !== 'y') return
      e.preventDefault()
      if (k === 'y' || e.shiftKey) editor.redo()
      else editor.undo()
    }
    function onPaste(e) {
      if (e.clipboardData.files.length) editor.addFiles(e.clipboardData.files, editor.sel)
    }
    const onHide = () => { if (document.hidden) editor.flush() }
    const onUnload = e => { if (editor.busy) e.preventDefault() }
    window.addEventListener('beforeunload', onUnload)
    document.addEventListener('keydown', onKey)
    document.addEventListener('paste', onPaste)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('paste', onPaste)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [editor])

  if (editor.status === 'loading') {
    return <div className="flex-1 flex items-center justify-center"><div className="w-6 h-6 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} /></div>
  }
  if (editor.status === 'notfound' || editor.status === 'failed') {
    const failed = editor.status === 'failed'
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-6">
        <h1 className="text-lg font-semibold" style={{ margin: 0, color: 'var(--text)' }}>{failed ? 'This collage couldn’t be loaded' : 'This collage can’t be found'}</h1>
        <p className="text-sm" style={{ margin: 0, maxWidth: 420, color: 'var(--text-secondary)' }}>{failed ? 'Check your connection and try again.' : 'It may have been deleted.'}</p>
        <Button onClick={failed ? onReload : () => navigate('/tools/collage')}>{failed ? 'Try again' : 'Your collages'}</Button>
      </div>
    )
  }

  const empty = !editor.pics.size
  const used = new Set(editor.collage.placed())
  const saveText = editor.saveState === 'saved' && editor.uploading ? 'Saving…' : { saving: 'Saving…', saved: 'Saved', error: 'Not saved' }[editor.saveState]

  async function leave() {
    await editor.flush()
    if (editor.conflict) return
    if (editor.saveState === 'error') setLeaving(true)
    else navigate('/tools/collage')
  }
  async function duplicate() {
    await editor.write()
    if (editor.saveState === 'error') return
    try {
      navigate(`/tools/collage/${await duplicateProject(editor.id)}`)
    } catch {
      editor.say("The copy couldn't be made. Check your connection and try again.", { bad: true })
    }
  }
  async function remove() {
    try {
      await editor.remove()
      navigate('/tools/collage', { replace: true })
    } catch {
      setDeleting(false)
      editor.say("The collage couldn't be deleted. Check your connection and try again.", { bad: true })
    }
  }

  return (
    <>
      <header className="flex items-center gap-1 shrink-0" style={{ height: phone ? 56 : 64, padding: phone ? '0 12px 0 4px' : '0 24px 0 12px', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
        <IconButton icon={ArrowLeft} iconSize={18} size={phone ? 44 : 36} label="Back to your collages" onClick={leave} />
        {!phone && <h1 className="text-base font-semibold ml-1" style={{ margin: 0, color: 'var(--text)' }}>Collage</h1>}
        <div className="min-w-0 flex-1 flex">
          <PortalMenu mobileList triggerLabel="Collage options" triggerTestId="collage-menu"
            triggerClassName="flex items-center gap-1.5 text-sm min-w-0 px-2 py-1.5 rounded-lg"
            triggerStyle={{ background: 'none', color: phone ? 'var(--text)' : 'var(--text-secondary)', fontWeight: phone ? 600 : 400, maxWidth: '100%', cursor: 'pointer' }}
            trigger={<><span className="truncate" style={{ maxWidth: phone ? 130 : 320 }}>{editor.name}</span><ChevronDown size={14} className="shrink-0" /></>}
            items={[
              { label: 'Rename', icon: <Pencil size={13} />, onClick: () => setRenaming(true) },
              ...(empty ? [] : [{ label: 'Duplicate', icon: <Copy size={13} />, onClick: duplicate }]),
              { label: 'Delete', icon: <Trash2 size={13} />, danger: true, onClick: () => setDeleting(true) },
            ]} />
        </div>
        {!phone && <span className="text-xs mr-2" style={{ color: editor.saveState === 'error' ? 'var(--danger)' : 'var(--text-secondary)' }} data-testid="collage-save-state">{saveText}</span>}
        <IconButton icon={Undo2} size={phone ? 44 : 36} label="Undo" disabled={!editor.past.length} onClick={() => editor.undo()} />
        <IconButton icon={Redo2} size={phone ? 44 : 36} label="Redo" disabled={!editor.future.length} onClick={() => editor.redo()} />
        <Button className="ml-1" disabled={!editor.collage.hasPhotos || editor.loading > 0} onClick={() => setExporting(true)}>
          {!phone && <Download size={15} />}<span data-testid="collage-export-open">{editor.loading > 0 ? 'Loading…' : 'Export'}</span>
        </Button>
      </header>

      <div className="relative flex-1 min-h-0 flex flex-col md:flex-row" onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); if (e.dataTransfer.files.length) editor.addFiles(e.dataTransfer.files) }}>
        <div className="flex-1 min-w-0 min-h-0 flex flex-col relative" style={{ background: 'var(--border-strong)' }}>
          {empty ? <Welcome editor={editor} onGallery={() => openPicker(-1)} onSplit={() => openPicker(SPLIT)} onUpload={() => { pickFor.current = -1; fileRef.current.click() }} /> : (
            <>
              <ViewBar editor={editor} />
              <CollageCanvas editor={editor} version={version} onPickFor={openPicker} />
              <div className="flex items-center gap-2 overflow-x-auto shrink-0 px-3 py-2 md:px-4 md:py-3" style={{ background: 'var(--surface)', borderTop: '1px solid var(--border)' }}>
                <button type="button" onClick={() => openPicker(-1)} data-testid="collage-add" className="fv-ghost flex flex-col items-center justify-center gap-1 rounded-lg text-xs font-medium shrink-0 h-12 w-14 md:h-15 md:w-20"
                  style={{ border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text)' }}>
                  <Images size={16} />{phone ? 'Add' : 'Add photos'}
                </button>
                {[...editor.pics.values()].map(p => <StripPhoto key={p.id} photo={p} used={used.has(p.id)} editor={editor} />)}
              </div>
            </>
          )}
        </div>
        {!empty && (
          <aside aria-label="Settings" className="overflow-y-auto shrink-0" data-testid="collage-panel"
            style={{ background: 'var(--surface)', ...(phone ? { height: '44%', borderTop: '1px solid var(--border)' } : { width: 320, borderLeft: '1px solid var(--border)' }) }}>
            <CollagePanel editor={editor} onPickFor={openPicker} />
          </aside>
        )}
        {/* At the bottom of the settings, the one place where it covers neither
            the collage nor the photos in the strip. */}
        {editor.message && (
          <div role="status" data-testid="collage-message" className="absolute z-20 flex items-center gap-3 rounded-xl text-sm shadow-lg"
            style={{
              bottom: 'calc(12px + env(safe-area-inset-bottom))', right: 12, padding: '4px 4px 4px 14px',
              ...(phone ? { left: 12 } : { width: 296 }),
              background: editor.message.bad ? '#92400e' : '#111827', color: '#fff',
            }}>
            <span className="flex-1 min-w-0" style={{ padding: '6px 0' }}>{editor.message.text}</span>
            {editor.message.undo && <button type="button" onClick={editor.message.undo} className="font-semibold underline shrink-0" style={{ background: 'none', border: 'none', padding: '8px 4px', color: 'inherit' }}>Undo</button>}
            <button type="button" aria-label="Close message" onClick={() => editor.hush()} className="flex items-center justify-center shrink-0" style={{ width: 32, height: 32, padding: 0, background: 'none', border: 'none', color: 'inherit', opacity: 0.8 }}><X size={15} /></button>
          </div>
        )}
      </div>

      <input ref={fileRef} type="file" multiple accept={PHOTO_ACCEPT} className="hidden" data-testid="collage-file"
        onChange={e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) upload(files) }} />
      {picker && (
        <GalleryPhotoPicker existing={new Set(editor.pics.keys())} accept={PHOTO_ACCEPT} onClose={() => setPicker(false)} onUpload={upload}
          onAdd={rows => { setPicker(false); editor.addGalleryPhotos(rows, pickFor.current) }} />
      )}
      {exporting && <CollageExport editor={editor} version={version} onClose={() => setExporting(false)} />}
      <RenameModal open={renaming} value={editor.name} title="Rename collage" onSave={async n => editor.rename(n)} onClose={() => setRenaming(false)} />
      {editor.conflict && <ConflictModal editor={editor} onReload={onReload} />}
      {leaving && !editor.conflict && (
        <Modal title="Leave without saving?" size="sm" onClose={() => setLeaving(false)}>
          <p className="text-sm" style={{ margin: '0 0 16px', color: 'var(--text-secondary)' }}>Your last changes couldn&rsquo;t be saved. Check your connection. They are lost if you leave now.</p>
          <div className="flex justify-end gap-2"><Button variant="danger" onClick={() => navigate('/tools/collage')}>Leave</Button><Button onClick={() => setLeaving(false)}>Stay here</Button></div>
        </Modal>
      )}
      {deleting && (
        <Modal title="Delete this collage?" size="sm" onClose={() => setDeleting(false)}>
          <p className="text-sm" style={{ margin: '0 0 16px', color: 'var(--text-secondary)' }}>It can&rsquo;t be brought back. Your gallery photos are not affected.</p>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setDeleting(false)}>Cancel</Button><Button variant="danger" onClick={remove}>Delete</Button></div>
        </Modal>
      )}
    </>
  )
}

export default function CollageEditor({ session }) {
  const { id } = useParams()
  const isNew = !!useLocation().state?.isNew
  const userId = session.user.id
  const [editor, setEditor] = useState(null)
  const [opened, setOpened] = useState(0) // counts up to open it again
  useAppHeight()
  useCollageFonts()

  useEffect(() => {
    const ed = new Editor(userId, id)
    setEditor(ed)
    ed.open(isNew)
    return () => { ed.close() }
  }, [userId, id, isNew, opened])

  return (
    <div className="fv-tool flex flex-col" style={{ height: APP_HEIGHT, background: 'var(--bg)' }}>
      {editor && <OpenCollage key={editor.session} editor={editor} onReload={() => setOpened(n => n + 1)} />}
    </div>
  )
}
