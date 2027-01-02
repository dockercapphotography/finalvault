import { supabase } from '../supabaseClient.js'

// ── Galleries ────────────────────────────────────────────────────────────────

export async function getBookmarkedGalleries() {
  const { data: { user } } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('pinned_galleries')
    .select('gallery_id, created_at, galleries(*)')
    .eq('photographer_id', user.id)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data.map(row => row.galleries)
}

export async function bookmarkGallery(galleryId) {
  const { data: { user } } = await supabase.auth.getUser()
  const { error } = await supabase
    .from('pinned_galleries')
    .upsert({ photographer_id: user.id, gallery_id: galleryId }, { onConflict: 'photographer_id,gallery_id' })
  if (error) throw error
}

export async function unbookmarkGallery(galleryId) {
  const { data: { user } } = await supabase.auth.getUser()
  const { error } = await supabase
    .from('pinned_galleries')
    .delete()
    .eq('photographer_id', user.id)
    .eq('gallery_id', galleryId)
  if (error) throw error
}

export async function getBookmarkedGalleryIds() {
  const { data: { user } } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('pinned_galleries')
    .select('gallery_id')
    .eq('photographer_id', user.id)
  if (error) throw error
  return new Set(data.map(r => r.gallery_id))
}

// ── Images ───────────────────────────────────────────────────────────────────

export async function getBookmarkedImages() {
  const { data: { user } } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('pinned_images')
    .select(`
      image_id, created_at,
      gallery_images (
        id, file_name, preview_r2_key, original_r2_key, watermark_id, updated_at,
        galleries!gallery_images_gallery_id_fkey ( id, title )
      )
    `)
    .eq('photographer_id', user.id)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data.map(row => ({
    ...row.gallery_images,
    galleryTitle: row.gallery_images?.galleries?.title,
    galleryId: row.gallery_images?.galleries?.id,
  }))
}

export async function bookmarkImage(imageId) {
  const { data: { user } } = await supabase.auth.getUser()
  const { error } = await supabase
    .from('pinned_images')
    .upsert({ photographer_id: user.id, image_id: imageId }, { onConflict: 'photographer_id,image_id' })
  if (error) throw error
}

export async function unbookmarkImage(imageId) {
  const { data: { user } } = await supabase.auth.getUser()
  const { error } = await supabase
    .from('pinned_images')
    .delete()
    .eq('photographer_id', user.id)
    .eq('image_id', imageId)
  if (error) throw error
}

export async function getBookmarkedImageIds() {
  const { data: { user } } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('pinned_images')
    .select('image_id')
    .eq('photographer_id', user.id)
  if (error) throw error
  return new Set(data.map(r => r.image_id))
}

// ── The Bookmarked page in the New UI ────────────────────────────────────────

// Deleted photos, and those in a gallery that is locked right now, are left out.
export async function getBookmarkedPhotos() {
  const { data: { user } } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('pinned_images')
    .select(`
      created_at,
      photo:gallery_images!inner (
        id, gallery_id, file_name, file_size, width, height, preview_r2_key, original_r2_key, web_r2_key, watermark_id, updated_at, deleted_at,
        gallery:galleries!gallery_images_gallery_id_fkey ( id, title, is_locked )
      )
    `)
    .eq('photographer_id', user.id)
    .is('photo.deleted_at', null)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data.filter(r => r.photo).map(r => ({ ...r.photo, gallery_title: r.photo.gallery?.title || '', bookmarked_at: r.created_at }))
}

export async function getBookmarkedGalleryCards() {
  const { data: { user } } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('pinned_galleries')
    .select(`
      created_at,
      gallery:galleries!inner (
        id, title, client_name, event_date, created_at, cover_r2_key, is_locked,
        cover:gallery_images!cover_image_id ( preview_r2_key ),
        count:gallery_images!gallery_images_gallery_id_fkey ( count )
      )
    `)
    .eq('photographer_id', user.id)
    .is('gallery.count.deleted_at', null)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data.filter(r => r.gallery).map(({ gallery: g, created_at }) => ({ ...g, cover_key: g.cover_r2_key || g.cover?.preview_r2_key || null, photos: g.count?.[0]?.count || 0, bookmarked_at: created_at }))
}

const TABLES = { photos: ['pinned_images', 'image_id'], galleries: ['pinned_galleries', 'gallery_id'] }

// kind: 'photos' or 'galleries'.
export async function removeBookmarks(kind, ids) {
  const [table, column] = TABLES[kind]
  const { data: { user } } = await supabase.auth.getUser()
  const { error } = await supabase.from(table).delete().eq('photographer_id', user.id).in(column, ids)
  if (error) throw error
}

// Undo: back in the places they had.
export async function restoreBookmarks(kind, items) {
  const [table, column] = TABLES[kind]
  const { data: { user } } = await supabase.auth.getUser()
  const { error } = await supabase.from(table)
    .upsert(items.map(i => ({ photographer_id: user.id, [column]: i.id, created_at: i.bookmarked_at })), { onConflict: `photographer_id,${column}` })
  if (error) throw error
}
