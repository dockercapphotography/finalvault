import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ChevronDown, Copy, Pencil, Redo2, Trash2, Undo2, X } from 'lucide-react'
import Button from '../ui/Button.jsx'
import Modal from '../ui/Modal.jsx'
import PortalMenu from '../ui/PortalMenu.jsx'
import RenameModal from '../ui/RenameModal.jsx'
import { IconButton } from './controls.jsx'
import { useMediaQuery } from '../../hooks/useMediaQuery.js'
import { BOTTOM_INSET } from '../../utils/bottomInset.js'

// What is around every Tools editor: the header (name, menu, save state, undo,
// redo), keyboard undo, messages, and the questions before leaving, deleting,
// or when the project was changed somewhere else.
//
//   editor  a ProjectEditor
//   what    'collage' or 'ad'; also the start of the test ids
//   title   shown next to the back arrow
//   list    { path, name }: the page with the saved ones
//   store   its projectStore
//   empty   nothing in it yet, so no Duplicate
//   actions buttons at the right of the header

// Shown when the saved project is no longer the one this page opened.
function ConflictModal({ editor, what, list, onReload }) {
  const navigate = useNavigate()
  const [state, setState] = useState('') // '' | 'busy' | 'failed'
  const deleted = editor.conflict === 'deleted'
  async function copy() {
    setState('busy')
    try {
      navigate(`${list.path}/${await editor.saveCopy()}`, { replace: true })
    } catch {
      setState('failed')
    }
  }
  return (
    <Modal title={deleted ? `This ${what} was deleted` : `This ${what} was changed somewhere else`} size="sm" closable={false} onClose={() => {}}>
      <p className="text-sm" style={{ margin: '0 0 16px', color: 'var(--text-secondary)' }}>
        {deleted ? `It was deleted in another tab or on another device. You can keep what you have here as a new ${what}.`
          : 'A newer version was saved in another tab or on another device. Your last changes here are not saved yet.'}
      </p>
      {state === 'failed' && <p role="alert" className="text-sm" style={{ margin: '0 0 16px', color: 'var(--danger)' }}>That didn&rsquo;t work. Check your connection and try again.</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" disabled={state === 'busy'} onClick={deleted ? () => navigate(list.path) : onReload}>{deleted ? list.name : 'Open newer version'}</Button>
        <Button disabled={state === 'busy'} onClick={copy}>{state === 'busy' ? 'Saving…' : 'Keep mine as a copy'}</Button>
      </div>
    </Modal>
  )
}

function Message({ editor, what, phone }) {
  const m = editor.message
  if (!m) return null
  // At the bottom of the settings, the one place where it covers neither the
  // picture nor the strip under it.
  return (
    <div role="status" data-testid={`${what}-message`} className="absolute z-20 flex items-center gap-3 rounded-xl text-sm shadow-lg"
      style={{
        bottom: `calc(12px + ${BOTTOM_INSET})`, right: 12, padding: '4px 4px 4px 14px',
        ...(phone ? { left: 12 } : { width: 296 }),
        background: m.bad ? '#92400e' : 'var(--fill-pop, #111827)', color: '#fff',
      }}>
      <span className="flex-1 min-w-0" style={{ padding: '6px 0' }}>{m.text}</span>
      {m.undo && <button type="button" onClick={m.undo} className="font-semibold underline shrink-0" style={{ background: 'none', border: 'none', padding: '8px 4px', color: 'inherit' }}>Undo</button>}
      <button type="button" aria-label="Close message" onClick={() => editor.hush()} className="flex items-center justify-center shrink-0" style={{ width: 32, height: 32, padding: 0, background: 'none', border: 'none', color: 'inherit', opacity: 0.8 }}><X size={15} /></button>
    </div>
  )
}

export default function EditorFrame({ editor, what, title, list, store, empty, actions, onReload, onDropFiles, children }) {
  const navigate = useNavigate()
  const phone = useMediaQuery('(max-width: 767px)')
  const [renaming, setRenaming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const drop = useRef(onDropFiles)
  useEffect(() => { drop.current = onDropFiles })

  useEffect(() => {
    function onKey(e) {
      if (!(e.metaKey || e.ctrlKey) || /^(text|number|textarea)$/.test(e.target.type)) return
      const k = e.key.toLowerCase()
      if (k !== 'z' && k !== 'y') return
      e.preventDefault()
      if (k === 'y' || e.shiftKey) editor.redo()
      else editor.undo()
    }
    const onPaste = e => { if (e.clipboardData.files.length) drop.current(e.clipboardData.files, true) }
    const onHide = () => { if (document.hidden) editor.flush() }
    const onUnload = e => { if (editor.busy) e.preventDefault() }
    window.addEventListener('beforeunload', onUnload)
    document.addEventListener('keydown', onKey)
    document.addEventListener('paste', onPaste)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('paste', onPaste)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [editor])

  if (editor.status === 'loading') {
    return <div className="flex-1 flex items-center justify-center"><div className="w-6 h-6 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} /></div>
  }
  if (editor.status === 'notfound' || editor.status === 'failed') {
    const failed = editor.status === 'failed'
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-6">
        <h1 className="text-lg font-semibold" style={{ margin: 0, color: 'var(--text)' }}>{failed ? `This ${what} couldn’t be loaded` : `This ${what} can’t be found`}</h1>
        <p className="text-sm" style={{ margin: 0, maxWidth: 420, color: 'var(--text-secondary)' }}>{failed ? 'Check your connection and try again.' : 'It may have been deleted.'}</p>
        <Button onClick={failed ? onReload : () => navigate(list.path)}>{failed ? 'Try again' : list.name}</Button>
      </div>
    )
  }

  const saveText = editor.saveState === 'saved' && editor.uploading ? 'Saving…' : { saving: 'Saving…', saved: 'Saved', error: 'Not saved' }[editor.saveState]

  async function leave() {
    await editor.flush()
    if (editor.conflict) return
    if (editor.saveState === 'error') setLeaving(true)
    else navigate(list.path)
  }
  async function duplicate() {
    await editor.write()
    if (editor.saveState === 'error') return
    try {
      navigate(`${list.path}/${await store.duplicateProject(editor.id)}`)
    } catch {
      editor.say("The copy couldn't be made. Check your connection and try again.", { bad: true })
    }
  }
  async function remove() {
    try {
      await editor.remove()
      navigate(list.path, { replace: true })
    } catch {
      setDeleting(false)
      editor.say(`The ${what} couldn't be deleted. Check your connection and try again.`, { bad: true })
    }
  }

  return (
    <>
      <header className="flex items-center gap-1 shrink-0" style={{ height: phone ? 56 : 64, padding: phone ? '0 12px 0 4px' : '0 24px 0 12px', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
        <IconButton icon={ArrowLeft} iconSize={18} size={phone ? 44 : 36} label={`Back to ${list.name.toLowerCase()}`} onClick={leave} />
        {!phone && <h1 className="text-base font-semibold ml-1 shrink-0" style={{ margin: 0, color: 'var(--text)' }}>{title}</h1>}
        <div className="min-w-0 flex-1 flex">
          <PortalMenu mobileList triggerLabel={`${title} options`} triggerTestId={`${what}-menu`}
            triggerClassName="flex items-center gap-1.5 text-sm min-w-0 px-2 py-1.5 rounded-lg"
            triggerStyle={{ background: 'none', color: phone ? 'var(--text)' : 'var(--text-secondary)', fontWeight: phone ? 600 : 400, maxWidth: '100%', cursor: 'pointer' }}
            trigger={<><span className="truncate" style={{ maxWidth: phone ? 130 : 320 }}>{editor.name}</span><ChevronDown size={14} className="shrink-0" /></>}
            items={[
              { label: 'Rename', icon: <Pencil size={13} />, onClick: () => setRenaming(true) },
              ...(empty ? [] : [{ label: 'Duplicate', icon: <Copy size={13} />, onClick: duplicate }]),
              { label: 'Delete', icon: <Trash2 size={13} />, danger: true, onClick: () => setDeleting(true) },
            ]} />
        </div>
        {!phone && <span className="text-xs mr-2" style={{ color: editor.saveState === 'error' ? 'var(--danger)' : 'var(--text-secondary)' }} data-testid={`${what}-save-state`}>{saveText}</span>}
        <IconButton icon={Undo2} size={phone ? 44 : 36} label="Undo" disabled={!editor.past.length} onClick={() => editor.undo()} />
        <IconButton icon={Redo2} size={phone ? 44 : 36} label="Redo" disabled={!editor.future.length} onClick={() => editor.redo()} />
        {actions}
      </header>

      <div className="relative flex-1 min-h-0 flex flex-col md:flex-row" onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); if (e.dataTransfer.files.length) onDropFiles(e.dataTransfer.files) }}>
        {children}
        <Message editor={editor} what={what} phone={phone} />
      </div>

      <RenameModal open={renaming} value={editor.name} title={`Rename ${what}`} onSave={async n => editor.rename(n)} onClose={() => setRenaming(false)} />
      {editor.conflict && <ConflictModal editor={editor} what={what} list={list} onReload={onReload} />}
      {leaving && !editor.conflict && (
        <Modal title="Leave without saving?" size="sm" onClose={() => setLeaving(false)}>
          <p className="text-sm" style={{ margin: '0 0 16px', color: 'var(--text-secondary)' }}>Your last changes couldn&rsquo;t be saved. Check your connection. They are lost if you leave now.</p>
          <div className="flex justify-end gap-2"><Button variant="danger" onClick={() => navigate(list.path)}>Leave</Button><Button onClick={() => setLeaving(false)}>Stay here</Button></div>
        </Modal>
      )}
      {deleting && (
        <Modal title={`Delete this ${what}?`} size="sm" onClose={() => setDeleting(false)}>
          <p className="text-sm" style={{ margin: '0 0 16px', color: 'var(--text-secondary)' }}>It can&rsquo;t be brought back. Your gallery photos are not affected.</p>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setDeleting(false)}>Cancel</Button><Button variant="danger" onClick={remove}>Delete</Button></div>
        </Modal>
      )}
    </>
  )
}
