// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect } from 'react'

import { api } from '../../../api.ts'
import { failureOf, runtimeTurnActive } from '../../../lib/runtimeExecution.ts'
import { queueHoldOf } from '../../../mexerica/queue/hold.ts'

import { observeHeldOutcome, syncQueued } from './queuedAutoSend.ts'

import type { PanelCtx } from './ctx'

const QUEUE_POLL_MS = 4_000

/**
 * Read the server queue whenever a tab comes into view or a turn ends, so
 * the strip drops what the server dropped or another device took back, and
 * shows what still waits after a restart. A turn the server starts from the
 * queue counts too: it can put the message back held by the usage limit.
 * Turns from a Trigger or another agent are often too quick to show as busy,
 * so a transcript that moved reads it again (#5355). While something waits,
 * it is read again every few seconds: another device can take it back, and
 * nothing tells this one (#5427).
 */
export function useQueueSync({
  activeTab,
  setTabs,
  teamId,
}: Pick<PanelCtx, 'activeTab' | 'setTabs' | 'teamId'>) {
  const tabId = activeTab?.id
  const sessionId = activeTab?.unsaved ? undefined : activeTab?.sessionId
  const busy = Boolean(activeTab?.streaming) || runtimeTurnActive(activeTab?.runtimeState)
  const transcript = activeTab?.messages
  const waiting = Boolean(activeTab?.queued?.some((item) => !item.failed) || activeTab?.queueHeld)
  // A send held for an offline computer can expire while another turn runs (MEP-796).
  const holding = Boolean(activeTab?.queued?.some((item) => item.computerWait))

  const runtime = activeTab?.runtimeState
  const failure = failureOf(runtime)
  const heldOutcome = activeTab?.heldOutcome

  useEffect(() => {
    if (observeHeldOutcome(heldOutcome, runtime) === heldOutcome) return
    setTabs((tabs) =>
      tabs.map((t) => {
        if (t.id !== tabId) return t
        const outcome = observeHeldOutcome(t.heldOutcome, t.runtimeState)

        return outcome === t.heldOutcome ? t : { ...t, heldOutcome: outcome }
      }),
    )
  }, [heldOutcome, runtime, tabId, setTabs])

  useEffect(() => {
    // A running turn reads the queue when it ends, unless a held send can expire meanwhile.
    if (!tabId || !sessionId || (busy && !holding)) return
    let current = true
    const read = () =>
      void api
        .agentListQueue(sessionId, teamId)
        .then(({ messages, computerWaitRecovery, serverNow, ...listed }) => {
          if (!current) return
          setTabs((tabs) =>
            tabs.map((t) =>
              t.id === tabId
                ? {
                    ...syncQueued(t, messages, queueHoldOf(listed), runtime, serverNow),
                    computerWaitRecovery,
                  }
                : t,
            ),
          )
        })
        .catch(() => {})

    read()
    // A refused turn ends before the server puts its message back, so a queue that looks empty
    // is read once more.
    const timer = waiting ? setInterval(read, QUEUE_POLL_MS) : undefined
    const again = waiting ? undefined : setTimeout(read, QUEUE_POLL_MS)

    return () => {
      current = false
      clearInterval(timer)
      clearTimeout(again)
    }
  }, [tabId, sessionId, busy, holding, transcript, waiting, failure, setTabs, teamId])
}
