// tests/fixtures/poseLock.js
//
// v1.7.1 item 6: helpers for the locked-folder specs. Folders are locked
// the way the app does it, through the database functions, signed in as this
// worker's account (a lock can't be set with the service key alone: the lock
// flag only changes through set_pose_folder_locked). Everything made here is
// named so cleanupLocks can find it: folders start with "PW Lock", poses with
// "pw-lock-".

import { createClient } from '@supabase/supabase-js'
import { sb } from './invoices.js'

export const PIN = '135790'

// This worker's account, signed in (not the service key).
export async function userClient() {
  const c = createClient(
    process.env.PLAYWRIGHT_SUPABASE_URL,
    process.env.VITE_SUPABASE_ANON_KEY || process.env.PLAYWRIGHT_SUPABASE_SERVICE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } },
  )
  const { error } = await c.auth.signInWithPassword({
    email: process.env.PLAYWRIGHT_TEST_EMAIL,
    password: process.env.PLAYWRIGHT_TEST_PASSWORD,
  })
  if (error) throw new Error(`Could not sign in the test account: ${error.message}`)
  return c
}

async function rpc(c, name, args) {
  const { data, error } = await c.rpc(name, args)
  if (error) throw new Error(`${name}: ${error.message}`)
  return data
}

// Poses named pw-lock-<name>, put in a folder, and the folder locked.
// `also` poses go into a second, unlocked folder as well.
export async function seedLockedFolder(pid, { folder = 'PW Lock Boudoir', names = ['a', 'b'], also = [] } = {}) {
  const rows = names.map(name => ({
    id: crypto.randomUUID(), photographer_id: pid, title: `pw-lock-${name}`,
    r2_key: `photographers/${pid}/poses/library/pw-lock-${crypto.randomUUID()}.webp`,
    file_size: 1000, width: 40, height: 20, tags: ['pw-lock'],
  }))
  const { error } = await sb().from('pose_library_images').insert(rows)
  if (error) throw error
  const { data: locked, error: e2 } = await sb().from('pose_folders').insert({ photographer_id: pid, name: folder }).select().single()
  if (e2) throw e2
  const { error: e3 } = await sb().from('pose_folder_items')
    .insert(rows.map(r => ({ folder_id: locked.id, image_id: r.id, photographer_id: pid })))
  if (e3) throw e3

  let open = null
  if (also.length) {
    const { data: o, error: e4 } = await sb().from('pose_folders').insert({ photographer_id: pid, name: 'PW Lock Open' }).select().single()
    if (e4) throw e4
    open = o
    const { error: e5 } = await sb().from('pose_folder_items')
      .insert(rows.filter(r => also.includes(r.title.replace('pw-lock-', ''))).map(r => ({ folder_id: o.id, image_id: r.id, photographer_id: pid })))
    if (e5) throw e5
  }

  const c = await userClient()
  await rpc(c, 'set_pose_pin', { p_pin: PIN })
  await rpc(c, 'set_pose_folder_locked', { p_folder_id: locked.id, p_locked: true })
  return { client: c, folder: locked, open, poses: Object.fromEntries(rows.map(r => [r.title.replace('pw-lock-', ''), r])) }
}

// Call after the tests' sessions are gone (a pose on a shot list can't be
// deleted). Removes the folders, poses, PIN and unlocks made here.
export async function cleanupLocks(pid) {
  await sb().from('pose_folders').delete().eq('photographer_id', pid).like('name', 'PW Lock%')
  await sb().from('pose_library_images').delete().eq('photographer_id', pid).like('r2_key', '%/poses/library/pw-lock-%')
  await sb().from('pose_unlocks').delete().eq('photographer_id', pid)
  await sb().from('pose_pin_resets').delete().eq('photographer_id', pid)
  await sb().from('pose_pins').delete().eq('photographer_id', pid)
  await sb().from('pose_tag_vocabulary').delete().eq('photographer_id', pid).like('tag', 'pw-lock%')
}
