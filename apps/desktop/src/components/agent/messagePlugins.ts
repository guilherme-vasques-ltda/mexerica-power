// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { cjk as cjkPlugin } from '@streamdown/cjk'
import { useEffect, useSyncExternalStore } from 'react'
import { defaultRemarkPlugins } from 'streamdown'

import { remarkCodexDirectives } from '../../lib/codexDirectives'
import { remarkCallouts } from '../../mexerica/chat-ui/remarkCallouts'
import { remarkSourceCitations } from '../../mexerica/chat-ui/remarkSourceCitations'

import { hasCodeFence, hasMathBlock, hasMermaidFence } from './messagePluginDetectors'
import { VisualizeBlock } from './visualize/VisualizeBlock'
import { VISUALIZE_LANGUAGES } from './visualize/visualizeSandbox'

import type { CodeHighlighterPlugin, DiagramPlugin, MathPlugin, PluginConfig } from 'streamdown'

export { hasCodeFence, hasMathBlock, hasMermaidFence } from './messagePluginDetectors'

// Streamdown's defaults (GFM), then Codex directives, which need GFM's nodes.
export const messageRemarkPlugins = [
  ...Object.values(defaultRemarkPlugins),
  remarkCodexDirectives,
  remarkCallouts,
  remarkSourceCitations,
]

// A ```nuphos-visualize fence runs its HTML in a sandboxed frame; elsewhere it stays code.
const visualizeRenderers = [{ language: VISUALIZE_LANGUAGES, component: VisualizeBlock }]

let codePlugin: CodeHighlighterPlugin | undefined
let mathPlugin: MathPlugin | undefined
let mermaidPlugin: DiagramPlugin | undefined

let codePromise: Promise<void> | null = null
let mathPromise: Promise<void> | null = null
let mermaidPromise: Promise<void> | null = null

const listeners = new Set<() => void>()
const snapshotCache = new Map<number, PluginConfig>()

function notify(): void {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

function noopSubscribe(): () => void {
  return () => {}
}

export function ensureCodePlugin(): void {
  if (codePlugin || codePromise) return
  codePromise = import('@streamdown/code')
    .then(({ createCodePlugin }) => {
      codePlugin = createCodePlugin({ themes: ['github-light', 'night-owl'] })
      notify()
    })
    .catch(() => {
      codePromise = null
    })
}

export function ensureMathPlugin(): void {
  if (mathPlugin || mathPromise) return
  mathPromise = Promise.all([import('@streamdown/math'), import('katex/dist/katex.min.css')])
    .then(([{ math }]) => {
      mathPlugin = math
      notify()
    })
    .catch(() => {
      mathPromise = null
    })
}

export function ensureMermaidPlugin(): void {
  if (mermaidPlugin || mermaidPromise) return
  mermaidPromise = import('@streamdown/mermaid')
    .then(({ mermaid }) => {
      mermaidPlugin = mermaid
      notify()
    })
    .catch(() => {
      mermaidPromise = null
    })
}

function getCachedPlugins(
  visualize: boolean,
  needsCode: boolean,
  needsMath: boolean,
  needsMermaid: boolean,
): PluginConfig {
  const useCode = needsCode && codePlugin !== undefined
  const useMath = needsMath && mathPlugin !== undefined
  const useMermaid = needsMermaid && mermaidPlugin !== undefined
  const key = (visualize ? 1 : 0) | (useCode ? 2 : 0) | (useMath ? 4 : 0) | (useMermaid ? 8 : 0)
  const cached = snapshotCache.get(key)

  if (cached) return cached
  const config: PluginConfig = {
    cjk: cjkPlugin,
    ...(useCode ? { code: codePlugin } : {}),
    ...(useMath ? { math: mathPlugin } : {}),
    ...(useMermaid ? { mermaid: mermaidPlugin } : {}),
    ...(visualize ? { renderers: visualizeRenderers } : {}),
  }

  snapshotCache.set(key, config)

  return config
}

export function useMessagePlugins(markdown: string, visualize: boolean): PluginConfig {
  const needsCode = hasCodeFence(markdown)
  const needsMath = hasMathBlock(markdown)
  const needsMermaid = needsCode && hasMermaidFence(markdown)
  const needsAny = needsCode || needsMath || needsMermaid

  useEffect(() => {
    if (needsCode) ensureCodePlugin()
    if (needsMath) ensureMathPlugin()
    if (needsMermaid) ensureMermaidPlugin()
  }, [needsCode, needsMath, needsMermaid])

  const getSnapshot = () => getCachedPlugins(visualize, needsCode, needsMath, needsMermaid)

  return useSyncExternalStore(needsAny ? subscribe : noopSubscribe, getSnapshot, getSnapshot)
}
