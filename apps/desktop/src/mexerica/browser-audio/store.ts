import { BROWSER_TAB_MUTED_PREF } from '../../../shared/mexerica/browser-audio.ts'

type BrowserAudio = {
  audible: boolean
  muted: boolean
  userOverride: boolean
  agentToken?: string
}

const defaultAudio: BrowserAudio = { audible: false, muted: false, userOverride: false }
const audio = new Map<string, BrowserAudio>()
const subscribers = new Map<string, Set<() => void>>()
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

export function markBrowserAudioAgent(tabId: string, agentToken: string): void {
  const current = getBrowserAudio(tabId)

  write(tabId, { ...current, agentToken, muted: current.userOverride ? current.muted : true })
}

export function toggleBrowserAudio(tabId: string): void {
  const current = getBrowserAudio(tabId)

  write(tabId, { ...current, muted: !current.muted, userOverride: true })
  views.get(tabId)?.()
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
  const muted = state.userOverride ? `,${BROWSER_TAB_MUTED_PREF}=${state.muted ? 'yes' : 'no'}` : ''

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
