import { useEffect, useRef, useState } from 'react'
import { Download, Printer } from 'lucide-react'
import Button from '../ui/Button.jsx'
import { drawSign, printSign, saveBlob, SIGN_H, SIGN_W, signContent, signPdf } from './sign.js'
import { printedOrderUrl } from '../../utils/orderApi.js'

// The printed sign, as it will come out of the printer.
export default function SignPreview({ page, rows, profile, phone }) {
  const [sign, setSign] = useState(null)
  const [failed, setFailed] = useState(false)
  const preview = useRef(null)
  const data = JSON.stringify({ ...signContent(page, rows, profile), url: printedOrderUrl(page.slug) })
  useEffect(() => {
    let stale = false
    // A color picker sends many changes in a row; draw once it slows down.
    const timer = setTimeout(() => drawSign(JSON.parse(data)).then(cv => { if (!stale) { setSign(cv); setFailed(false) } }).catch(() => { if (!stale) setFailed(true) }), 80)
    return () => { stale = true; clearTimeout(timer) }
  }, [data])
  useEffect(() => {
    const cv = preview.current
    if (!sign || !cv) return
    const g = cv.getContext('2d')
    g.imageSmoothingQuality = 'high'
    g.drawImage(sign, 0, 0, cv.width, cv.height)
  }, [sign])

  return (
    <section aria-label="Sign" className="w-full flex flex-col items-center gap-4" style={phone ? { padding: 16 } : { flex: 1, minHeight: 0 }}>
      {failed ? <p role="alert" className="text-sm m-auto" style={{ color: 'var(--text)' }}>The sign couldn&rsquo;t be drawn. Reload the page to try again.</p> : (
        <div className="w-full flex items-center justify-center" style={phone ? undefined : { flex: 1, minHeight: 0 }}>
          <canvas ref={preview} width={SIGN_W / 2} height={SIGN_H / 2} role="img" aria-label="Preview of the sign" data-testid="sign-preview"
            style={{ aspectRatio: '8.5 / 11', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.2), 0 8px 24px rgba(0,0,0,0.14)', ...(phone ? { width: '70%' } : { maxHeight: '100%', maxWidth: '100%', height: '100%', objectFit: 'contain' }) }} />
        </div>
      )}
      <div className="flex gap-2.5 shrink-0">
        <Button size="lg" disabled={!sign} onClick={() => printSign(sign)}><Printer size={15} />Print sign</Button>
        <Button size="lg" variant="secondary" disabled={!sign} onClick={() => signPdf(sign).then(b => saveBlob(b, 'order_sign.pdf'))}><Download size={15} />PDF</Button>
      </div>
    </section>
  )
}
