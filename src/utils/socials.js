// Social media of clients: the platforms, and how a name becomes a link.
// Saved on a client as [{ platform, name }] (sql/203). In a questionnaire the
// answer is a list of lines, "Instagram: @jamie", which everything that shows
// answers can print as they are.
//   at    : the name is written with an @
//   hosts : to take the name out of a pasted link

export const PLATFORMS = [
  { id: 'instagram', label: 'Instagram', at: true, hosts: ['instagram.com'], url: n => `https://instagram.com/${n}` },
  { id: 'tiktok', label: 'TikTok', at: true, hosts: ['tiktok.com'], url: n => `https://tiktok.com/@${n}` },
  { id: 'x', label: 'X', at: true, hosts: ['x.com', 'twitter.com'], url: n => `https://x.com/${n}` },
  { id: 'facebook', label: 'Facebook', hint: 'Name or link', hosts: ['facebook.com', 'fb.com'], url: n => (/\s/.test(n) ? `https://facebook.com/search/people?q=${n}` : `https://facebook.com/${n}`) },
  { id: 'threads', label: 'Threads', at: true, hosts: ['threads.net', 'threads.com'], url: n => `https://threads.net/@${n}` },
  { id: 'bluesky', label: 'Bluesky', at: true, hosts: ['bsky.app'], url: n => `https://bsky.app/profile/${n.includes('.') ? n : `${n}.bsky.social`}` },
  { id: 'youtube', label: 'YouTube', at: true, hosts: ['youtube.com'], url: n => `https://youtube.com/${/^(channel|c|user)\//.test(n) ? n : `@${n}`}` },
  { id: 'twitch', label: 'Twitch', at: true, hosts: ['twitch.tv'], url: n => `https://twitch.tv/${n}` },
  { id: 'website', label: 'Website', hint: 'yoursite.com', hosts: [], url: n => `https://${n}` },
]
const byId = Object.fromEntries(PLATFORMS.map(p => [p.id, p]))
export const platformOf = id => byId[id]
// For a question: the ones the photographer chose, or all of them.
export const platformsOf = ids => { const list = PLATFORMS.filter(p => ids?.includes(p.id)); return list.length ? list : PLATFORMS }

// What someone typed or pasted -> the name alone
export function cleanName(platform, text) {
  const p = byId[platform], raw = String(text || '').trim()
  if (!p || !raw) return ''
  const bare = raw.replace(/^https?:\/\//i, '').replace(/^(www\.|m\.)/i, '')
  if (platform === 'website') return bare.replace(/\/+$/, '').replace(/\s+/g, '').slice(0, 200)
  const host = p.hosts.find(h => bare.toLowerCase().startsWith(h + '/'))
  if (!host) return raw.replace(/^@+/, '').trim().slice(0, 200)
  const [path, query] = bare.slice(host.length + 1).split('#')[0].split('?'), parts = path.split('/').filter(Boolean)
  if (platform === 'facebook' && parts[0] === 'profile.php') return `profile.php?${query || ''}`.slice(0, 200)
  const keep = platform === 'bluesky' && parts[0] === 'profile' ? parts.slice(1, 2) : platform === 'youtube' && ['channel', 'c', 'user'].includes(parts[0]) ? parts.slice(0, 2) : parts.slice(0, 1)
  return keep.join('/').replace(/^@+/, '').slice(0, 200)
}

export const shownName = ({ platform, name }) => (byId[platform]?.at && !name.includes('/') ? `@${name}` : name)
// Spaces and the like can't break out of the address.
export const linkOf = ({ platform, name }) => { const p = byId[platform]; return p ? encodeURI(p.url(name)) : undefined }

export const toAnswer = list => list.map(s => `${byId[s.platform].label}: ${shownName(s)}`)
export const fromAnswer = value => (Array.isArray(value) ? value : []).map(line => {
  const at = String(line).indexOf(':'), platform = String(line).slice(0, at).trim().toLowerCase()
  return at > 0 && byId[platform] ? { platform, name: String(line).slice(at + 1).trim().replace(/^@+/, '') } : null
}).filter(s => s?.name)
