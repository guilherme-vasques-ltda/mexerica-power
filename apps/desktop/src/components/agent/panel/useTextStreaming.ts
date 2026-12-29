// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useRef } from 'react'

import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { reportFrontendError } from '../../../lib/frontendErrorReporter'
import { isWindowHidden, readyText, redrawDelay } from '../../../mexerica/chat/streamPacing'
import { currentVoiceToTextAccount } from '../../../mexerica/voice/voice-to-text'

import { registerTextDrainCompletion } from './streamBuffer'
import { foldTextDeltaIntoTab } from './streamText'

import type { StopNotification } from '../../../lib/agentStopNotification.ts'
import type { PanelCtx } from './ctx'

// More than this between two typing ticks is a replay catching up, not a model typing: shown at once.
const CATCH_UP_CHARS = 2_000

type Acc = Pick<
  PanelCtx,
  'queueTranscriptSync' | 'setTabs' | 'tabsRef' | 'teamIdRef' | 'textBuffersRef'
>

export function useTextStreaming(acc: Acc) {
  const { queueTranscriptSync, setTabs, tabsRef, teamIdRef, textBuffersRef } = acc
  const userId = useCurrentUser()?.id
  const drawnAtRef = useRef(-Infinity)

  const appendTextToStream = useCallback(
    (streamId: string, delta: string) => {
      if (delta) drawnAtRef.current = performance.now()
      setTabs((prev) => {
        let changed = false
        const next = prev.map((t) => {
          if (t.streamId !== streamId) return t
          const nextTab = foldTextDeltaIntoTab(t, delta)

          if (nextTab === t) return t
          changed = true
          queueTranscriptSync(nextTab, 1500)

          return nextTab
        })

        return changed ? next : prev
      })
    },
    [queueTranscriptSync],
  )

  const drainTextBuffer = useCallback(
    (streamId: string) => {
      // Local, so the self-scheduling tick can name itself without reaching
      // back through the memoized callback it lives in.
      const drain = (id: string) => {
        const entry = textBuffersRef.current.get(id)

        if (!entry) return
        entry.received = 0
        const streamStillActive = tabsRef.current.some((t) => t.streamId === id)

        if (!streamStillActive) {
          if (entry.timer !== null) window.clearTimeout(entry.timer)
          textBuffersRef.current.delete(id)
          entry.onDrained?.()

          return
        }
        entry.timer = null
        if (!entry.text) {
          textBuffersRef.current.delete(id)
          entry.onDrained?.()

          return
        }

        const { chunk, rest } = readyText(entry.text, Boolean(entry.onDrained))

        entry.text = rest
        appendTextToStream(id, chunk)

        if (entry.text) {
          entry.timer = window.setTimeout(() => drain(id), redrawDelay(0))
        } else {
          textBuffersRef.current.delete(id)
          entry.onDrained?.()
        }
      }

      drain(streamId)
    },
    [appendTextToStream],
  )

  const flushTextBuffer = useCallback(
    (streamId: string) => {
      const entry = textBuffersRef.current.get(streamId)

      if (!entry) return
      if (entry.timer !== null) window.clearTimeout(entry.timer)
      textBuffersRef.current.delete(streamId)
      if (entry.text) appendTextToStream(streamId, entry.text)
      entry.onDrained?.()
    },
    [appendTextToStream],
  )

  const enqueueTextDelta = useCallback(
    (streamId: string, delta: string) => {
      if (!delta) return
      const entry = textBuffersRef.current.get(streamId) ?? { text: '', received: 0, timer: null }

      textBuffersRef.current.set(streamId, entry)
      entry.text += delta
      entry.received += delta.length
      if (isWindowHidden()) {
        flushTextBuffer(streamId)

        return
      }
      // The rest of a catch-up, until the next tick, joins it at once instead of being typed.
      if (entry.received > CATCH_UP_CHARS) {
        appendTextToStream(streamId, entry.text)
        entry.text = ''
      }
      entry.timer ??= window.setTimeout(
        () => drainTextBuffer(streamId),
        redrawDelay(performance.now() - drawnAtRef.current),
      )
    },
    [drainTextBuffer, appendTextToStream, flushTextBuffer],
  )

  const deferEndUntilTextDrained = useCallback(
    (streamId: string, onDrained: () => void): boolean => {
      const entry = textBuffersRef.current.get(streamId)

      if (entry && isWindowHidden()) {
        const alreadyParked = Boolean(entry.onDrained)

        flushTextBuffer(streamId)

        return alreadyParked
      }
      if (!entry || !registerTextDrainCompletion(entry, onDrained)) return false
      // Completed runs can replay every SSE frame in one event-loop turn. Keep
      // the terminal event parked behind the existing typewriter drain so its
      // final frame cannot collapse a buffered response into one giant append.
      if (entry.timer !== null) window.clearTimeout(entry.timer)
      entry.timer = window.setTimeout(() => drainTextBuffer(streamId), 0)

      return true
    },
    [drainTextBuffer, flushTextBuffer],
  )

  // Every path that leaves the agent stopped ends here, so a backgrounded user
  // always learns WHY from the notification alone. The main process drops it
  // only if the focused window already shows this conversation.
  const fireStopNotification = useCallback(
    (notification: StopNotification, sessionId: string) => {
      void window.api
        .agentNotifyStopped({
          ...notification,
          sessionId,
          teamId: teamIdRef.current,
          owner: currentVoiceToTextAccount(userId) ?? undefined,
        })
        .catch((cause: unknown) => {
          reportFrontendError(
            {
              source: 'agent_notification',
              phase: 'stop_notification_failed',
              message: 'Could not deliver the Agent stopped notification.',
              sessionId,
            },
            cause,
          )
        })
    },
    [teamIdRef, userId],
  )

  return {
    appendTextToStream,
    enqueueTextDelta,
    flushTextBuffer,
    deferEndUntilTextDrained,
    fireStopNotification,
  }
}
