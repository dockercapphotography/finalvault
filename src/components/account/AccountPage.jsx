import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AtSign, Bell, Building2, ChevronLeft, ChevronRight, CreditCard, Globe, HardDrive, Image as ImageIcon, LayoutTemplate, ReceiptText, ShieldCheck, Tag, User, Users, Wrench } from 'lucide-react'
import UnderlineTabs from '../ui/UnderlineTabs.jsx'
import NotificationsTable from './NotificationsTable.jsx'
import { NewAccount } from './newAccount.js'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import './account.css'

// Account in the New UI: a menu on the left and one subject at a time. Where
// there is no room for both, it opens with the menu. The sections themselves
// come from routes/Account.jsx (parts) and are shared with the old page.

const MENU = [
  ['You', [['profile', 'Profile', User], ['notifications', 'Notifications', Bell], ['signin', 'Sign-in and PIN', ShieldCheck], ['storage', 'Storage', HardDrive]]],
  ['Your business', [['business', 'Business details', Building2], ['logos', 'Logos and watermarks', ImageIcon], ['social', 'Social links', AtSign], ['website', 'Website and domain', Globe]]],
  ['Your work', [['templates', 'Templates', LayoutTemplate], ['payments', 'Payments', CreditCard], ['catalog', 'Price list', ReceiptText], ['tags', 'Tags', Tag]]],
]
const ADMIN = ['FinalVault', [['maintenance', 'Maintenance', Wrench], ['admin', 'Admin', Users]]]
const ABOUT = {
  business: 'Used on invoices, contracts and emails.',
  social: 'Shown at the bottom of your emails and on your website.',
  templates: 'What you reuse, by kind.',
  payments: 'How clients pay you.',
}
// Addresses from before, used by links in the app and by bookmarks.
const OLD = { watermarks: 'logos', payment: 'payments' }

// Every kind stays loaded, so its tab can say how many there are.
const KINDS = [
  ['emails', 'Emails', ['gallery-email', 'review', 'shot-list', 'invoice-email', 'reminder']],
  ['questionnaires', 'Questionnaires', ['questionnaire']], ['contracts', 'Contracts', ['contract']],
  ['galleries', 'Galleries', ['gallery']], ['invoices', 'Invoices', ['invoice']],
]

function Templates({ parts, onSaveState }) {
  const [params, setParams] = useSearchParams()
  const [counts, setCounts] = useState({})
  const onCount = useCallback((kind, n) => setCounts(c => (c[kind] === n ? c : { ...c, [kind]: n })), [])
  const context = useMemo(() => ({ onCount }), [onCount])
  const open = KINDS.some(k => k[0] === params.get('kind')) ? params.get('kind') : 'emails'
  const total = list => (list.every(k => counts[k] !== undefined) ? ` ${list.reduce((n, k) => n + counts[k], 0)}` : '')
  const { Emails, Reviews, ShotLists, InvoiceEmails, Questionnaires, Contracts, Galleries, Invoices } = parts
  const body = {
    emails: <><Emails onSaveState={onSaveState} /><Reviews onSaveState={onSaveState} /><ShotLists onSaveState={onSaveState} /><InvoiceEmails kind="invoice" onSaveState={onSaveState} /><InvoiceEmails kind="reminder" onSaveState={onSaveState} /></>,
    questionnaires: <Questionnaires onSaveState={onSaveState} />, contracts: <Contracts onSaveState={onSaveState} />,
    galleries: <Galleries onSaveState={onSaveState} />, invoices: <Invoices onSaveState={onSaveState} />,
  }
  return (
    <NewAccount.Provider value={context}>
      <UnderlineTabs label="Kinds of templates" active={open} onChange={kind => setParams({ tab: 'templates', kind }, { replace: true })} tabs={KINDS.map(([id, label, list]) => ({ id, label: label + total(list) }))} />
      {KINDS.map(([id]) => <div key={id} hidden={id !== open}><div className="space-y-4">{body[id]}</div></div>)}
    </NewAccount.Provider>
  )
}

const EMPTY = {}

export default function AccountPage({ user, isAdmin, onSaveState, parts }) {
  const wide = useMediaQuery('(min-width: 1024px)')
  const [params, setParams] = useSearchParams()
  const menu = isAdmin ? [...MENU, ADMIN] : MENU
  const pages = menu.flatMap(m => m[1])
  const asked = OLD[params.get('tab')] || params.get('tab')
  const page = pages.find(p => p[0] === asked)?.[0] || (wide ? 'profile' : null)
  const title = pages.find(p => p[0] === page)?.[1]
  const open = id => setParams(id ? { tab: id } : {})
  const { Person, Social, Payments, Catalog, Tags, Website, Logos, Maintenance, Admin } = parts
  const common = { user, onSaveState }
  const body = {
    profile: () => <Person part="profile" {...common} />, business: () => <Person part="business" {...common} />, signin: () => <Person part="signin" {...common} />, storage: () => <Person part="storage" {...common} />,
    logos: () => <Logos {...common} />, notifications: () => <NotificationsTable {...common} />,
    social: () => <Social {...common} />, website: () => <Website {...common} />, templates: () => <Templates parts={parts} onSaveState={onSaveState} />,
    payments: () => <Payments {...common} />, catalog: () => <Catalog {...common} />, tags: () => <Tags {...common} />,
    maintenance: () => <Maintenance {...common} />, admin: () => <Admin />,
  }[page]

  const links = (items, arrow) => items.map(([id, label, Icon]) => (
    <button key={id} type="button" onClick={() => open(id)} aria-current={id === page ? 'page' : undefined} className="fv-account-link" data-testid={`account-${id}`}>
      <Icon size={arrow ? 19 : 17} className="shrink-0" style={arrow ? { color: 'var(--text-secondary)' } : undefined} /><span className="flex-1 min-w-0 truncate">{label}</span>{arrow && <ChevronRight size={17} style={{ color: 'var(--text-muted)' }} />}
    </button>
  ))
  const group = { margin: 0, color: 'var(--text-secondary)', fontSize: 13, fontWeight: 500 }

  // The watermark editor has its own way back.
  const content = page && (
    <div className="min-w-0 space-y-4" data-testid={`account-page-${page}`}>
      {(wide || !params.get('wm')) && <div>
        <div className="flex items-center gap-1">
          {!wide && <button type="button" onClick={() => open(null)} aria-label="Back to Account" className="w-11 h-11 -ml-3 flex items-center justify-center shrink-0" style={{ background: 'none', border: 'none', color: 'var(--text)', cursor: 'pointer' }}><ChevronLeft size={22} /></button>}
          <h2 className="text-lg font-semibold" style={{ margin: 0, color: 'var(--text)' }}>{title}</h2>
        </div>
        {ABOUT[page] && <p className="text-sm" style={{ margin: '2px 0 0', color: 'var(--text-secondary)' }}>{ABOUT[page]}</p>}
      </div>}
      {body()}
    </div>
  )
  return (
    <NewAccount.Provider value={EMPTY}>
      <div className="fv-account" data-testid="account-new">
        {(wide || !page) && <h1 className="text-xl font-semibold" style={{ margin: '0 0 20px', color: 'var(--text)' }}>Account</h1>}
        {wide ? (
          <div className="fv-account-body">
            <nav aria-label="Account" className="space-y-5 sticky top-0">
              {menu.map(([name, items]) => <div key={name}><p className="px-3 pb-1.5" style={group}>{name}</p>{links(items)}</div>)}
            </nav>
            {content}
          </div>
        ) : content || (
          <nav aria-label="Account" className="space-y-5" data-testid="account-menu">
            {menu.map(([name, items]) => <div key={name}><p className="pb-2" style={{ ...group, fontSize: 14 }}>{name}</p><div className="fv-account-list">{links(items, true)}</div></div>)}
          </nav>
        )}
      </div>
    </NewAccount.Provider>
  )
}
