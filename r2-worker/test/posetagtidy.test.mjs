// v1.7.1: tag tidy-up (AI finds duplicate tags and groups for tags in Other).
// Run from the repo root:  node --test r2-worker/test/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildTidyPrompt, extractTidyReply, cleanTidyReply } from '../src/utils/poseTagging.js'

const tags = [
  { tag: 'bridal', group: 'Occasion' },
  { tag: 'bridal portrait', group: 'Other' },
  { tag: 'veil', group: 'Other' },
  { tag: 'sitting', group: 'Pose' },
  { tag: 'seated', group: 'Other' },
]
const groups = [
  { name: 'Occasion', single_choice: false }, { name: 'Pose', single_choice: false },
  { name: 'Framing', single_choice: true }, { name: 'Other', single_choice: false },
]

test('prompt lists tag names and asks for groups only for tags in Other', () => {
  const p = buildTidyPrompt(tags, ['Occasion', 'Pose'])
  assert.match(p, /- bridal portrait/)
  assert.match(p, /"Other": bridal portrait, veil, seated\./)
  assert.match(p, /name the group: Occasion, Pose\./)
})

test('prompt skips the group step when nothing is in Other', () => {
  const p = buildTidyPrompt([{ tag: 'a', group: 'Pose' }, { tag: 'b', group: 'Pose' }], ['Pose'])
  assert.doesNotMatch(p, /catch-all/)
})

test('reply is read from plain, fenced or wrapped JSON', () => {
  const o = { duplicates: [['a', 'b']], groups: {} }
  assert.deepEqual(extractTidyReply({ response: o }), o)
  assert.deepEqual(extractTidyReply({ response: 'Sure!\n```json\n' + JSON.stringify(o) + '\n```' }), o)
  assert.equal(extractTidyReply({ response: 'no idea' }), null)
  assert.equal(extractTidyReply(null), null)
})

test('only real tags come back, once each, in clusters of two or more', () => {
  const r = cleanTidyReply({
    duplicates: [['Bridal', 'bridal portrait', 'made up'], ['sitting', 'seated'], ['sitting', 'bridal'], ['veil'], 'x', ['bridal portrait', 'bridal portrait']],
  }, tags, groups)
  assert.deepEqual(r.duplicates, [['bridal', 'bridal portrait'], ['sitting', 'seated']])
})

test('a group is kept only for a tag in Other and a group you have that is not Other or pick-one', () => {
  const r = cleanTidyReply({ duplicates: [], groups: {
    veil: ' occasion', seated: 'Framing', 'bridal portrait': 'Other', sitting: 'Pose', bridal: 'Pose', ghost: 'Pose',
  } }, tags, groups)
  assert.deepEqual(r.groups, { veil: 'Occasion' })
})

test('odd shapes do not throw', () => {
  assert.deepEqual(cleanTidyReply({ duplicates: 'x', groups: ['y'] }, tags, groups), { duplicates: [], groups: {} })
  assert.deepEqual(cleanTidyReply(null, tags, groups), { duplicates: [], groups: {} })
})
