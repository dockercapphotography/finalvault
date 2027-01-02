import { Aperture, Download, FolderOpen } from 'lucide-react'
import Button from '../ui/Button.jsx'
import { PLUGIN } from './lightroom.js'

// Before Lightroom is connected.

const note = { margin: 0, color: 'var(--text-secondary)' }
const Box = ({ title, children }) => (
  <div className="flex-1 min-h-0 overflow-y-auto flex p-4">
    <div className="m-auto w-full rounded-2xl p-6 md:p-9 flex flex-col gap-4" style={{ maxWidth: 600, background: 'var(--surface)', border: '1px solid var(--border)' }} data-testid="pick-setup">
      <Aperture size={32} strokeWidth={1.5} style={{ color: 'var(--accent-ink, var(--accent))' }} aria-hidden="true" />
      <h2 className="text-xl font-semibold" style={{ margin: 0, color: 'var(--text)' }}>{title}</h2>
      {children}
    </div>
  </div>
)
const Step = ({ n, title, children }) => (
  <li className="flex gap-3.5 text-sm" style={{ color: 'var(--text)' }}>
    <span className="flex items-center justify-center rounded-full shrink-0 font-semibold" style={{ width: 26, height: 26, background: 'var(--surface-raised)' }} aria-hidden="true">{n}</span>
    <div className="flex flex-col items-start gap-2 pt-0.5"><b className="font-semibold">{title}</b>{children}</div>
  </li>
)

export default function PickSetup({ pick }) {
  const { link, error } = pick
  const bad = error && <p role="alert" className="text-sm" style={{ margin: 0, color: 'var(--danger)' }}>{error}</p>
  if (link === 'loading') return <div className="flex-1 flex items-center justify-center"><div className="w-6 h-6 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} /></div>
  if (link === 'unsupported') return <Box title="Open this in Chrome on your computer"><p className="text-sm" style={note}>Picking photos reads them from Lightroom Classic on the same computer. Of the usual browsers, only Chrome and Edge can do that.</p></Box>
  if (link === 'other') return <Box title="Already open in another tab"><p className="text-sm" style={note}>Use that one, or close it. This tab then takes over by itself.</p></Box>
  if (link === 'ask') {
    return (
      <Box title="Connect Lightroom again">
        <p className="text-sm" style={note}>Your browser asks again before this page may read the photo folder. Choose Allow on every visit, if it offers that.</p>
        <div className="flex flex-wrap gap-2.5"><Button size="lg" onClick={pick.resume}><span data-testid="pick-resume">Connect</span></Button><Button size="lg" variant="secondary" onClick={pick.choose}>Choose another folder</Button></div>
        {bad}
      </Box>
    )
  }
  return (
    <Box title="Pick photos with your customer">
      <p className="text-sm" style={note}>New photos come in from Lightroom Classic while you shoot, with your corrections. Nothing is uploaded.</p>
      <ol className="flex flex-col gap-5" style={{ margin: '4px 0 0', padding: 0, listStyle: 'none' }}>
        <Step n={1} title="Add the plug-in, once">
          <p style={note}>Unzip it and keep it in a place where it can stay, such as Documents. In Lightroom, choose File, Plug-in Manager, Add.</p>
          <a href={PLUGIN} download className="inline-flex items-center gap-2 font-medium rounded-lg text-sm px-4 py-2" style={{ border: '1px solid var(--border-strong)', color: 'var(--text)', textDecoration: 'none' }} data-testid="pick-plugin"><Download size={15} />Download the plug-in</a>
        </Step>
        <Step n={2} title="Start it in Lightroom"><p style={note}>Choose File, Plug-in Extras, Start sending new photos. The first time, this makes a folder called <b className="font-semibold" style={{ color: 'var(--text)' }}>FinalVault Booth</b> in your Pictures folder. It isn&rsquo;t there before that.</p></Step>
        <Step n={3} title="Choose the photo folder">
          <p style={note}>Choose FinalVault Booth in your Pictures folder. Your browser then asks if this site may edit files there. Choose <b className="font-semibold" style={{ color: 'var(--text)' }}>Allow</b>, so your picks can be flagged in Lightroom. This page uses that folder only.</p>
          <Button onClick={pick.choose}><FolderOpen size={15} /><span data-testid="pick-folder">Choose the folder</span></Button>
          {bad}
        </Step>
      </ol>
    </Box>
  )
}
