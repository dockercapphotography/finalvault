import { Copy, ExternalLink, Link2, MoreHorizontal, RefreshCw } from 'lucide-react'
import PortalMenu from '../ui/PortalMenu.jsx'
import Toggle from '../ui/Toggle.jsx'

// The client portal on a client's page (New UI). password: its settings.
const line = '1px solid var(--border)'

export default function PortalCard({ client, link, onCopy, onChat, password, onToast }) {
  const first = client.first_name || 'the client'
  const renew = () => link.renew().then(() => onToast({ message: 'New link made. The old one no longer works.', type: 'success' }), e => onToast({ message: e.message, type: 'error' }))
  return (
    <section className="rounded-2xl overflow-hidden text-sm" data-testid="client-portal" style={{ border: line, background: 'var(--surface)', color: 'var(--text)' }}>
      <div className="flex items-center gap-1 pl-4 md:pl-5 pr-2 py-2.5" style={{ minHeight: 56 }}>
        <h2 className="text-[15px] font-semibold flex-1" style={{ margin: 0 }}>Client portal</h2>
        <button type="button" onClick={onCopy} data-testid="portal-copy" className="inline-flex items-center gap-1.5 px-3 font-medium rounded-lg" style={{ minHeight: 40, color: 'var(--accent-ink, var(--accent))', background: 'none', border: 'none' }}>{link.url ? <><Copy size={15} />Copy link</> : <><Link2 size={15} />Create the link</>}</button>
        {link.url && <PortalMenu mobileList width={190} triggerLabel="More for the portal link" triggerClassName="flex items-center justify-center rounded-lg" triggerStyle={{ width: 36, height: 40, cursor: 'pointer', color: 'var(--text-secondary)' }} trigger={<MoreHorizontal size={17} />}
          items={[{ label: 'Make a new link', icon: <RefreshCw size={14} />, danger: true, confirm: { title: 'Make a new link?', message: 'The link they have now stops working right away.', confirmLabel: 'Make it', onConfirm: renew } }]} />}
      </div>
      {link.url && <>
        <div className="px-4 md:px-5 py-3" style={{ borderTop: line }}><Toggle checked={client.chat_enabled !== false} onChange={onChat} testId="client-chat-toggle" label="Messages" description={`${first} can write to you there, even without a session.`} /></div>
        {password}
        <a href={link.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 px-4 md:px-5" style={{ borderTop: line, minHeight: 48, color: 'var(--text)', textDecoration: 'none' }}><span className="flex-1">Open it as {first} sees it</span><ExternalLink size={16} style={{ color: 'var(--text-muted)' }} /></a>
      </>}
    </section>
  )
}
