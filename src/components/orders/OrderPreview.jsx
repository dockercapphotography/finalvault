import { useEffect, useMemo, useRef, useState } from 'react'
import OrderMenu from './OrderMenu.jsx'
import { BigButton, TEXT, Total, textButton } from './publicStyle.jsx'
import { price } from '../../utils/orderApi.js'

// The order page as customers see it, drawn at phone size and scaled to fit.
// It works like the real one, except that nothing can be ordered.

const W = 390, H = 844, EDGE = 9

export default function OrderPreview({ page, rows, profile, marked, top }) {
  const box = useRef(null), screen = useRef(null)
  const [scale, setScale] = useState(0)
  const [cart, setCart] = useState({})
  useEffect(() => {
    const ro = new ResizeObserver(() => {
      const r = box.current.getBoundingClientRect()
      setScale(Math.min(1, r.width / (W + 2 * EDGE), r.height / (H + 2 * EDGE)))
    })
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])

  // The same as get_order_page (sql/193) makes of it.
  const shown = useMemo(() => ({
    studio: profile.business_name || profile.display_name || '', logo_key: profile.logo_r2_key,
    headline: page.headline, cover_key: page.cover_key, cover_x: page.cover_x, cover_y: page.cover_y, cover_zoom: page.cover_zoom,
    items: rows.filter(r => r.visible && r.item.active && Number(r.item.default_unit_price) > 0).map(r => ({
      id: r.id, name: r.item.name, price: Number(r.item.default_unit_price), blurb: r.blurb, photos: r.photos.map(p => p.key),
      choices: r.choices, sold_out: r.sold_out, deal_item_id: r.deal_item_id, deal_qty: r.deal_qty,
    })),
  }), [page, rows, profile])
  const total = shown.items.reduce((n, i) => n + Object.entries(cart).reduce((m, [k, qty]) => (k.startsWith(i.id) ? m + qty : m), 0) * i.price, 0)

  // Brings what is being changed into view: an item, or the top of the page.
  useEffect(() => {
    const el = screen.current?.querySelector('[data-marked]')
    if (el || top) screen.current?.scrollTo({ top: el ? el.offsetTop - 200 : 0 })
  }, [marked, top, scale])

  return (
    <div ref={box} className="w-full flex items-center justify-center" style={{ flex: 1, minHeight: 0 }}>
      {scale > 0 && (
        <div className="relative shrink-0" style={{ width: (W + 2 * EDGE) * scale, height: (H + 2 * EDGE) * scale }} data-testid="order-preview">
          <div style={{ position: 'absolute', left: 0, top: 0, width: W, height: H, boxSizing: 'content-box', border: `${EDGE}px solid #15171b`, borderRadius: 44, overflow: 'hidden', transform: `scale(${scale})`, transformOrigin: '0 0', boxShadow: '0 10px 34px rgba(0,0,0,0.25)' }}>
            <div ref={screen} className="fv-order fv-light relative" style={{ height: '100%', overflowY: 'auto', scrollbarWidth: 'none', background: '#fff', color: TEXT, colorScheme: 'light' }}>
              <div className="flex flex-col" style={{ minHeight: '100%' }}>
                <OrderMenu page={shown} cart={cart} onCart={setCart} marked={marked}>
                  {page.tips_on && !total
                    ? <p style={{ ...textButton, margin: '0 0 6px', textAlign: 'center', lineHeight: '44px', cursor: 'default' }}>Just want to leave a tip?</p>
                    : <Total amount={price(total)} />}
                  <div aria-hidden="true"><BigButton disabled={!total} tabIndex={-1}>Next</BigButton></div>
                </OrderMenu>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
