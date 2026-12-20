import { BROWSER_TAB_MUTED_PREF } from '../../../shared/mexerica/browser-audio.ts'

type BrowserAudio = {
  audible: boolean
  muted: boolean
  userOverride: boolean
  agentToken?: string
}

export type SavedBrowserAudio = { bot?: true; muted?: boolean }

const defaultAudio: BrowserAudio = { audible: false, muted: false, userOverride: false }
const audio = new Map<string, BrowserAudio>()
const subscribers = new Map<string, Set<() => void>>()
const preferenceListeners = new Set<(tabId: string) => void>()
const views = new Map<string, () => void>()

export function getBrowserAudio(tabId: string): BrowserAudio {
  return audio.get(tabId) ?? defaultAudio
}

export function subscribeBrowserAudio(tabId: string, listener: () => void): () => void {
  const listeners = subscribers.get(tabId) ?? new Set()

  listeners.add(listener)
  subscribers.set(tabId, listeners)

  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) subscribers.delete(tabId)
  }
}

function write(tabId: string, state: BrowserAudio): void {
  if (state.agentToken || state.userOverride || state.audible) audio.set(tabId, state)
  else audio.delete(tabId)
  for (const listener of subscribers.get(tabId) ?? []) listener()
}

export function subscribeBrowserAudioPreferences(listener: (tabId: string) => void): () => void {
  preferenceListeners.add(listener)

  return () => preferenceListeners.delete(listener)
}

export function saveBrowserAudio(tabId: string): SavedBrowserAudio | undefined {
  const { agentToken, userOverride, muted } = getBrowserAudio(tabId)

  if (!agentToken && !userOverride) return undefined

  return { bot: agentToken ? true : undefined, muted: userOverride ? muted : undefined }
}

export function restoreBrowserAudio(tabId: string, saved: unknown): void {
  if (!saved || typeof saved !== 'object') return
  const bot = 'bot' in saved && saved.bot === true
  const muted = 'muted' in saved && typeof saved.muted === 'boolean' ? saved.muted : undefined

  if (bot || muted !== undefined)
    write(tabId, {
      audible: false,
      muted: muted ?? bot,
      userOverride: muted !== undefined,
      agentToken: bot ? tabId : undefined,
    })
}

export function markBrowserAudioAgent(tabId: string, agentToken: string): void {
  const current = getBrowserAudio(tabId)

  write(tabId, { ...current, agentToken, muted: !current.userOverride || current.muted })
  for (const listener of preferenceListeners) listener(tabId)
}

export function toggleBrowserAudio(tabId: string): void {
  const current = getBrowserAudio(tabId)

  write(tabId, { ...current, muted: !current.muted, userOverride: true })
  views.get(tabId)?.()
  for (const listener of preferenceListeners) listener(tabId)
}

export function clearBrowserAudio(tabId: string): void {
  views.delete(tabId)
  if (!audio.delete(tabId)) return
  for (const listener of subscribers.get(tabId) ?? []) listener()
}

export function browserAudioPreferences(tabId: string, base: string): string {
  const state = getBrowserAudio(tabId)
  const token =
    state.agentToken && !base.includes(',mexericaAgentTab=')
      ? `,mexericaAgentTab=${state.agentToken}`
      : ''
  const value = state.muted ? 'yes' : 'no'
  const muted = state.userOverride ? `,${BROWSER_TAB_MUTED_PREF}=${value}` : ''

  return `${base}${token}${muted}`
}

type AudioWebview = {
  setAudioMuted(muted: boolean): void
  isCurrentlyAudible(): boolean
  addEventListener(type: string, listener: () => void): unknown
  removeEventListener(type: string, listener: () => void): unknown
}

export function bindBrowserAudio(
  tabId: string,
  view: AudioWebview,
  {
    applyToPopups,
    observeAudible,
  }: {
    applyToPopups?: (muted: boolean) => void
    observeAudible?: (update: (audible: boolean) => void) => (() => void) | undefined
  } = {},
): () => void {
  let ready = false
  const updateAudible = (audible: boolean) => {
    if (views.get(tabId) !== apply) return
    const current = getBrowserAudio(tabId)

    if (current.audible !== audible) write(tabId, { ...current, audible })
  }
  const sample = () => {
    if (ready) updateAudible(view.isCurrentlyAudible())
  }
  const apply = () => {
    if (!ready || views.get(tabId) !== apply) return
    const state = getBrowserAudio(tabId)

    view.setAudioMuted(state.muted)
    if (state.agentToken) applyToPopups?.(state.muted)
    sample()
  }
  const onReady = () => {
    ready = true
    apply()
  }
  const onGone = () => {
    ready = false
    updateAudible(false)
  }

  views.set(tabId, apply)
  const disconnectAudible = observeAudible?.(updateAudible)

  view.addEventListener('dom-ready', onReady)
  view.addEventListener('render-process-gone', onGone)
  if (!disconnectAudible) {
    view.addEventListener('media-started-playing', sample)
    view.addEventListener('media-paused', sample)
  }

  return () => {
    onGone()
    if (views.get(tabId) === apply) views.delete(tabId)
    disconnectAudible?.()
    view.removeEventListener('dom-ready', onReady)
    view.removeEventListener('render-process-gone', onGone)
    view.removeEventListener('media-started-playing', sample)
    view.removeEventListener('media-paused', sample)
  }
}
