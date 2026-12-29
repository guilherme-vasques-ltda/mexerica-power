// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

import { api } from '../../../api'
import { parseAtlasError } from '../../../api/errors'
import { t } from '../../../i18n/index.ts'
import { runtimeAllows } from '../../../lib/runtimeExecution'
import { stopConfirmingTurn } from '../../../mexerica/approval-default/confirm.ts'
import {
  lastStopPrompt,
  sameStopTurn,
  STOP_CONFIRMATION_TIMEOUT,
  STOP_NOTICE_INTERVAL,
} from '../../../mexerica/chat/stopAnnouncement'
import { toast } from '../../ui/toast'

import { retractTarget, withoutRetracted } from './composerRecall'
import { canStopTurn, withoutQueued } from './queuedAutoSend'

import type { ComposerRecall } from './composerRecall'
import type { PanelCtx } from './ctx'
import type { Tab } from './model'
import type { StopAttempt } from '../../../mexerica/chat/stopAnnouncement'

type Acc = Pick<
  PanelCtx,
  'activeId' | 'activeTab' | 'panelRootRef' | 'setTabs' | 'tabsRef' | 'teamIdRef'
>

export function usePanelQueueWatchdogs({
  activeId,
  activeTab,
  panelRootRef,
  setTabs,
  tabsRef,
  teamIdRef,
}: Acc) {
  const sequence = useRef(0)
  const activation = useRef(0)
  const sessionId = activeTab?.sessionId
  const active = useRef({ id: activeId, sessionId })

  useLayoutEffect(() => {
    active.current = { id: activeId, sessionId }

    return () => {
      activation.current++
    }
  }, [activeId, sessionId])

  const clearStoppingPhase = useCallback(
    (tabId: string) =>
      setTabs((prev) =>
        prev.map((t) => (t.id === tabId && t.phase === 'stopping' ? { ...t, phase: null } : t)),
      ),
    [setTabs],
  )

  /** Stop the running turn; it says "Stopping…" at once, not when the runtime catches up. */
  const stopTab = useCallback(
    (tab: Tab) => {
      const id = ++sequence.current
      const view = activation.current
      const team = teamIdRef.current
      const started = Date.now()
      const attempt: StopAttempt = {
        id,
        streamId: tab.streamId,
        prompt: lastStopPrompt(tab),
        before: tab.runtimeState,
        status: 'sending',
      }

      stopConfirmingTurn(tab.streamId)
      setTabs((prev) =>
        prev.map((t) =>
          t.id === tab.id && t.sessionId === tab.sessionId && sameStopTurn(t, attempt)
            ? { ...t, phase: 'stopping', stopAttempt: attempt }
            : t,
        ),
      )

      let answered = false
      const settle = (status: StopAttempt['status'], notify?: () => void) => {
        if (answered) return
        answered = true
        clearTimeout(timeout)
        if (teamIdRef.current !== team) return
        setTabs((prev) =>
          prev.map((t) => {
            if (t.id !== tab.id || t.sessionId !== tab.sessionId || t.stopAttempt?.id !== id)
              return t

            const clear =
              status !== 'requested' && t.phase === 'stopping' && sameStopTurn(t, attempt)

            return { ...t, stopAttempt: { ...attempt, status }, phase: clear ? null : t.phase }
          }),
        )
        if (notify) {
          setTimeout(
            () => {
              const current = tabsRef.current.find((candidate) => candidate.id === tab.id)

              if (
                activation.current === view &&
                sequence.current === id &&
                teamIdRef.current === team &&
                active.current.id === tab.id &&
                active.current.sessionId === tab.sessionId &&
                current &&
                sameStopTurn(current, attempt)
              )
                notify()
            },
            Math.max(0, STOP_NOTICE_INTERVAL - (Date.now() - started)),
          )
        }
      }
      const timeout = setTimeout(() => settle('unconfirmed'), STOP_CONFIRMATION_TIMEOUT)

      void api.agentCancelRuntime(tab.sessionId, team).then(
        ({ ok, status }) => {
          if (status === 'runtime_unreachable') {
            // The existing toast announces this local-only outcome once.
            settle('stopped-locally', () =>
              toast.info(t("The runtime didn't respond; the turn was stopped here."), undefined, {
                dedupe: false,
              }),
            )
          } else if (!ok) {
            settle('send-failed', () => toast.error(t('Could not send the stop request')))
          } else {
            settle(status === 'requested' ? 'requested' : 'unconfirmed')
          }
        },
        (error: unknown) => {
          settle('send-failed', () =>
            toast.apiError(t('Could not send the stop request'), error, {
              fallback: t('Check your connection and try again.'),
              dedupe: false,
            }),
          )
        },
      )
    },
    [setTabs, tabsRef, teamIdRef],
  )

  const stopActive = useCallback(() => {
    const tab = tabsRef.current.find((candidate) => candidate.id === activeId)

    if (!tab || !canStopTurn(tab)) return
    stopTab(tab)
  }, [activeId, stopTab, tabsRef])

  /**
   * Esc in an empty composer: take back the newest queued message, else the
   * just-sent one whose turn has no output yet (stopping that turn). Null when
   * there is nothing to take back, so Esc keeps stopping the turn.
   */
  const retractLatest: ComposerRecall['retract'] = (only) => {
    const tab = tabsRef.current.find((candidate) => candidate.id === activeId)
    const target = tab ? retractTarget(tab) : null

    if (!tab || !target) return null
    // The slow-start button names its turn; a message queued meanwhile is not it.
    if (only && (target.kind !== 'turn' || target.draft.id !== only.turn)) return null
    if (target.kind === 'queued') {
      const { item } = target

      // Off the server queue first, or it would still run; 404 means its turn started.
      return api.agentUnqueueMessage(tab.sessionId, item.id, teamIdRef.current).then(
        ({ text }) => {
          setTabs((prev) => prev.map((t) => (t.id === tab.id ? withoutQueued(t, item.id) : t)))

          return { text: item.text || text, filePaths: item.filePaths }
        },
        (error: unknown) => {
          const late = parseAtlasError(error).code === 'not_found'

          toast.apiError(
            late ? t('Too late to take this message back') : t('Could not take it back'),
            error,
            { fallback: t('Check your connection and try again.') },
          )

          return null
        },
      )
    }
    if (!runtimeAllows(tab.runtimeState, 'cancel')) return null
    const { draft } = target
    // The server stops the turn and waits for it to end before it drops the
    // message, which takes seconds. Hide it and hand the text back now; the
    // message returns only if the server refuses.
    const settle = (taken: boolean) =>
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id !== tab.id || t.retracting !== draft.id) return t

          return taken
            ? { ...withoutRetracted(t, draft.id), retracting: null }
            : { ...t, retracting: null }
        }),
      )

    stopConfirmingTurn(tab.streamId)
    setTabs((prev) =>
      prev.map((t) => (t.id === tab.id ? { ...t, retracting: draft.id, phase: 'stopping' } : t)),
    )
    const undone = api.agentRetractMessage(tab.sessionId, draft.id, teamIdRef.current).then(
      () => {
        settle(true)

        return false
      },
      (error: unknown) => {
        settle(false)
        if (only && parseAtlasError(error).code === 'message_answered') {
          // Output arrived first: the person asked for another AI, not to lose this answer.
          clearStoppingPhase(tab.id)
          toast.info(t('The AI had already started answering, so it keeps going.'))
        } else if (parseAtlasError(error).code === 'message_answered') {
          // Output arrived first: Esc still stops the turn, as it does once the agent answers.
          stopTab(tab)
          toast.info(t('The turn had already started, so your message stays and the turn stops'))
        } else {
          clearStoppingPhase(tab.id)
          toast.apiError(t('Could not take back the message'), error, {
            fallback: t('Check your connection and try again.'),
          })
        }

        return true
      },
    )

    return Promise.resolve({ text: draft.text, filePaths: draft.filePaths, undone })
  }

  useEffect(() => {
    if (!runtimeAllows(activeTab?.runtimeState, 'cancel')) return
    function onEsc(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (!panelRootRef.current?.contains(document.activeElement)) return
      event.preventDefault()
      stopActive()
    }
    window.addEventListener('keydown', onEsc)

    return () => window.removeEventListener('keydown', onEsc)
  }, [activeTab?.runtimeState, panelRootRef, stopActive])

  return { stopActive, retractLatest }
}
