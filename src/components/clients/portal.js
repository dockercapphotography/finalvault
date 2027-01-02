import { useEffect, useState } from 'react'
import { getOrCreatePortalToken, regeneratePortalToken } from '../../utils/crmApi.js'
import { getPublicBaseUrl } from '../../utils/publicBaseUrl.js'

export const copyText = text => navigator.clipboard.writeText(text).catch(() => { window.prompt('Copy this:', text) })

// { url, copy, renew }: url is null until the client has a portal link; copy
// makes one first if needed, and says so. onChange gets the changed fields.
export function usePortalUrl(client, onChange) {
  const [base, setBase] = useState(window.location.origin)
  useEffect(() => { getPublicBaseUrl().then(setBase, () => {}) }, [])
  const urlOf = token => `${base}/client/${token}`
  return {
    url: client.portal_token ? urlOf(client.portal_token) : null,
    async copy() {
      const had = client.portal_token, token = had || await getOrCreatePortalToken(client.id)
      if (!had) onChange({ portal_token: token })
      await copyText(urlOf(token))
      return !had
    },
    async renew() { onChange({ portal_token: await regeneratePortalToken(client.id) }) },
  }
}
