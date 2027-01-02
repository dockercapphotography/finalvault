import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Download, GalleryHorizontal, GalleryVerticalEnd, ImagePlus, Images, Upload, X } from 'lucide-react'
import Button from '../components/ui/Button.jsx'
import EditorFrame from '../components/tools/EditorFrame.jsx'
import { IconButton } from '../components/tools/controls.jsx'
import GalleryPhotoPicker from '../components/tools/GalleryPhotoPicker.jsx'
import CollageCanvas from '../components/collage/CollageCanvas.jsx'
import CollagePanel, { PresetGrid } from '../components/collage/CollagePanel.jsx'
import PhotoThumb from '../components/collage/PhotoThumb.jsx'
import CollageExport from '../components/collage/CollageExport.jsx'
import { CollageEditor as Editor, PRINTS, SPLIT } from '../components/collage/editor.js'
import { SIZES, sizeKey } from '../components/collage/engine.js'
import { PHOTO_ACCEPT } from '../components/collage/photos.js'
import * as store from '../components/collage/store.js'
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

function Welcome({ editor, onGallery, onUpload, onSplit, onPrints }) {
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
        <button type="button" onClick={onPrints} data-testid="collage-start-prints" className="fv-ghost flex items-center gap-3 w-full text-left rounded-xl mt-3 p-3" style={{ background: 'none', border: '1px solid var(--border)', color: 'var(--text)' }}>
          <GalleryVerticalEnd size={22} strokeWidth={1.6} className="shrink-0" style={{ color: 'var(--accent-ink, var(--accent))', transform: 'rotate(-12deg)' }} />
          <span className="text-sm"><span className="block font-medium">Scatter photos like prints</span><span style={{ color: 'var(--text-secondary)' }}>Tilted and overlapping, over as many slides as you like.</span></span>
        </button>
        <button type="button" onClick={onSplit} className="fv-ghost flex items-center gap-3 w-full text-left rounded-xl mt-2 p-3" style={{ background: 'none', border: '1px solid var(--border)', color: 'var(--text)' }}>
          <GalleryHorizontal size={22} strokeWidth={1.6} className="shrink-0" style={{ color: 'var(--accent-ink, var(--accent))' }} />
          <span className="text-sm"><span className="block font-medium">Split one photo into a carousel</span><span style={{ color: 'var(--text-secondary)' }}>Cuts a wide photo into slides that line up when people swipe.</span></span>
        </button>
        <h3 className="text-sm font-semibold mt-6 mb-2" style={{ color: 'var(--text)' }}>Start with a layout</h3>
        <div className="hidden md:block"><PresetGrid editor={editor} columns={10} /></div>
        <div className="md:hidden"><PresetGrid editor={editor} /></div>
      </div>
    </div>
  )
}

const LIST = { path: '/tools/collage', name: 'Your collages' }

function OpenCollage({ editor, onReload }) {
  const version = useSyncExternalStore(editor.subscribe, editor.getVersion)
  const phone = useMediaQuery('(max-width: 767px)')
  const fileRef = useRef(null)
  const pickFor = useRef(-1)
  const [picker, setPicker] = useState(false)
  const [exporting, setExporting] = useState(false)
  useDocumentTitle(editor.name)

  const openPicker = useCallback(cell => { pickFor.current = cell; setPicker(true) }, [])
  const upload = files => { setPicker(false); editor.addFiles(files, pickFor.current) }
  const empty = !editor.pics.size
  const used = new Set(editor.collage.placed())

  return (
    <EditorFrame editor={editor} what="collage" title="Collage" list={LIST} store={store} empty={empty} onReload={onReload}
      onDropFiles={(files, pasted) => editor.addFiles(files, pasted ? editor.sel : undefined)}
      actions={(
        <Button className="ml-1" disabled={!editor.collage.hasPhotos || editor.loading > 0} onClick={() => setExporting(true)}>
          {!phone && <Download size={15} />}<span data-testid="collage-export-open">{editor.loading > 0 ? 'Loading…' : 'Export'}</span>
        </Button>
      )}>
      <div className="flex-1 min-w-0 min-h-0 flex flex-col relative" style={{ background: 'var(--fill-stage, var(--border-strong))' }}>
        {empty ? <Welcome editor={editor} onGallery={() => openPicker(-1)} onSplit={() => openPicker(SPLIT)} onPrints={() => openPicker(PRINTS)} onUpload={() => { pickFor.current = -1; fileRef.current.click() }} /> : (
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

      <input ref={fileRef} type="file" multiple accept={PHOTO_ACCEPT} className="hidden" data-testid="collage-file"
        onChange={e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) upload(files) }} />
      {picker && (
        <GalleryPhotoPicker existing={new Set(editor.pics.keys())} accept={PHOTO_ACCEPT} onClose={() => setPicker(false)} onUpload={upload}
          onAdd={rows => { setPicker(false); editor.addGalleryPhotos(rows, pickFor.current) }} />
      )}
      {exporting && <CollageExport editor={editor} version={version} onClose={() => setExporting(false)} />}
    </EditorFrame>
  )
}

export default function CollageEditor({ session }) {
  const { id } = useParams()
  const { state } = useLocation()
  const isNew = !!state?.isNew
  const photos = useRef(state?.photos) // picked on another page
  const userId = session.user.id
  const [editor, setEditor] = useState(null)
  const [opened, setOpened] = useState(0) // counts up to open it again
  useAppHeight()
  useCollageFonts()

  useEffect(() => {
    const ed = new Editor(userId, id)
    setEditor(ed)
    ed.open(isNew).then(() => { if (isNew && photos.current?.length) ed.startWith(photos.current) })
    return () => { ed.close() }
  }, [userId, id, isNew, opened])

  return (
    <div className="fv-tool flex flex-col" style={{ height: APP_HEIGHT, background: 'var(--bg)' }}>
      {editor && <OpenCollage key={editor.session} editor={editor} onReload={() => setOpened(n => n + 1)} />}
    </div>
  )
}
