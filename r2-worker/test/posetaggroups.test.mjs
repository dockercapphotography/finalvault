// v1.7.1: the AI suggests a group for each new tag.
// Run from the repo root:  node --test r2-worker/test/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildPosePrompt, cleanSuggestions } from '../src/utils/poseTagging.js'

const groups = [
  { name: 'People', single_choice: false, tags: [{ tag: 'solo' }] },
  { name: 'Framing', single_choice: true, tags: [{ tag: 'full body' }] },
  { name: 'Occasion', single_choice: false, tags: [] },
]

test('prompt lists the groups a new tag can go in, without pick-one groups', () => {
  const p = buildPosePrompt(groups)
  assert.match(p, /which ONE of these groups it belongs in: People, Occasion\./)
  assert.doesNotMatch(p, /belongs in:[^.]*Framing/)
  assert.match(p, /"new_tag_groups": \{"<new tag>": "<group name>"\}/)
  assert.match(p, /leave that tag out of "new_tag_groups"/)
})

test('prompt has no group line when every group is pick-one', () => {
  const p = buildPosePrompt([{ name: 'Framing', single_choice: true, tags: [{ tag: 'full body' }] }])
  assert.doesNotMatch(p, /which ONE of these groups/)
})

test('a new tag keeps the group named for it, spelled as yours', () => {
  const r = cleanSuggestions({ tags: [], new_tags: ['Bridal', 'veil'], new_tag_groups: { Bridal: ' occasion', veil: 'PEOPLE' } }, groups)
  assert.deepEqual(r.newTags, ['bridal', 'veil'])
  assert.deepEqual(r.newTagGroups, { bridal: 'Occasion', veil: 'People' })
})

test('unknown groups, pick-one groups and tags that were dropped are left out', () => {
  const r = cleanSuggestions({
    tags: [], new_tags: ['bridal', 'garter', 'solos', 'x'],
    new_tag_groups: { bridal: 'Wedding', garter: 'Framing', solos: 'People', ghost: 'Occasion', x: 7 },
  }, groups)
  assert.deepEqual(r.newTags, ['bridal', 'garter', 'x'])
  assert.deepEqual(r.newTagGroups, {})
})

test('a reply without groups, or with them in a strange shape, still works', () => {
  for (const odd of [undefined, null, [], 'Occasion', 5, ['Occasion']]) {
    const r = cleanSuggestions({ tags: [], new_tags: ['bridal'], new_tag_groups: odd }, groups)
    assert.deepEqual(r.newTags, ['bridal'])
    assert.deepEqual(r.newTagGroups, {})
  }
})
