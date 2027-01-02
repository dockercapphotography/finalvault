import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Download, Images, Move, Play, Smartphone, Plus, Type, X } from 'lucide-react'
import Button from '../components/ui/Button.jsx'
import PortalMenu from '../components/ui/PortalMenu.jsx'
import EditorFrame from '../components/tools/EditorFrame.jsx'
import GalleryPhotoPicker from '../components/tools/GalleryPhotoPicker.jsx'
import { IconButton } from '../components/tools/controls.jsx'
import { PHOTO_ACCEPT } from '../components/collage/photos.js'
import AdCanvas from '../components/ads/AdCanvas.jsx'
import AdDownload from '../components/ads/AdDownload.jsx'
import AdPanel from '../components/ads/AdPanel.jsx'
import AdThumb from '../components/ads/AdThumb.jsx'
import { AdEditor as Editor } from '../components/ads/editor.js'
import { KINDS } from '../components/ads/words.js'
import * as store from '../components/ads/store.js'
import { useMediaQuery } from '../hooks/useMediaQuery.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { APP_HEIGHT, useAppHeight } from '../hooks/useAppHeight.js'

const LIST = { path: '/tools/ads', name: 'Your ads' }

// Instagram around the ad, on or off: remembered in this browser.
const SHOW = 'fv-ads-instagram'
function useInstagram(phone) {
  const [on, setOn] = useState(() => { try { return localStorage.getItem(SHOW) ?? (phone ? '0' : '1') } catch { return '1' } })
  return [on === '1', next => { const v = next ? '1' : '0'; setOn(v); try { localStorage.setItem(SHOW, v) } catch { /* only for now */ } }]
}

function Pills({ label, options, value, onChange, testId }) {
  return (
    <div className="flex items-center gap-0.5 p-1 rounded-xl" style={{ background: 'var(--surface)' }} role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} data-testid={`${testId}-${id}`}
          style={{ height: 32, padding: '0 14px', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 500, background: value === id ? 'var(--accent)' : 'transparent', color: value === id ? 'var(--accent-fg)' : 'var(--text)' }}>{text}</button>
      ))}
    </div>
  )
}

// The slides of a post, to pick, move, add and remove.
function Slides({ editor, version, phone }) {
  const { pages, page } = editor
  return (
    <div className="flex items-center gap-2.5 overflow-x-auto shrink-0 px-4 py-3" style={{ background: 'var(--surface)', borderTop: '1px solid var(--border)' }} data-testid="ad-slides">
      {pages.map((p, i) => (
        <button key={p.id} type="button" aria-label={`Slide ${i + 1}: ${KINDS[p.kind]}`} aria-pressed={i === page} onClick={() => editor.showPage(i)} className="shrink-0 rounded-md overflow-hidden"
          style={{ padding: 0, border: 'none', background: 'none', boxShadow: i === page ? '0 0 0 2px var(--surface), 0 0 0 4px var(--accent)' : '0 0 0 1px var(--border-strong)' }}>
          <AdThumb editor={editor} version={version} page={p} width={phone ? 44 : 56} />
        </button>
      ))}
      {pages.length < 10 && (
        <PortalMenu mobileList triggerLabel="Add a slide" triggerTestId="ad-add-slide" triggerClassName="fv-ghost flex flex-col items-center justify-center gap-1 rounded-md text-xs font-medium shrink-0"
          triggerStyle={{ width: phone ? 48 : 60, height: phone ? 55 : 70, border: '2px dashed var(--border-strong)', background: 'none', color: 'var(--text)', cursor: 'pointer' }}
          trigger={<><Plus size={16} />Slide</>} items={Object.entries(KINDS).map(([kind, label]) => ({ label, onClick: () => editor.addPage(kind) }))} />
      )}
      <span className="flex items-center ml-1">
        <IconButton icon={ChevronLeft} label="Move this slide left" disabled={page === 0} onClick={() => editor.movePage(page, -1)} />
        <IconButton icon={ChevronRight} label="Move this slide right" disabled={page === pages.length - 1} onClick={() => editor.movePage(page, 1)} />
        <IconButton icon={X} label="Remove this slide" disabled={pages.length < 2} onClick={() => editor.removePage(page)} />
      </span>
    </div>
  )
}

function OpenAd({ editor, onReload }) {
  const version = useSyncExternalStore(editor.subscribe, editor.getVersion)
  const phone = useMediaQuery('(max-width: 767px)')
  const fileRef = useRef(null)
  const pickFor = useRef(undefined)
  const [picker, setPicker] = useState(false)
  const [download, setDownload] = useState(false)
  const [instagram, setInstagram] = useInstagram(phone)
  const ig = instagram ? editor.size : 'none'
  useDocumentTitle(editor.name)

  const openPicker = at => { pickFor.current = at; setPicker(true) }
  const upload = files => { setPicker(false); editor.addFiles(files, pickFor.current) }
  const slides = editor.view === 'post' && editor.S.format === 'slides'

  return (
    <EditorFrame editor={editor} what="ad" title="Instagram ad" list={LIST} store={store} onReload={onReload} onDropFiles={files => editor.addFiles(files)}
      actions={(
        <Button className="ml-1" onClick={() => { editor.select(null); setDownload(true) }}>
          {!phone && <Download size={15} />}<span data-testid="ad-download-open">Download</span>
        </Button>
      )}>
      <div className="flex-1 min-w-0 min-h-0 flex flex-col relative" style={{ background: 'var(--fill-stage, var(--border-strong))' }}>
        <div className="flex flex-wrap justify-center gap-2 px-3 pt-3 shrink-0">
          <Pills label="What you see" testId="ad-view" options={[['post', 'Post'], ['story', 'Story'], ['video', 'Video']]} value={editor.view} onChange={v => editor.setView(v)} />
          {editor.view === 'post' && <Pills label="Format" testId="ad-format" options={[['one', 'One image'], ['slides', 'Slides']]} value={editor.S.format} onChange={f => editor.setFormat(f)} />}
          {editor.view === 'video' && <Pills label="What the video is for" testId="ad-as" options={[['story', 'In a story'], ['reel', 'As a reel']]} value={editor.as} onChange={v => editor.showAs(v)} />}
          {editor.view === 'video' && <button type="button" onClick={() => editor.setArranging(!editor.arranging)} data-testid="ad-arrange" className="flex items-center gap-2 rounded-xl text-sm font-medium" style={{ height: 40, padding: phone ? '0 12px' : '0 14px', border: 'none', background: 'var(--surface)', color: 'var(--text)' }} aria-label={editor.arranging ? 'Play video' : 'Move things'}>{editor.arranging ? <Play size={15} /> : <Move size={15} />}{!phone && (editor.arranging ? 'Play video' : 'Move things')}</button>}
          <button type="button" aria-pressed={instagram} aria-label="Instagram preview" title={instagram ? 'Hide what Instagram shows around it' : 'Show what Instagram shows around it'} onClick={() => setInstagram(!instagram)} data-testid="ad-instagram" className="flex items-center gap-2 rounded-xl text-sm font-medium"
            style={{ height: 40, padding: phone ? '0 12px' : '0 14px', border: 'none', background: instagram ? 'var(--accent)' : 'var(--surface)', color: instagram ? 'var(--accent-fg)' : 'var(--text)' }}><Smartphone size={15} />{!phone && 'Instagram preview'}</button>
          {!editor.moving && !phone && <button type="button" onClick={() => editor.addText()} data-testid="ad-add-text" className="flex items-center gap-2 rounded-xl text-sm font-medium" style={{ height: 40, padding: '0 14px', border: 'none', background: 'var(--surface)', color: 'var(--text)' }}><Type size={15} />Add text</button>}
        </div>
        {!editor.S.photos.length && editor.status === 'ready' && (
          <div className="flex justify-center px-3 pt-3 shrink-0"><Button onClick={() => openPicker()}><Images size={15} /><span data-testid="ad-add-photos">Add your photos</span></Button></div>
        )}
        <AdCanvas editor={editor} version={version} ig={ig} paused={download} />
        {slides && <Slides editor={editor} version={version} phone={phone} />}
      </div>
      <aside aria-label="Settings" className="overflow-y-auto shrink-0" data-testid="ad-panel"
        style={{ background: 'var(--surface)', ...(phone ? { height: '44%', borderTop: '1px solid var(--border)' } : { width: 340, borderLeft: '1px solid var(--border)' }) }}>
        <AdPanel editor={editor} version={version} onPick={openPicker} />
      </aside>

      <input ref={fileRef} type="file" multiple accept={PHOTO_ACCEPT} className="hidden" data-testid="ad-file"
        onChange={e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) upload(files) }} />
      {picker && (
        <GalleryPhotoPicker existing={new Set(editor.S.photos)} accept={PHOTO_ACCEPT} onClose={() => setPicker(false)} onUpload={upload}
          onAdd={rows => { setPicker(false); editor.addGalleryPhotos(rows, pickFor.current) }} />
      )}
      {download && <AdDownload editor={editor} version={version} onClose={() => setDownload(false)} />}
    </EditorFrame>
  )
}

export default function AdEditor({ session }) {
  const { id } = useParams()
  const { state } = useLocation()
  const isNew = !!state?.isNew
  const start = useRef(state?.start)
  const photos = useRef(state?.photos) // picked on another page
  const userId = session.user.id
  const [editor, setEditor] = useState(null)
  const [opened, setOpened] = useState(0) // counts up to open it again
  useAppHeight()

  useEffect(() => {
    const ed = new Editor(userId, id, isNew ? start.current : undefined)
    setEditor(ed)
    ed.open(isNew).then(() => { if (isNew && photos.current?.length) ed.startWith(photos.current) })
    return () => { ed.close() }
  }, [userId, id, isNew, opened])

  return (
    <div className="fv-tool flex flex-col" style={{ height: APP_HEIGHT, background: 'var(--bg)' }}>
      {editor && <OpenAd key={editor.session} editor={editor} onReload={() => setOpened(n => n + 1)} />}
    </div>
  )
}
