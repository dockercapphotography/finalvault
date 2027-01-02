import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabaseClient.js'

// The photographer's gallery email templates, and a way to load them again.
// The first time ever, the server adds the standard ones.
export function useEmailTemplates() {
  const [templates, setTemplates] = useState([])
  const load = useCallback(async () => {
    const { data } = await supabase.from('email_templates').select('*').order('name')
    setTemplates(data || [])
  }, [])
  useEffect(() => {
    const seed = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession()
        await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-gallery-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify({ seedTemplates: true }),
        })
        load()
      } catch (err) {
        console.warn('Template seed failed silently:', err)
      }
    }
    load()
    seed()
  }, [load])
  return [templates, load]
}
