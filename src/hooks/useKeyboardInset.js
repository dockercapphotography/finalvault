import { useEffect, useState } from 'react'

// How much of the bottom of the window the on-screen keyboard covers, in
// pixels (0 on desktops and with no keyboard). iPhones keep fixed elements
// where they were when the keyboard opens, so a chat box pinned to the
// bottom ends up behind it; lifting the element by this much keeps the box
// above the keyboard. Uses window.visualViewport where the browser has it.
export function useKeyboardInset(enabled = true) {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    if (!enabled || !vv) return
    function update() {
      const covered = window.innerHeight - vv.height - vv.offsetTop
      setInset(covered > 40 ? Math.round(covered) : 0)
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [enabled])
  return inset
}
