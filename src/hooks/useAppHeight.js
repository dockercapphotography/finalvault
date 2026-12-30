import { useEffect } from 'react'

// Full-height pages (Messages and the other "fill" pages) are sized from the
// window's real height instead of 100dvh. In an installed Android app 100dvh
// can come out taller than what is on screen (the system bars are counted),
// which pushed the bottom of the page, and the reply box, under the bottom
// menu. window.innerHeight is what the user can actually see. The CSS
// variable --app-h holds it; 100dvh stays as the fallback for the first paint.
export function useAppHeight() {
  useEffect(() => {
    const set = () => document.documentElement.style.setProperty('--app-h', window.innerHeight + 'px')
    set()
    window.addEventListener('resize', set)
    window.addEventListener('orientationchange', set)
    return () => {
      window.removeEventListener('resize', set)
      window.removeEventListener('orientationchange', set)
    }
  }, [])
}

export const APP_HEIGHT = 'var(--app-h, 100dvh)'
