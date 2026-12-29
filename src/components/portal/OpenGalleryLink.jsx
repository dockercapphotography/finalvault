import { openPortalGallery } from '../../utils/portalGalleryAccess.js'

// A link to a gallery that opens it already unlocked (see portalGalleryAccess).
// It is a real link, so copying the address or a middle click still work; a
// plain tap goes through the portal's unlock first.
export default function OpenGalleryLink({ gallery, client, children, ...rest }) {
  function onClick(e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    openPortalGallery(gallery, client)
  }
  return (
    <a href={`/g/${gallery.share_token}`} target="_blank" rel="noopener noreferrer" onClick={onClick} {...rest}>
      {children}
    </a>
  )
}
