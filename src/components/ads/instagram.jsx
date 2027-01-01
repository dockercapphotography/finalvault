import { BadgePlus, Bookmark, Clapperboard, Ellipsis, Heart, Home, MessageCircle, Music2, Repeat2, Search, Send, X } from 'lucide-react'
import { useEffect, useRef } from 'react'

// Ad maker: what Instagram draws around a post, over a story and over a reel.
// Used around the ad while working on it and in the phone under Download, so
// both look the same. Everything is laid out for a phone that is 390 wide (a
// 1080 pixel picture is exactly as wide as that screen) and scaled from there.
// Instagram changes its app often, so this is close, not exact.

export const SCREEN = 390
export const HEAD = 56 // above a post
export const FOOT = 128 // below it: buttons, caption, date
export const REPLY = 64 // below a story
export const TABS = 56 // below a reel

const shadow = { filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.45))' }
const line = { display: 'flex', alignItems: 'center' }
const clip = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }

// A layer in screen units over (or next to) a picture that is `width` wide.
export function Screen({ width, height, top, children, style, testId }) {
  const s = width / SCREEN
  return (
    <div aria-hidden="true" data-testid={testId} style={{ position: 'absolute', left: 0, top, width: SCREEN, height, transform: `scale(${s})`, transformOrigin: '0 0', pointerEvents: 'none', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif', fontSize: 14, lineHeight: '18px', textAlign: 'left', ...style }}>
      {children}
    </div>
  )
}

// The profile picture from the account. Without one, the logo when it fits a
// circle, otherwise the first letters of the name.
export function Avatar({ account, size = 32, ring = false }) {
  const ref = useRef(null), { photo, logo, name } = account
  const fits = !!photo || (logo && logo.w / logo.h < 1.5 && logo.h / logo.w < 1.5)
  useEffect(() => {
    if (!fits) return
    const c = ref.current, n = (c.width = c.height = size * 3), g = c.getContext('2d')
    if (photo) { const z = n / Math.min(photo.width, photo.height); g.drawImage(photo, (n - photo.width * z) / 2, (n - photo.height * z) / 2, photo.width * z, photo.height * z); return }
    const k = (n * 0.74) / Math.max(logo.w, logo.h)
    g.drawImage(logo.cv, (n - logo.w * k) / 2, (n - logo.h * k) / 2, logo.w * k, logo.h * k)
  }, [fits, photo, logo, size])
  const letters = (name || '').split(/[\s._]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('')
  return (
    <span style={{ ...line, justifyContent: 'center', width: size, height: size, flexShrink: 0, borderRadius: '50%', background: '#262b33', color: '#fff', fontWeight: 600, fontSize: size * 0.38, boxShadow: ring ? '0 0 0 2px #fff, 0 0 0 4px #d62976' : 'inset 0 0 0 1px rgba(255,255,255,0.16)', overflow: 'hidden' }}>
      {fits ? <canvas ref={ref} style={{ width: size, height: size }} /> : letters}
    </span>
  )
}

const Count = ({ icon: Icon, n, size = 25 }) => <span style={{ ...line, gap: 5, fontSize: 13, fontWeight: 600 }}><Icon size={size} strokeWidth={1.9} />{n}</span>

// ── A post in the feed ────────────────────────────────────────────────────

export function PostHead({ account, width, top }) {
  return (
    <Screen width={width} height={HEAD} top={top} testId="ig-post-head" style={{ background: '#fff', color: '#0c1014' }}>
      <div style={{ ...line, gap: 10, height: HEAD, padding: '0 14px' }}>
        <Avatar account={account} ring /><b style={{ ...clip, fontWeight: 600, marginLeft: 3 }}>{account.handle}</b><Ellipsis size={21} style={{ marginLeft: 'auto', flexShrink: 0 }} />
      </div>
    </Screen>
  )
}

export function PostFoot({ account, width, top, caption, index = 0, count = 1 }) {
  return (
    <Screen width={width} height={FOOT} top={top} testId="ig-post-foot" style={{ background: '#fff', color: '#0c1014' }}>
      <div style={{ ...line, position: 'relative', gap: 14, height: 46, marginTop: count > 1 ? 13 : 0, padding: '0 14px' }}>
        <Count icon={Heart} n="128" /><Count icon={MessageCircle} n="14" /><Count icon={Repeat2} n="6" /><Count icon={Send} n="9" />
        <Bookmark size={25} strokeWidth={1.9} style={{ marginLeft: 'auto' }} />
      </div>
      {count > 1 && <div style={{ ...line, position: 'absolute', left: 0, right: 0, top: 9, justifyContent: 'center', gap: 4 }}>{Array.from({ length: count }, (_, i) => <i key={i} style={{ width: 6, height: 6, borderRadius: '50%', background: i === index ? '#0095f6' : '#d4d8de' }} />)}</div>}
      <div style={{ position: 'relative', margin: '0 14px', height: 36, overflow: 'hidden' }}>
        <b style={{ fontWeight: 600 }}>{account.handle}</b> {caption.replace(/\s*\n+\s*/g, ' ')}
        {caption.length + account.handle.length > 92 && <span style={{ position: 'absolute', right: 0, bottom: 0, paddingLeft: 34, background: 'linear-gradient(90deg, rgba(255,255,255,0), #fff 30px)' }}>… <span style={{ color: '#6a717a' }}>more</span></span>}
      </div>
      <div style={{ margin: '5px 14px 0', fontSize: 12, color: '#6a717a' }}>2 hours ago</div>
    </Screen>
  )
}

// "2/3" in the corner of a post with several slides.
export function PostCount({ width, index, count }) {
  if (count < 2) return null
  return <Screen width={width} height={0} top={0}><span style={{ position: 'absolute', right: 12, top: 12, padding: '4px 11px', borderRadius: 14, background: 'rgba(12,16,20,0.7)', color: '#fff', fontSize: 13 }}>{index + 1}/{count}</span></Screen>
}

// ── A story ───────────────────────────────────────────────────────────────

export function StoryOver({ account, width, height, done = 0.35 }) {
  return (
    <Screen width={width} height={(height * SCREEN) / width} top={0} testId="ig-story" style={{ color: '#fff' }}>
      <div style={{ position: 'absolute', inset: '0 0 auto', height: 110, background: 'linear-gradient(rgba(0,0,0,0.34), rgba(0,0,0,0))' }} />
      <div style={{ position: 'absolute', left: 8, right: 8, top: 9, height: 2, borderRadius: 2, background: 'rgba(255,255,255,0.4)' }}><div style={{ width: `${Math.min(1, done) * 100}%`, height: 2, borderRadius: 2, background: '#fff' }} /></div>
      <div style={{ ...line, ...shadow, position: 'absolute', left: 12, right: 12, top: 20, gap: 9 }}>
        <Avatar account={account} /><b style={{ ...clip, fontWeight: 600 }}>{account.handle}</b><span style={{ opacity: 0.8 }}>2h</span>
        <Ellipsis size={23} style={{ marginLeft: 'auto', flexShrink: 0 }} /><X size={27} style={{ flexShrink: 0 }} />
      </div>
    </Screen>
  )
}

export function StoryReply({ width, top }) {
  return (
    <Screen width={width} height={REPLY} top={top} testId="ig-story-reply" style={{ background: '#000', color: '#fff' }}>
      <div style={{ ...line, gap: 16, height: REPLY, padding: '0 14px' }}>
        <span style={{ ...line, flex: 1, height: 44, padding: '0 16px', borderRadius: 22, border: '1px solid rgba(255,255,255,0.45)', fontSize: 15 }}>Send message…</span><Heart size={27} /><Send size={26} />
      </div>
    </Screen>
  )
}

// ── A reel ────────────────────────────────────────────────────────────────

export function ReelOver({ account, width, height, caption, done = 0.35 }) {
  const button = (Icon, n) => <span style={{ textAlign: 'center', fontSize: 12, fontWeight: 600 }}><Icon size={29} strokeWidth={1.9} style={{ display: 'block', margin: '0 auto 3px' }} />{n}</span>
  return (
    <Screen width={width} height={(height * SCREEN) / width} top={0} testId="ig-reel" style={{ color: '#fff' }}>
      <div style={{ position: 'absolute', inset: 'auto 0 0', height: 210, background: 'linear-gradient(rgba(0,0,0,0), rgba(0,0,0,0.5))' }} />
      <div style={{ ...line, ...shadow, position: 'absolute', left: 14, right: 14, top: 16, justifyContent: 'center', gap: 20, fontSize: 17, fontWeight: 700 }}><BadgePlus size={26} style={{ position: 'absolute', left: 0 }} />Reels<span style={{ opacity: 0.6 }}>Friends</span></div>
      <div style={{ ...shadow, position: 'absolute', right: 10, bottom: 18, width: 44, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 17 }}>
        {button(Heart, '1,204')}{button(MessageCircle, '38')}{button(Repeat2, '12')}{button(Send, '87')}<Ellipsis size={25} />
        <span style={{ ...line, justifyContent: 'center', width: 28, height: 28, borderRadius: 7, border: '2px solid #fff', background: '#262b33' }}><Music2 size={13} /></span>
      </div>
      <div style={{ ...shadow, position: 'absolute', left: 14, right: 74, bottom: 18 }}>
        <div style={{ ...line, gap: 9 }}><Avatar account={account} /><b style={{ ...clip, fontWeight: 600 }}>{account.handle}</b><span style={{ padding: '4px 11px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.75)', fontSize: 13, fontWeight: 600 }}>Follow</span></div>
        <div style={{ ...line, margin: '11px 0 9px' }} data-testid="ig-reel-caption"><span style={clip}>{caption.replace(/\s*\n+\s*/g, ' ')}</span>{caption.length > 38 && <span style={{ opacity: 0.75, marginLeft: 4 }}>more</span>}</div>
        <div style={{ ...line, gap: 6, fontSize: 13 }}><Music2 size={13} style={{ flexShrink: 0 }} /><span style={clip}>{account.handle}, original audio</span></div>
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, background: 'rgba(255,255,255,0.3)' }}><div style={{ width: `${Math.min(1, done) * 100}%`, height: 2, background: '#fff' }} /></div>
    </Screen>
  )
}

// The bar at the bottom of the app.
export function Tabs({ account, width, top, dark = false }) {
  return (
    <Screen width={width} height={TABS} top={top} style={{ background: dark ? '#000' : '#fff', color: dark ? '#fff' : '#0c1014', borderTop: dark ? 'none' : '1px solid #e9ebee', boxSizing: 'border-box' }}>
      <div style={{ ...line, justifyContent: 'space-around', height: TABS - 1, padding: '0 8px' }}><Home size={26} /><Clapperboard size={25} /><Send size={25} /><Search size={26} /><Avatar account={account} size={27} /></div>
    </Screen>
  )
}

// ── The profile ───────────────────────────────────────────────────────────

// Tiles are 3:4, cut from the middle. A post is a bit wider than that.
export const TILE = (SCREEN - 4) / 3
export const TILE_POST = (TILE * 4) / 3 / 1.25
// pictures: [{ node, reel }] for the newest posts; the other tiles stay empty.
export function Profile({ account, width, top, height, pictures }) {
  const number = (n, t) => <span style={{ lineHeight: '17px' }}><b style={{ display: 'block', fontSize: 16 }}>{n}</b><span style={{ fontSize: 13 }}>{t}</span></span>
  return (
    <Screen width={width} height={height} top={top} testId="ig-profile" style={{ background: '#fff', color: '#0c1014', overflow: 'hidden' }}>
      <b style={{ ...clip, display: 'block', padding: '12px 16px 14px', fontSize: 20, lineHeight: '24px' }}>{account.handle}</b>
      <div style={{ ...line, gap: 24, padding: '0 16px' }}><Avatar account={account} size={80} /><span>{account.name && <b style={{ fontWeight: 600 }}>{account.name}</b>}<span style={{ ...line, gap: 24, marginTop: 6 }}>{number('248', 'posts')}{number('1,930', 'followers')}{number('612', 'following')}</span></span></div>
      <div style={{ ...line, gap: 8, padding: '18px 16px 16px' }}>{['Follow', 'Message'].map((t, i) => <span key={t} style={{ flex: 1, padding: '8px 0', borderRadius: 10, textAlign: 'center', fontWeight: 600, background: i ? '#eceff3' : '#4a5df9', color: i ? 'inherit' : '#fff' }}>{t}</span>)}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 2 }}>
        {Array.from({ length: 12 }, (_, i) => {
          const p = pictures[i]
          return (
            <div key={i} data-testid={p ? 'ig-tile' : undefined} style={{ ...line, position: 'relative', justifyContent: 'center', height: (TILE * 4) / 3, overflow: 'hidden', background: i % 2 ? '#e3e7ec' : '#d8dde4' }}>
              {p && <span style={{ flexShrink: 0 }}>{p.node}</span>}{p?.reel && <Clapperboard size={19} color="#fff" style={{ ...shadow, position: 'absolute', right: 8, top: 8 }} />}
            </div>
          )
        })}
      </div>
    </Screen>
  )
}
export const StatusBar = ({ width, dark }) => (
  <Screen width={width} height={44} top={0} style={{ color: dark ? '#fff' : '#0c1014' }}><b style={{ position: 'absolute', left: 32, top: 15, fontSize: 16, fontWeight: 600 }}>9:41</b><span style={{ position: 'absolute', right: 26, top: 18, width: 25, height: 12, borderRadius: 4, border: '1px solid currentColor', padding: 1.5, boxSizing: 'border-box' }}><span style={{ display: 'block', height: '100%', width: '80%', borderRadius: 2, background: 'currentColor' }} /></span></Screen>
)
