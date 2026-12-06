import { LIVE_CALL_PROVIDERS, liveCallBlocker } from './realtime-contract.ts'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract.ts'

const KEY = 'mexerica.voice.engine'

type Store = Pick<Storage, 'getItem' | 'setItem'>

const local = (): Store | undefined =>
  typeof localStorage === 'undefined' ? undefined : localStorage

/** The provider picked as the engine in Settings > Voice, saved per account on this computer. */
export function savedVoiceEngine(userId: string, storage = local()): VoiceProvider | null {
  const saved = userId ? storage?.getItem(`${KEY}.${userId}`) : null

  return saved === 'openai' || saved === 'google' || saved === 'xai' ? saved : null
}

export function saveVoiceEngine(userId: string, engine: VoiceProvider, storage = local()) {
  if (userId) storage?.setItem(`${KEY}.${userId}`, engine)
}

/**
 * The engine shown: the one picked while the server still takes its key, else the live-call
 * provider in use, else the first with a working key, else the first offered.
 */
export function shownVoiceEngine(
  offered: VoiceProvider[],
  saved: VoiceProvider | null,
  keys: VoiceKey[] | undefined,
  calling?: VoiceProvider,
): VoiceProvider | undefined {
  if (saved && offered.includes(saved)) return saved
  if (calling && offered.includes(calling)) return calling

  return (
    offered.find((provider) =>
      keys?.some((key) => key.provider === provider && key.status === 'ok'),
    ) ?? offered[0]
  )
}

export type LiveVoiceState = 'ready' | 'off' | 'keys-unread' | 'engine' | 'key'

/**
 * Live voice as the chat's call button sees it: the server's offer first, then the saved keys
 * (never read as "no key" while unread). Any working live provider makes it ready, as the button
 * calls it; without one, the engine says what is missing: a live engine, or its key.
 */
export function liveVoiceState(
  voice: VoiceCapabilities | null | undefined,
  keys: VoiceKey[] | undefined,
  engine: VoiceProvider | undefined,
): LiveVoiceState {
  const blocked = liveCallBlocker(voice, keys)

  if (blocked === null || blocked === 'off' || blocked === 'keys-unread') return blocked ?? 'ready'
  if (!engine || !LIVE_CALL_PROVIDERS.includes(engine) || !voice?.relay?.providers.includes(engine))
    return 'engine'

  return 'key'
}
