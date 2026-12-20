import { useEffect, useState } from 'react'

/** `inherit` leaves the document alone, for a panel mounted where the app already sets it. */
export type HudTheme = 'system' | 'light' | 'dark' | 'inherit'

const LIGHT = '(prefers-color-scheme: light)'

/** The system's light/dark query, or null where there is none to ask (tests, old shells). */
function lightQuery(): MediaQueryList | null {
  return typeof window === 'undefined' || typeof window.matchMedia !== 'function'
    ? null
    : window.matchMedia(LIGHT)
}

function resolve(theme: HudTheme, systemLight: boolean): 'light' | 'dark' | null {
  if (theme === 'inherit') return null
  if (theme !== 'system') return theme

  return systemLight ? 'light' : 'dark'
}

/**
 * Keeps the panel's own document in the app's convention: dark by default, `html.light` for
 * light. With `system` it follows macOS as it changes. The panel is a window of its own, with no
 * theme provider above it; where there is one, pass `inherit`.
 */
export function useHudTheme(theme: HudTheme = 'system'): 'light' | 'dark' | null {
  const [light, setLight] = useState(() => lightQuery()?.matches ?? false)

  useEffect(() => {
    const query = theme === 'system' ? lightQuery() : null

    if (!query) return
    const onChange = () => setLight(query.matches)

    onChange()
    query.addEventListener('change', onChange)

    return () => query.removeEventListener('change', onChange)
  }, [theme])

  const resolved = resolve(theme, light)

  useEffect(() => {
    if (resolved === null) return
    const html = document.documentElement
    const before = html.classList.contains('light')

    html.classList.toggle('light', resolved === 'light')

    return () => {
      html.classList.toggle('light', before)
    }
  }, [resolved])

  return resolved
}
