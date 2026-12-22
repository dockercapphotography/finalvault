/**
 * The prompt and reply clean-up for AI pose-tag suggestions, as tested in the
 * Nov 2026 blind comparison (Gemma 4 won 13 of 18; see the project doc
 * claude/ai-vision-exploration.md). Kept free of worker APIs so it can be
 * tested in Node.
 */

export const POSE_TAG_MODEL = '@cf/google/gemma-4-26b-a4b-it'

// groups: [{ name, single_choice, tags: [{ tag, definition }] }] -- manual-only
// tags already removed by the caller. existingTags: the tags the image
// already has, so new-tag ideas don't repeat them.
//
// v1.7.0 follow-up (Dec 20): new tags used to be "ALWAYS suggest 1 to 3",
// so nearly every pose came back with new tags, often rewordings of tags
// the photographer already has. Now they're asked for only where the
// vocabulary doesn't cover something, with a checklist of what to look at
// (kind of shoot, clothing and accessories, props and setting, body
// emphasis) and an empty list when it's all covered. A first version that
// called new tags "usually not needed" stopped suggesting even obvious
// gaps (bridal poses with no bride/veil tags got none), so it doesn't
// discourage them any more than that.
//
// Names: many pose reference cards print the pose's name on the image (a
// caption under the illustration). The model uses that text as the name
// when there is one, and ignores watermarks, logos and signatures.
export function buildPosePrompt(groups, existingTags = []) {
  const list = groups
    .filter(g => g.tags.length)
    .map(g => `- ${g.name}${g.single_choice ? ' (pick at most ONE)' : ''}: ${g.tags.map(t => t.tag).join(', ')}`)
    .join('\n')
  const defs = groups.flatMap(g => g.tags).filter(t => t.definition)
    .map(t => `- "${t.tag}": ${t.definition}`).join('\n')
  const already = existingTags.map(t => String(t).trim()).filter(Boolean)
  // v1.7.1: where a new tag would go. Pick-one groups are left out: a new tag
  // there would count as one of the choices.
  const groupNames = groups.filter(g => !g.single_choice).map(g => g.name).filter(Boolean)
  return `You tag pose reference images (photos or illustrations) for a portrait and cosplay photographer.
Look at the image and choose every tag that clearly applies, using ONLY tags from this vocabulary (copy them exactly).
The words before each colon are group names, not tags: never include them. Skip any group where nothing applies (do not write "none").
${list}
${defs ? `\nWhat some tags mean:\n${defs}\n` : ''}
Only tag what is clearly visible. If the description you write contradicts a tag, drop the tag.
List each tag once.
${already.length ? `This image already has these tags: ${already.join(', ')}.\n` : ''}Then suggest up to 3 new tags for anything important a photographer would search for that the vocabulary does not cover. Check especially:
- the kind of shoot or occasion (for example bridal, maternity, graduation, boudoir, cosplay)
- notable clothing, costume or accessories (for example wedding dress, veil, bouquet, armor, wig)
- props and the setting (for example chair, staircase, window light, forest)
- body emphasis (plain, professional terms, including anatomical ones where relevant for boudoir work, e.g. "buttocks focus", "breast focus", "legs focus"; avoid slang)
Do not suggest a synonym, plural or rewording of a vocabulary tag or of a tag the image already has. If the vocabulary already covers everything important, return an empty list.
${groupNames.length ? `For each new tag, also say which ONE of these groups it belongs in: ${groupNames.join(', ')}. If none of them fits a tag, leave that tag out of "new_tag_groups".\n` : ''}Also give the pose a short name of 2 to 5 words that a photographer would know it by (for example "Over the Shoulder Glance"), in Title Case.
If the image itself shows a caption or title naming the pose (printed text such as a label under an illustration, for example "Veil Blowing Behind"), use that text as the name, exactly as written, in Title Case. Ignore watermarks, logos, signatures, website addresses and studio names: they are not pose names.
The description must be ONE sentence of at most 25 words.
Reply with JSON only, no other text:
{"tags": [<tags from the vocabulary>], "new_tags": [<0 to 3 new tags>], "new_tag_groups": {"<new tag>": "<group name>"}, "description": "<one sentence, max 25 words, describing the pose>", "name": "<2 to 5 word name>"}
Your whole reply must be that JSON object.`
}

// Workers AI may hand back the model's JSON already parsed, as a string
// (sometimes wrapped in prose or code fences), or under choices[0].
export function extractReply(result) {
  if (result == null) return null
  const candidate = result.response ?? result.choices?.[0]?.message?.content ?? result
  if (candidate && typeof candidate === 'object') {
    return Array.isArray(candidate.tags) ? candidate : null
  }
  const m = String(candidate).match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const o = JSON.parse(m[0])
    return Array.isArray(o.tags) ? o : null
  } catch {
    return null
  }
}

const norm = (t) => String(t).toLowerCase().trim().replace(/^[^:]+:\s*/, '').replace(/\s+/g, ' ')

// For spotting near-duplicates of tags you already have: the same words in
// any order, ignoring plurals, punctuation and a few small linking words.
// Deliberately conservative (no "sounds similar" matching), so a tag that
// really is different is never dropped: "legs focus", "leg focus" and
// "focus on legs" match; "leg focus" and "thigh focus" don't.
const LINKING_WORDS = new Set(['a', 'an', 'the', 'on', 'of', 'in', 'with', 'and'])
function singular(w) {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y'
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) return w.slice(0, -1)
  return w
}
export function tagKey(t) {
  const words = norm(t).replace(/[^a-z0-9\s-]/g, ' ').split(/[\s-]+/)
    .filter(w => w && !LINKING_WORDS.has(w)).map(singular)
  return words.sort().join(' ')
}

// Keep only vocabulary tags (once each, at most one per single-choice group),
// drop tags the image already has, and tidy the new-tag suggestions.
export function cleanSuggestions(reply, groups, existingTags = []) {
  const groupOf = new Map()
  for (const g of groups) for (const t of g.tags) groupOf.set(t.tag, g)
  const have = new Set(existingTags.map(norm))
  // Near-duplicate check for new tags: your vocabulary and the image's tags.
  const knownKeys = new Set([...groupOf.keys(), ...existingTags].map(tagKey))

  const tags = []
  const usedSingle = new Set()
  for (const raw of reply?.tags ?? []) {
    const t = norm(raw)
    const g = groupOf.get(t)
    if (!g || tags.includes(t) || have.has(t)) continue
    if (g.single_choice) {
      if (usedSingle.has(g.name)) continue
      usedSingle.add(g.name)
    }
    tags.push(t)
  }

  const newTags = []
  const newKeys = new Set()
  for (const raw of reply?.new_tags ?? []) {
    const t = norm(raw)
    const key = tagKey(t)
    if (!t || !key || t.length > 60 || knownKeys.has(key) || newKeys.has(key)) continue
    newTags.push(t)
    newKeys.add(key)
    if (newTags.length === 3) break
  }

  const description = typeof reply?.description === 'string'
    ? reply.description.trim().slice(0, 300)
    : ''

  // A short name, without wrapping quotes or a closing full stop.
  const name = typeof reply?.name === 'string'
    ? reply.name.trim().replace(/^["'\u201c\u201d]+|["'\u201c\u201d.]+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 80)
    : ''

  // v1.7.1: the group each new tag should go in, by the name of a group the
  // photographer really has (any capitalisation) that isn't pick-one. Anything
  // else is left out, and that tag joins "Other" when accepted.
  const groupByName = new Map(groups.filter(g => !g.single_choice && g.name).map(g => [g.name.toLowerCase().trim(), g.name]))
  const asked = reply?.new_tag_groups && typeof reply.new_tag_groups === 'object' && !Array.isArray(reply.new_tag_groups)
    ? reply.new_tag_groups : {}
  const askedFor = new Map(Object.entries(asked).map(([tag, group]) => [norm(tag), group]))
  const newTagGroups = {}
  for (const tag of newTags) {
    const group = groupByName.get(String(askedFor.get(tag) ?? '').toLowerCase().trim())
    if (group) newTagGroups[tag] = group
  }

  return { tags, newTags, newTagGroups, description, name }
}

// ── Tag tidy-up (v1.7.1) ─────────────────────────────────────────────────
// Names only: no photos are sent. The model looks for tags that mean the
// same thing and, for tags sitting in "Other", picks one of the
// photographer's own groups.
export const TIDY_MAX_TAGS = 400
export const TIDY_MAX_CLUSTERS = 40
export const TIDY_MAX_GROUP = 4

// tags: [{ tag, group }] (group = the group's name); groupNames: the groups a
// tag in "Other" may move to (pick-one groups and Other itself left out).
export function buildTidyPrompt(tags, groupNames = []) {
  const list = tags.map(t => `- ${t.tag}`).join('\n')
  const inOther = tags.filter(t => String(t.group || '').toLowerCase().trim() === 'other').map(t => t.tag)
  return `You help a portrait and cosplay photographer tidy the tag list for their pose reference library.
Here is every tag:
${list}

1. Find groups of tags that mean the same thing or are near enough that one tag would do (for example "bridal" and "bridal portrait", "hands on hips" and "hand on hip"). Rules:
- Only tags that are really the same idea. A general tag and its specific kinds are NOT duplicates (for example "sitting" and "sitting on steps", or "bridal" and "veil").
- Each group has 2 to 4 tags, written exactly as above.
- A tag may appear in only ONE group in your whole answer. Never repeat a tag.
- At most 15 groups. If you are unsure about a pair, leave it out. If nothing overlaps, return an empty list.
${inOther.length && groupNames.length ? `2. These tags are in a catch-all group called "Other": ${inOther.join(', ')}.
For each one that clearly belongs in one of these groups, name the group: ${groupNames.join(', ')}. Leave a tag out if none fits.
` : ''}Reply with JSON only, no other text:
{"duplicates": [["<tag>", "<tag>"]], "groups": {"<tag in Other>": "<group name>"}}
Your whole reply must be that JSON object.`
}

export function extractTidyReply(result) {
  if (result == null) return null
  const candidate = result.response ?? result.choices?.[0]?.message?.content ?? result
  const isMap = o => o && typeof o === 'object' && !Array.isArray(o)
  if (isMap(candidate)) return candidate
  // Workers AI may hand the JSON back as text, sometimes inside code fences
  // or after a few words. Any JSON object counts: cleanTidyReply copes with
  // missing parts, and an empty answer simply means nothing was found.
  const text = String(candidate)
  const m = text.match(/\{[\s\S]*\}/)
  if (m) {
    try {
      const o = JSON.parse(m[0])
      if (isMap(o)) return o
    } catch { /* fall through to the rescue below */ }
  }
  return salvageTidyReply(text)
}

// An answer that ran out of room part-way (the model sometimes loops) can't
// be parsed whole, but the finished pairs before the cut are fine to use.
export function salvageTidyReply(text) {
  const start = text.indexOf('"duplicates"')
  if (start < 0) return null
  const groupsAt = text.indexOf('"groups"', start)
  const dupText = groupsAt > 0 ? text.slice(start, groupsAt) : text.slice(start)
  const duplicates = []
  for (const hit of dupText.matchAll(/\[\s*"[^"\]]*"(?:\s*,\s*"[^"\]]*")+\s*\]/g)) {
    try { duplicates.push(JSON.parse(hit[0])) } catch { /* skip */ }
  }
  const groups = {}
  if (groupsAt > 0) {
    for (const hit of text.slice(groupsAt).matchAll(/"([^"]+)"\s*:\s*"([^"]+)"/g)) groups[hit[1]] = hit[2]
    delete groups.groups
  }
  return duplicates.length || Object.keys(groups).length ? { duplicates, groups } : null
}

// Keep only names that are really on the list: each tag in at most one
// cluster of two or more, and a group for a tag in "Other" only when it is a
// group the photographer has (not Other, not pick-one).
export function cleanTidyReply(reply, tags, groups) {
  const known = new Set(tags.map(t => t.tag))
  const used = new Set()
  const duplicates = []
  for (const raw of Array.isArray(reply?.duplicates) ? reply.duplicates : []) {
    if (!Array.isArray(raw)) continue
    const names = []
    for (const n of raw) {
      const t = norm(n)
      if (known.has(t) && !used.has(t) && !names.includes(t)) names.push(t)
    }
    // 2 to 4 tags. A bigger group is almost always the model looping.
    if (names.length < 2 || names.length > TIDY_MAX_GROUP) continue
    names.forEach(n => used.add(n))
    duplicates.push(names)
    if (duplicates.length >= TIDY_MAX_CLUSTERS) break
  }

  const inOther = new Set(tags.filter(t => String(t.group || '').toLowerCase().trim() === 'other').map(t => t.tag))
  const groupByName = new Map(groups
    .filter(g => !g.single_choice && g.name && g.name.toLowerCase().trim() !== 'other')
    .map(g => [g.name.toLowerCase().trim(), g.name]))
  const asked = reply?.groups && typeof reply.groups === 'object' && !Array.isArray(reply.groups) ? reply.groups : {}
  const groupFor = {}
  for (const [rawTag, rawGroup] of Object.entries(asked)) {
    const t = norm(rawTag)
    const g = groupByName.get(String(rawGroup ?? '').toLowerCase().trim())
    if (inOther.has(t) && g) groupFor[t] = g
  }
  return { duplicates, groups: groupFor }
}
