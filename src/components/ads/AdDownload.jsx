import { useEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Copy, Download } from 'lucide-react'
import Modal from '../ui/Modal.jsx'
import Button from '../ui/Button.jsx'
import { Segmented, fieldStyle } from '../tools/controls.jsx'
import { getGalleries } from '../../utils/galleryApi.js'
import { downloadFiles, saveToGallery } from '../collage/exportCollage.js'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import AdThumb from './AdThumb.jsx'
import { canMakeVideo } from '../tools/video.js'
import { makeFiles } from './exportAd.js'
import { openSpots } from './fill.js'
import { HEAD, PostCount, PostFoot, PostHead, Profile, ReelOver, SCREEN, StatusBar, StoryOver, StoryReply, TABS, Tabs, TILE, TILE_POST } from './instagram.jsx'
import { useVideo } from './useVideo.js'
import { captionOf, goalOf } from './words.js'

// Download: how it will look on a phone, which files, and a caption.

const W = 244 // width of the phone's screen here
const U = W / SCREEN, TALL = 844 // a common phone, in screen units
const note = { margin: 0, color: 'var(--text-secondary)', fontSize: 13, lineHeight: '19px' }
const VIEWS = [['post', 'Feed'], ['story', 'Story'], ['reel', 'Reel'], ['profile', 'Profile']]
const ABOUT = {
  post: '', profile: 'Instagram cuts posts and reels to 3:4 on your profile. You can move the cut in Instagram.',
  story: 'Instagram doesn’t show a caption on a story.',
  reel: 'A reel keeps its words clear of the buttons. To move things on it, go to Video, As a reel, Move things.',
}

function Moving({ editor, version, paused, as, caption }) {
  const { ref, height, now, length } = useVideo({ editor, version, width: W, size: as, paused }), Over = as === 'reel' ? ReelOver : StoryOver
  return <><canvas ref={ref} data-testid="ad-phone-video" style={{ width: W, height, display: 'block' }} /><Over account={editor.account} width={W} height={height} done={now / length} caption={caption} /></>
}

function Phone({ editor, version, view, pages, moving, paused, caption }) {
  const account = editor.account, [slide, setSlide] = useState(0), dark = view === 'story' || view === 'reel', at = Math.min(slide, pages.length - 1)
  const top = 44 * U, tabs = (TALL - TABS - 18) * U, postTop = top + (HEAD + 8) * U
  const step = by => <button type="button" aria-label={by < 0 ? 'Previous slide' : 'Next slide'} onClick={() => setSlide(at + by)} className="absolute flex items-center justify-center rounded-full" style={{ [by < 0 ? 'left' : 'right']: 6, top: '50%', marginTop: -13, width: 26, height: 26, padding: 0, border: 'none', background: 'rgba(255,255,255,0.85)', color: '#111827' }}>{by < 0 ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}</button>
  return (
    <div className="shrink-0 mx-auto" data-testid="ad-phone" style={{ width: W, padding: 7, boxSizing: 'content-box', borderRadius: 34, background: '#15171b' }}>
      <div className="relative overflow-hidden" style={{ width: W, height: TALL * U, borderRadius: 27, background: dark ? '#000' : '#fff' }}>
        <StatusBar width={W} dark={dark} />
        {dark && (
          <div className="absolute overflow-hidden" style={{ left: 0, top, width: W, borderRadius: view === 'story' ? 8 : 0 }}>
            {moving.story || view === 'reel' ? <Moving key={view} editor={editor} version={version} paused={paused} as={view} caption={caption} />
              : <><AdThumb editor={editor} version={version} page={editor.storyPage} size="story" width={W} /><StoryOver account={account} width={W} height={(W * 16) / 9} /></>}
          </div>
        )}
        {view === 'story' && <StoryReply width={W} top={top + (W * 16) / 9 + 8 * U} />}
        {view === 'post' && (
          <>
            <PostHead account={account} width={W} top={postTop - HEAD * U} />
            <div className="absolute" style={{ left: 0, top: postTop, width: W }}>
              <AdThumb editor={editor} version={version} page={pages[at]} size="post" width={W} />
              <PostCount width={W} index={at} count={pages.length} />
              {at > 0 && step(-1)}{at < pages.length - 1 && step(1)}
            </div>
            <PostFoot account={account} width={W} top={postTop + W * 1.25} caption={caption} index={at} count={pages.length} />
          </>
        )}
        {view === 'profile' && <Profile account={account} width={W} top={top} height={TALL - TABS - 62} pictures={[
          { node: <AdThumb editor={editor} version={version} page={pages[0]} size="post" width={TILE_POST} /> },
          ...(moving.reel ? [{ reel: true, node: <AdThumb editor={editor} version={version} page={editor.storyPage} size="reel" width={TILE} /> }] : []),
        ]} />}
        {view !== 'story' && <Tabs account={account} width={W} top={tabs} dark={dark} />}
      </div>
    </div>
  )
}

function Pick({ checked, onChange, title, text, disabled, testId }) {
  return (
    <label className="flex items-start gap-3 text-sm" style={{ color: 'var(--text)', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.55 : 1 }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} data-testid={testId} style={{ width: 17, height: 17, marginTop: 1, accentColor: 'var(--accent)' }} />
      <span><span className="block font-medium">{title}</span><span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>{text}</span></span>
    </label>
  )
}

export default function AdDownload({ editor, version, onClose }) {
  const S = editor.S, phone = useMediaQuery('(max-width: 767px)')
  const pages = S.format === 'slides' ? S.pages : [{ id: 'one', kind: goalOf(S.goal).kind }]
  const videoOk = canMakeVideo()
  const video = editor.view === 'video'
  const [want, setWant] = useState({ post: !video, story: !video, storyVideo: video && videoOk && editor.as === 'story', reel: video && videoOk && editor.as === 'reel' })
  const [view, setView] = useState(editor.size)
  const [still, setStill] = useState(!video) // the story as a picture or as a video
  // Ticking something also shows it.
  const pick = (key, to, asPicture) => on => { setWant({ ...want, [key]: on }); if (on) { setView(to); if (asPicture !== undefined) setStill(asPicture) } }
  const text = captionOf(S), own = S.caption !== undefined
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [galleries, setGalleries] = useState(null)
  const [galleryId, setGalleryId] = useState('')
  const stop = useRef(false)
  useEffect(() => () => { stop.current = true }, [])
  useEffect(() => { getGalleries().then(setGalleries).catch(() => setGalleries([])) }, [])
  const count = (want.post ? pages.length : 0) + [want.story, want.storyVideo, want.reel].filter(Boolean).length

  async function run() {
    setError('')
    stop.current = false
    setBusy('Preparing…')
    try {
      // The number of open times may have changed since the ad was made.
      if (S.spots.on && S.source.startsWith('page:')) {
        const n = await openSpots(S.source).catch(() => null)
        if (n != null && n !== S.spots.n) {
          editor.edit(s => { s.spots = { ...s.spots, n } })
          setError(`The number of spots changed to ${n}, so the ad was updated. Check it and the caption, then download.`)
          setBusy('')
          return
        }
      }
      await editor.fontsFor()
      const parts = [
        ...(want.post ? pages.map((page, i) => ({ type: 'picture', size: 'post', page, tag: pages.length > 1 ? `slide_${i + 1}` : 'post' })) : []),
        ...(want.story ? [{ type: 'picture', size: 'story', page: editor.storyPage, tag: 'story' }] : []),
        ...(want.storyVideo ? [{ type: 'video', size: 'story', page: editor.storyPage, tag: 'story_video' }] : []),
        ...(want.reel ? [{ type: 'video', size: 'reel', page: editor.storyPage, tag: 'reel' }] : []),
      ]
      const files = await makeFiles(editor, parts, editor.name, (i, n, q) => setBusy(parts[i].type === 'video' ? `Making the ${parts[i].size === 'reel' ? 'reel' : 'story video'}, ${Math.round(q * 100)}%` : `Making ${i + 1} of ${n}…`), () => stop.current)
      if (!files) { setBusy(''); return }
      if (galleryId) {
        const pictures = files.filter(f => f.type === 'image/jpeg')
        if (pictures.length) await saveToGallery(pictures, galleryId, (i, n) => setBusy(`Saving ${i + 1} of ${n} to the gallery…`))
      }
      setBusy('Downloading…')
      await downloadFiles(files, editor.name)
      editor.say(files.length === 1 ? 'Downloaded.' : `Downloaded ${files.length} files as a zip.`)
      onClose()
    } catch (err) {
      console.error('Ad export failed:', err)
      setError(err.message || 'That didn’t work. Please try again.')
      setBusy('')
    }
  }
  const close = () => { if (busy) stop.current = true; else onClose() }

  return (
    <Modal title="Download" size={phone ? undefined : 'lg'} onClose={close}>
      <div className="fv-tool flex flex-col md:flex-row gap-6" data-testid="ad-download">
        {!phone && (
          <div className="flex flex-col gap-3 shrink-0">
            <Segmented label="Preview" options={VIEWS} value={view} onChange={setView} />
            {view === 'story' && <Segmented label="Story as" options={[[true, 'Picture'], [false, 'Video']]} value={still} onChange={setStill} />}
            <Phone editor={editor} version={version} view={view} pages={pages} moving={{ story: !still, reel: want.reel }} paused={!!busy} caption={text} />
            {ABOUT[view] && <p style={{ ...note, width: W + 14 }}>{ABOUT[view]}</p>}
          </div>
        )}
        <div className="flex-1 min-w-0 flex flex-col gap-5">
          <div className="flex flex-col gap-3">
            <Pick testId="ad-want-post" checked={want.post} onChange={pick('post', 'post')} title={pages.length > 1 ? `Post, ${pages.length} slides` : 'Post'} text="1080 x 1350" />
            <Pick testId="ad-want-story" checked={want.story} onChange={pick('story', 'story', true)} title="Story, picture" text="1080 x 1920" />
            <Pick testId="ad-want-story-video" disabled={!videoOk} checked={want.storyVideo} onChange={pick('storyVideo', 'story', false)} title="Story, video" text="1080 x 1920, no sound" />
            <Pick testId="ad-want-reel" disabled={!videoOk} checked={want.reel} onChange={pick('reel', 'reel')} title="Reel" text={videoOk ? '1080 x 1920, no sound' : 'This browser can’t make videos. Use Chrome, Edge or Safari.'} />
          </div>
          <label className="flex flex-col gap-1.5 text-sm" style={{ color: 'var(--text)' }}>Also save the pictures in a gallery
            <select value={galleryId} onChange={e => setGalleryId(e.target.value)} style={fieldStyle}>
              <option value="">No</option>
              {(galleries || []).map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
            </select>
            {galleryId && <span style={note}>Anyone who can open this gallery will see them right away. No email is sent.</span>}
          </label>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between"><label htmlFor="ad-caption" className="text-sm" style={{ color: 'var(--text)' }}>Caption</label>
              <Button size="sm" variant="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }).catch(() => setError('Copying was blocked. Select the text and copy it yourself.'))}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? 'Copied' : 'Copy'}</Button></div>
            <textarea id="ad-caption" onBlur={() => editor.endTag()} rows={phone ? 5 : 8} value={text} onChange={e => editor.setCaption(e.target.value)} data-testid="ad-caption" style={{ ...fieldStyle, height: 'auto', padding: '8px 10px', lineHeight: '20px', resize: 'vertical' }} />
            {own && <p style={note}>You changed this caption, so it stays as it is when the words on the ad change. <button type="button" onClick={() => editor.setCaption(undefined)} className="underline" style={{ padding: 0, border: 'none', background: 'none', color: 'var(--text)' }}>Write it from the ad again</button></p>}
          </div>
          {error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>}
          <Button size="lg" disabled={!!busy || !count || editor.loading > 0} onClick={run}><Download size={16} /><span data-testid="ad-download-run">{busy || (editor.loading ? 'Loading photos…' : count > 1 ? `Download ${count} files` : 'Download')}</span></Button>
          {busy && <Button variant="secondary" onClick={() => { stop.current = true }}>Stop</Button>}
        </div>
      </div>
    </Modal>
  )
}
