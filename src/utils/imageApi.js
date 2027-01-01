import { supabase } from '../supabaseClient.js'

export async function getImages(galleryId) {
  const { data, error } = await supabase
    .from('gallery_images')
    .select('id, original_r2_key, preview_r2_key, web_r2_key, file_name, file_size, width, height, sort_order, uploaded_at, updated_at, set_id, watermark_id, allow_downloads, hidden_from_others')
    .eq('gallery_id', galleryId)
    .is('deleted_at', null)
    .order('sort_order', { ascending: true })

  if (error) throw error
  return data
}

export async function addImage(data) {
  const { data: inserted, error } = await supabase
    .from('gallery_images')
    .insert(data)
    .select()
    .single()

  if (error) throw error
  return inserted
}

export async function deleteImage(id) {
  const { error } = await supabase
    .from('gallery_images')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)

  if (error) throw error
}

export async function saveImageOrder(orderedIds) {
  const results = await Promise.all(
    orderedIds.map((id, index) =>
      supabase
        .from('gallery_images')
        .update({ sort_order: index })
        .eq('id', id)
    )
  )
  const failed = results.filter(r => r.error)
  if (failed.length > 0) throw new Error(failed[0].error.message)
}

// v1.7.0 (145): turn downloads on or off for some photos. A photo can be
// downloaded only if both it and its set allow it.
export async function setImagesAllowDownloads(imageIds, allow) {
  const { error } = await supabase
    .from('gallery_images')
    .update({ allow_downloads: allow })
    .in('id', imageIds)
  if (error) throw error
}

// watermarkId null = no watermark. updated_at changes too, so every page
// showing the photo fetches its new preview. Returns the new updated_at.
export async function updateImageWatermark(imageId, watermarkId) {
  const updatedAt = new Date().toISOString()
  const { error } = await supabase
    .from('gallery_images')
    .update({ watermark_id: watermarkId, updated_at: updatedAt })
    .eq('id', imageId)
  if (error) throw error
  return updatedAt
}

export async function updateImageName(imageId, fileName) {
  const { data, error } = await supabase
    .from('gallery_images')
    .update({ file_name: fileName })
    .eq('id', imageId)
    .select()
    .single()
  if (error) throw error
  return data
}

// v1.7.1: a replaced photo keeps its row (name, order, set, favorites) and
// gets new files.
export async function replaceImageFiles(imageId, fields) {
  const { data, error } = await supabase
    .from('gallery_images')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', imageId)
    .select()
    .single()
  if (error) throw error
  return data
}
