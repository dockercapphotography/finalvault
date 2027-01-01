import QRCode from 'qrcode'
import { supabase } from '../../supabaseClient.js'
import { findOrderPage, getOrderItems, printedOrderUrl } from '../../utils/orderApi.js'
import { getGalleryPhotoRows, loadGalleryPhoto, shrink } from '../collage/photos.js'
import { blackLogo, signContent } from '../orders/sign.js'
import { signStyle } from '../orders/signStyle.js'
import { putPhoto } from './local.js'

// The booth screen's settings are one row in tool_projects (sql/190). Gallery
// photos are saved by id only.

const TOOL = 'booth'
const table = () => supabase.from('tool_projects')
const checked = ({ data, error }) => { if (error) throw error; return data }

// { id, revision, settings }, or null before the first save.
export async function loadBooth() {
  const [row] = checked(await table().select('id, revision, content').eq('tool', TOOL).eq('kind', 'project').order('created_at').limit(1))
  return row ? { id: row.id, revision: row.revision, settings: row.content } : null
}

// Returns what is saved now. newer: another device saved in the meantime, and
// that version is the answer.
export async function saveBooth(saved, settings) {
  if (!saved) {
    const [row] = checked(await table().insert({ tool: TOOL, name: 'Booth screen', content: settings }).select('id, revision'))
    return { ...row, settings }
  }
  const [row] = checked(await table().update({ content: settings, revision: saved.revision + 1 }).eq('id', saved.id).eq('revision', saved.revision).select('id, revision'))
  if (row) return { ...row, settings }
  const now = await loadBooth()
  return now ? { ...now, newer: true } : saveBooth(null, settings)
}

// Everything on the monitor that isn't a photo: the code, the prices, the
// logo and the look of the sign. Without an order page there is no code.
export async function loadInfo(userId) {
  const [page, profile] = await Promise.all([
    findOrderPage(),
    supabase.from('photographers').select('business_name, display_name, logo_r2_key, logo_dark_r2_key, payment_links').eq('id', userId).single().then(checked),
  ])
  const rows = page ? await getOrderItems() : []
  const s = signContent(page || { methods: [] }, rows, profile)
  const style = signStyle(s.style)
  const logo = await blackLogo(s.logoKeys, 760, 170, style.block_ink).catch(() => null)
  return {
    studio: s.studio, style, logo: logo && logo.toDataURL('image/png'),
    code: page ? await QRCode.toString(printedOrderUrl(page.slug), { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) : null,
    slug: page?.slug || null,
    // What an extra photo can be sold as (PickEvent.jsx). bundled: there is a cheaper bundle of it.
    extras: rows.filter(r => r.visible && r.item?.active && Number(r.item.default_unit_price) > 0 && !r.choices.length && !r.deal_item_id)
      .map(r => ({ id: r.id, name: r.item.name, price: Number(r.item.default_unit_price), bundled: rows.some(x => x.deal_item_id === r.id) })),
    open: !!page?.is_open, title: s.headline, items: s.items, methods: s.methods, tips: !!s.tips,
  }
}

const jpeg = (cv, q) => new Promise((ok, no) => cv.toBlob(b => (b ? ok(b) : no(new Error('encode'))), 'image/jpeg', q))

// Loads a gallery photo and keeps it here at screen size.
export async function keepPhoto(row) {
  const { cv, w, h } = await loadGalleryPhoto(row)
  const [full, small, blur] = [await jpeg(cv, 0.88), await jpeg(shrink(cv, 320), 0.8), await jpeg(shrink(cv, 32), 0.8)]
  await putPhoto({ id: row.id, w, h, full, small, blur })
  cv.width = cv.height = 0 // gives the memory back right away
  return { id: row.id, w, h }
}

export { getGalleryPhotoRows }
