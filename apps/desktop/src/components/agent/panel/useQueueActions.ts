// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useRef } from 'react'

import { api } from '../../../api'
import { parseAtlasError } from '../../../api/errors'
import { t } from '../../../i18n/index.ts'
import { runtimeAllows } from '../../../lib/runtimeExecution'
import { queueHoldOf } from '../../../mexerica/queue/hold'
import { toast } from '../../ui/toast'

import {
  forgetTakenBack,
  movedUp,
  rememberTakenBack,
  showQueued,
  syncQueued,
  withoutQueued,
} from './queuedAutoSend'

import type { PanelCtx } from './ctx'
import type { Tab } from './model'

/** The queue strip's actions on this person's messages waiting in the server queue. */
export function useQueueActions({
  tabsRef,
  setTabs,
  teamId,
  sendSteering,
}: Pick<PanelCtx, 'tabsRef' | 'setTabs' | 'teamId'> & {
  sendSteering: (
    tabId: string,
    text: string,
    filePaths: string[],
    queuedId: string,
  ) => Promise<void>
}) {
  const pendingMoves = useRef(new Map<string, symbol>())

  // Steer a waiting message into the running turn; the server moves it off the queue.
  const steerQueued = useCallback(
    async (tabId: string, queuedId: string) => {
      const tab = tabsRef.current.find((candidate) => candidate.id === tabId)
      const draft = tab?.queued?.find((candidate) => candidate.id === queuedId)

      if (!tab || !draft || draft.steering || !runtimeAllows(tab.runtimeState, 'steer')) return
      await sendSteering(tabId, draft.text, draft.filePaths, queuedId)
    },
    [sendSteering, tabsRef],
  )

  // Take a waiting message back. A 404 means its turn already started, or it is gone.
  const removeQueued = useCallback(
    async (tabId: string, queuedId: string) => {
      const tab = tabsRef.current.find((candidate) => candidate.id === tabId)

      if (!tab || tab.readOnly) return false
      const item = tab.queued?.find((candidate) => candidate.id === queuedId)

      if (item?.pendingComputerWait || item?.cancellingComputerWait || item?.computerWait?.sending)
        return false
      if (item?.computerWait) {
        const update = (cancelling: boolean, cancelled = false) =>
          setTabs((previous) =>
            previous.map((candidate) => {
              if (candidate.id !== tabId) return candidate
              if (cancelled) return withoutQueued(candidate, queuedId)

              return {
                ...candidate,
                queued: candidate.queued?.map((message) =>
                  message.id === queuedId
                    ? { ...message, cancellingComputerWait: cancelling }
                    : message,
                ),
              }
            }),
          )

        update(true)
        try {
          await api.agentUnqueueMessage(tab.sessionId, queuedId, teamId)
          rememberTakenBack(queuedId)
          update(false, true)

          return true
        } catch (error) {
          update(false)
          toast.apiError(t('Could not take the message back'), error, {
            fallback: t('Check your connection and try again.'),
          })

          return false
        }
      }
      setTabs((previous) =>
        previous.map((candidate) =>
          candidate.id === tabId ? withoutQueued(candidate, queuedId) : candidate,
        ),
      )
      rememberTakenBack(queuedId)

      return api
        .agentUnqueueMessage(tab.sessionId, queuedId, teamId)
        .then(() => true)
        .catch((error: unknown) => {
          // A 404 means its turn started or it is gone; anything else, it still waits,
          // and later reads show it again even when this tab no longer holds it.
          if (parseAtlasError(error).code === 'not_found') return true
          forgetTakenBack(queuedId)
          if (item) {
            setTabs((previous) =>
              previous.map((candidate) =>
                candidate.id === tabId ? showQueued(candidate, item) : candidate,
              ),
            )
          }
          toast.apiError(t('Could not take the message back'), error, {
            fallback: t('Check your connection and try again.'),
          })

          return false
        })
    },
    [tabsRef, setTabs, teamId],
  )

  // Run a waiting message before the one ahead of it. The server swaps their places
  // in the queue; if it refuses, the strip shows the queue as the server has it.
  const moveQueuedUp = useCallback(
    async (tabId: string, queuedId: string) => {
      const tab = tabsRef.current.find((candidate) => candidate.id === tabId)
      const queued = tab?.queued ?? []
      const ahead = queued[queued.findIndex((item) => item.id === queuedId) - 1]

      if (!tab || !ahead) return
      const scope = JSON.stringify([teamId, tabId, tab.sessionId])
      const move = Symbol('queue move')
      const isLatestMove = () => pendingMoves.current.get(scope) === move

      pendingMoves.current.set(scope, move)
      const apply = (change: (candidate: Tab) => Tab) =>
        setTabs((previous) =>
          previous.map((candidate) =>
            candidate.id === tabId && candidate.sessionId === tab.sessionId
              ? change(candidate)
              : candidate,
          ),
        )

      apply((candidate) => movedUp(candidate, queuedId))
      try {
        await api.agentReorderQueue(tab.sessionId, [queuedId, ahead.id], teamId)
      } catch (error) {
        if (!isLatestMove()) return
        const started = parseAtlasError(error).code === 'started'

        if (!started)
          toast.apiError(t('Could not move the message'), error, {
            fallback: t('Check your connection and try again.'),
          })
        const read = await api.agentListQueue(tab.sessionId, teamId).catch(() => null)

        if (!isLatestMove()) return
        if (read)
          apply((candidate) =>
            syncQueued(candidate, read.messages, queueHoldOf(read), undefined, read.serverNow),
          )
        else if (started)
          apply((candidate) => {
            // Undo just this swap if a newer update has not moved the pair.
            const queue = candidate.queued ?? []
            const index = queue.findIndex((item) => item.id === ahead.id)

            return queue[index - 1]?.id === queuedId ? movedUp(candidate, ahead.id) : candidate
          })

        if (started)
          toast.info(
            t('The Agent already started on one of the messages'),
            read ? t('The queue was refreshed.') : t('Could not refresh the queue.'),
          )
      } finally {
        if (isLatestMove()) pendingMoves.current.delete(scope)
      }
    },
    [tabsRef, setTabs, teamId],
  )

  return { steerQueued, removeQueued, moveQueuedUp }
}
