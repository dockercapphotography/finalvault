// The client gallery's own theme, as the --bk-* variables the shared chat reads.
function hexRgb(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '')
  return m ? `${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}` : '99, 102, 241'
}

export function chatVars(theme) {
  return {
    '--bk-surface': theme.surface,
    '--bk-bg': theme.bg,
    '--bk-ink': theme.text,
    '--bk-muted': theme.muted,
    '--bk-border': theme.border,
    '--bk-bg-subtle': `color-mix(in srgb, ${theme.text} 8%, ${theme.bg})`,
    '--bk-accent': theme.accent,
    '--bk-accent-rgb': hexRgb(theme.accent),
    '--bk-accent-button-text': '#ffffff',
  }
}
