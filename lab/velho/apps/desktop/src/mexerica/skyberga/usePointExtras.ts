import { useCallback, useState } from 'react'

import { scopeOf } from './bridge.ts'

import type {
  PointPin,
  PointReply,
  PointReplyAction,
} from '../../../../../packages/skyberga/src/v1.3.ts'
import type { SessionMode, SessionSnapshot } from './bridge.ts'
import type { PinProblem, PointPinsProps } from './PointPins'
import type { PointReplyOutcome } from './PointReplyCard'
import type { SkybergaPreloadApi } from './preload-adapter.ts'

type PointBridge = NonNullable<SkybergaPreloadApi['point']>

const NO_PINS: readonly PointPin[] = []

export type PointExtras = {
  /** The pinned targets as `PointPins` draws them, inside the crop card or on their own. */
  pins: PointPinsProps
  reply: PointReply | null
  /** The session's mode: in Background, pasting an answer into the app is not offered. */
  mode: SessionMode
  /** Undefined when this window's preload has no 1.1: the answer is shown, with nothing to press. */
  act?: (action: PointReplyAction) => Promise<PointReplyOutcome>
}

type Change = { type: 'removePin'; pinId: string } | { type: 'clearPins' }

/** Removing a pin or clearing them all, and what main refused of it. */
function usePinChanges(point: PointBridge | undefined, snapshot: SessionSnapshot | null) {
  // What main refused, kept with the list it was about: a newer list starts with nothing said.
  const [refused, setRefused] = useState<{ about: unknown; problem: PinProblem } | null>(null)
  const change = useCallback(
    async (what: Change) => {
      if (!point || !snapshot) return
      const about = snapshot.pins

      setRefused(null)
      const result = await point.pins({ ...scopeOf(snapshot), ...what })

      if (result.ok) return
      setRefused({ about, problem: result.error === 'pin_not_found' ? 'pin_not_found' : 'failed' })
    },
    [point, snapshot],
  )

  return {
    problem: refused && refused.about === snapshot?.pins ? refused.problem : null,
    // With no 1.1 in this window's preload the targets are only shown.
    onRemove: point ? (pinId: string) => void change({ type: 'removePin', pinId }) : undefined,
    onClear: point ? () => void change({ type: 'clearPins' }) : undefined,
  }
}

/**
 * What Point and Ask 1.1 adds to a snapshot, and the three things the panel can ask main about
 * it. Every request carries the session and generation on screen at the click. Nothing is
 * changed on this side: a pin is gone when main's next snapshot no longer has it, and an action
 * on an answer happened only if main said so.
 */
export function usePointExtras(
  api: Pick<SkybergaPreloadApi, 'point' | 'getCropPreviewSrc'>,
  snapshot: SessionSnapshot | null,
): PointExtras {
  const { point } = api
  const state = snapshot?.state
  const reply = snapshot?.pointReply ?? null
  const changes = usePinChanges(point, snapshot)
  const act = useCallback(
    async (action: PointReplyAction): Promise<PointReplyOutcome> => {
      if (!point || !snapshot || !reply) return { ok: false, reason: 'stale_reply' }
      // Never asked of main in Background, whoever calls: that mode does not paste.
      if (action === 'paste_to_target' && snapshot.mode === 'background')
        return { ok: false, reason: 'paste_not_allowed' }
      const result = await point.reply({ ...scopeOf(snapshot), replyId: reply.id, action })

      return result.ok ? { ok: true } : { ok: false, reason: result.reason }
    },
    [point, snapshot, reply],
  )

  return {
    pins: {
      ...changes,
      pins: snapshot?.pins ?? NO_PINS,
      dragRegion: state === 'pointing' ? (snapshot?.dragRegion ?? null) : null,
      // More can still be pinned while the person is pointing, or checking the crop.
      pinning: state === 'pointing' || state === 'confirming_crop',
      readPreview: api.getCropPreviewSrc,
    },
    reply,
    mode: snapshot?.mode ?? 'show',
    act: point ? act : undefined,
  }
}
