import { useCallback, useEffect } from 'react'

import { api } from '../../../api'
import { t } from '../../../i18n/index.ts'
import { track } from '../../../lib/analytics'
import { toast } from '../../ui/toast'

import { runEndEvent } from './endEvent'

import type { PanelCtx } from './ctx'
import type { MessageRating } from './model'

type Acc = Pick<
  PanelCtx,
  | 'fireStopNotification'
  | 'deferEndUntilTextDrained'
  | 'pendingEndEffectsRef'
  | 'setTabs'
  | 'streamOwnersRef'
  | 'stoppedRunIdsRef'
  | 'tabsRef'
  | 'teamId'
  | 'teamIdRef'
  | 'textBuffersRef'
  | 'turnCompleteRef'
  | 'turnPausedRef'
>

export function useEndOfStream(acc: Acc) {
  const {
    fireStopNotification,
    deferEndUntilTextDrained,
    pendingEndEffectsRef,
    setTabs,
    streamOwnersRef,
    stoppedRunIdsRef,
    tabsRef,
    teamId,
    teamIdRef,
    textBuffersRef,
    turnCompleteRef,
    turnPausedRef,
  } = acc

  // Thumbs feedback on an assistant message: optimistic tab-state update plus
  // a fire-and-forget persist. `rating: null` clears a previous vote. The
  // optional comment arrives on a second call from the thumbs-down dialog.
  const handleMessageFeedback = useCallback(
    (sessionId: string, messageId: string, rating: MessageRating | null, comment?: string) => {
      setTabs((prev) =>
        prev.map((t) =>
          t.sessionId === sessionId
            ? {
                ...t,
                messages: t.messages.map((m) =>
                  m.id === messageId ? { ...m, feedback: rating ?? undefined } : m,
                ),
              }
            : t,
        ),
      )
      // The comment submit re-sends the same vote with detail attached — only
      // the vote click counts as a feedback event, so commented votes aren't
      // double-tracked.
      if (comment === undefined) {
        track('agent_message_feedback', { rating: rating ?? 'cleared' })
      }
      api
        .agentSendMessageFeedback({
          sessionId,
          messageId,
          rating,
          ...(comment ? { comment } : {}),
          ...(teamId ? { teamId } : {}),
        })
        .catch((err: unknown) => {
          toast.apiError(t('Could not save feedback'), err, {
            fallback: t('Check your connection and try again.'),
          })
        })
    },
    [setTabs, teamId],
  )

  // Handles the trailing `end` event the main process emits after every stream.
  // All decisions are made inside a single setTabs updater that first folds
  // any pending text-buffer chunk into `prev`: reading tabsRef.current after a
  // flush would see pre-flush state because React batches the setTabs call.
  const handleEndEvent = useCallback(
    (streamId: string) =>
      runEndEvent(
        {
          setTabs,
          tabsRef,
          textBuffersRef,
          turnCompleteRef,
          turnPausedRef,
          streamOwnersRef,
          stoppedRunIdsRef,
          pendingEndEffectsRef,
          teamIdRef,
          fireStopNotification,
          deferEndUntilTextDrained,
        },
        streamId,
      ),
    [
      setTabs,
      tabsRef,
      textBuffersRef,
      turnCompleteRef,
      turnPausedRef,
      streamOwnersRef,
      stoppedRunIdsRef,
      pendingEndEffectsRef,
      teamIdRef,
      fireStopNotification,
      deferEndUntilTextDrained,
    ],
  )

  // Drains the end-of-stream side effects whose updater ran during a render
  // instead of inside setTabs. No dep array: this must run after every commit.
  // An effect whose updater has not run yet queues itself again (endEvent.ts).
  useEffect(() => {
    const queued = pendingEndEffectsRef.current

    if (queued.length === 0) return
    pendingEndEffectsRef.current = []
    for (const apply of queued) apply()
  })

  return { handleMessageFeedback, handleEndEvent }
}
