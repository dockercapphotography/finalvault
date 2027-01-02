import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { supabase } from '../../supabaseClient.js'

// Make, change and delete email templates, from any place that sends a gallery
// email (Share by Email, Send to people).
export default function TemplateManager({ templates: initial, onClose }) {
  const [templates, setTemplates] = useState(initial)
  const [editing, setEditing] = useState(null)
  const [name, setName] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)

  function startNew() { setEditing({}); setName(''); setSubject(''); setBody('') }
  function startEdit(t) { setEditing(t); setName(t.name); setSubject(t.subject); setBody(t.body) }

  async function handleSave() {
    if (!name.trim() || !subject.trim()) return
    setSaving(true)
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (editing?.id) {
        const { data } = await supabase.from('email_templates')
          .update({ name: name.trim(), subject: subject.trim(), body: body.trim() })
          .eq('id', editing.id).select().single()
        setTemplates(prev => prev.map(t => t.id === editing.id ? data : t))
      } else {
        const { data } = await supabase.from('email_templates')
          .insert({ photographer_id: user.id, name: name.trim(), subject: subject.trim(), body: body.trim() })
          .select().single()
        setTemplates(prev => [...prev, data])
      }
      setEditing(null)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id) {
    await supabase.from('email_templates').delete().eq('id', id)
    setTemplates(prev => prev.filter(t => t.id !== id))
  }

  if (editing !== null) {
    return (
      <div className="p-6 space-y-4">
        <div className="flex items-center gap-2">
          <button onClick={() => setEditing(null)} className="text-sm" style={{ color: 'var(--ink-accent, #6366f1)', cursor: 'pointer' }}>← Back</button>
          <h4 className="font-medium text-sm" style={{ color: 'var(--text)' }}>{editing?.id ? 'Edit Template' : 'New Template'}</h4>
        </div>
        {[
          { label: 'Template Name', value: name, onChange: setName, placeholder: 'e.g. Wedding Delivery' },
          { label: 'Subject', value: subject, onChange: setSubject, placeholder: 'Your photos are ready!' },
        ].map(f => (
          <div key={f.label}>
            <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>{f.label}</label>
            <input type="text" value={f.value} onChange={e => f.onChange(e.target.value)} placeholder={f.placeholder}
              className="w-full text-sm rounded-xl px-3 py-2.5"
              style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }} />
          </div>
        ))}
        <div>
          <label className="text-xs font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>Message Body</label>
          <textarea value={body} onChange={e => setBody(e.target.value)} rows={6}
            placeholder="Your gallery message..."
            className="w-full text-sm rounded-xl px-3 py-2.5 resize-none"
            style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)', color: 'var(--text)', outline: 'none' }} />
        </div>
        <button onClick={handleSave} disabled={!name.trim() || !subject.trim() || saving}
          className="w-full py-2.5 rounded-xl text-sm font-medium"
          style={{ background: '#6366f1', color: '#fff', opacity: !name.trim() || saving ? 0.5 : 1, cursor: !name.trim() || saving ? 'not-allowed' : 'pointer' }}>
          {saving ? 'Saving…' : 'Save Template'}
        </button>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <button onClick={onClose} className="text-sm" style={{ color: 'var(--ink-accent, #6366f1)', cursor: 'pointer' }}>← Back to email</button>
        <button onClick={startNew}
          className="flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg"
          style={{ background: '#6366f1', color: '#fff', cursor: 'pointer' }}>
          <Plus size={14} />New Template
        </button>
      </div>
      {templates.length === 0 ? (
        <p className="text-sm text-center py-8" style={{ color: 'var(--text-muted)' }}>No templates yet. Create one to save time.</p>
      ) : (
        <div className="space-y-2">
          {templates.map(t => (
            <div key={t.id} className="flex items-center justify-between p-3 rounded-xl"
              style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border)' }}>
              <div>
                <p className="text-sm font-medium" style={{ color: 'var(--text)' }}>{t.name}</p>
                <p className="text-xs mt-0.5 truncate max-w-xs" style={{ color: 'var(--text-muted)' }}>{t.subject}</p>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => startEdit(t)} className="text-xs px-2.5 py-1.5 rounded-lg"
                  style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', cursor: 'pointer' }}>
                  Edit
                </button>
                <button onClick={() => handleDelete(t.id)}
                  style={{ color: 'var(--text-muted)', cursor: 'pointer' }}
                  onMouseEnter={e => e.currentTarget.style.color = 'var(--danger)'}
                  onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}>
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
