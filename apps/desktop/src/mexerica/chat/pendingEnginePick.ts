// A model and effort picked on another engine wait here while the chat moves to it, then are set
// on the chat once it runs there (the move itself carries no model).
import { useEffect } from 'react'

import type { SessionConfigPick, SessionConfigState } from '../../api/session-config-types'
import type { ModelControl } from '../../components/agent/panel/ModelSelector'

/** A move that is refused or never confirmed leaves its pick behind; it is dropped after this. */
export const ENGINE_PICK_TTL_MS = 120_000

type Held = { runtimeId: string; picks: SessionConfigPick; at: number }

const held = new Map<string, Held>()

const scope = (sessionId: string | undefined) => sessionId ?? 'new'

export function holdEnginePick(
  sessionId: string | undefined,
  runtimeId: string,
  picks: SessionConfigPick,
  now = Date.now(),
) {
  held.set(scope(sessionId), { runtimeId, picks: { ...picks }, at: now })
}

export function heldEnginePick(sessionId: string | undefined): Held | undefined {
  return held.get(scope(sessionId))
}

export function resetEnginePicksForTest() {
  held.clear()
}

/**
 * The next setting to apply now that the chat runs on the held runtime, or none. One at a time:
 * the model first, as its effort levels depend on it. Until the chat's settings list the picked
 * value (right after the move they may still be the old engine's), it waits.
 */
export function nextEnginePick(
  sessionId: string | undefined,
  runtimeId: string | undefined,
  data: SessionConfigState | undefined,
  now = Date.now(),
): { configId: string; value: string } | undefined {
  const key = scope(sessionId)
  const entry = held.get(key)

  if (!entry) return
  if (now - entry.at > ENGINE_PICK_TTL_MS) {
    held.delete(key)

    return
  }
  if (!runtimeId || entry.runtimeId !== runtimeId || !data?.options.length) return
  if (data.status !== 'ready' && data.status !== 'dormant' && data.status !== 'busy') return
  for (const kind of ['model', 'effort', 'fast'] as const) {
    const value = entry.picks[kind]

    if (value === undefined) continue
    const option = data.options.find((item) => item.kind === kind)

    if (!option?.options.some((choice) => choice.value === value)) return
    delete entry.picks[kind]
    if (option.currentValue !== value) return { configId: option.id, value }
  }
  held.delete(key)
}

/** Sets the held model, then effort, on the chat once it runs on the engine they were picked on. */
export function useApplyEnginePick(control: ModelControl) {
  const sessionId = control.engine?.control.sessionId
  const runtimeId = control.runtimeId ?? control.engine?.control.value?.id
  const { data, saving, select } = control

  useEffect(() => {
    if (saving) return
    const next = nextEnginePick(sessionId, runtimeId, data)

    if (next) select(next)
  }, [sessionId, runtimeId, data, saving, select])
}
