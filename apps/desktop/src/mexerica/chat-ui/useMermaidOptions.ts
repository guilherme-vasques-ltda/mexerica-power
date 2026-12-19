import { useMemo, useSyncExternalStore } from 'react'

import { STYLE_ATTRIBUTE } from '../theme/style'

import { MermaidErrorFallback } from './MermaidErrorFallback'
import { buildMermaidConfig, parseThemeKey, readDocumentThemeKey } from './mermaidTheme'
import { setDiagramLabel } from './mermaidTranslations'

import type { MermaidThemeKey } from './mermaidTheme'
import type { MermaidOptions } from 'streamdown'

if (typeof document !== 'undefined') setDiagramLabel(document.documentElement)

const themeListeners = new Set<() => void>()
let themeObserver: MutationObserver | null = null

function subscribeDocumentTheme(listener: () => void): () => void {
  themeListeners.add(listener)
  if (
    !themeObserver &&
    typeof document !== 'undefined' &&
    typeof MutationObserver !== 'undefined'
  ) {
    themeObserver = new MutationObserver(() => {
      for (const notify of themeListeners) notify()
    })
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', STYLE_ATTRIBUTE],
    })
  }

  return () => {
    themeListeners.delete(listener)
    if (themeListeners.size === 0 && themeObserver) {
      themeObserver.disconnect()
      themeObserver = null
    }
  }
}

function getDocumentThemeSnapshot(): MermaidThemeKey {
  return readDocumentThemeKey()
}

function getServerThemeSnapshot(): MermaidThemeKey {
  return 'mexerica:dark'
}

/** Reactive Streamdown `mermaid` options that update when the light/dark theme or style changes. */
export function useMermaidOptions(): MermaidOptions {
  const themeKey = useSyncExternalStore(
    subscribeDocumentTheme,
    getDocumentThemeSnapshot,
    getServerThemeSnapshot,
  )

  return useMemo(() => {
    const { style, mode } = parseThemeKey(themeKey)

    return {
      config: buildMermaidConfig(mode, style),
      errorComponent: MermaidErrorFallback,
    }
  }, [themeKey])
}
