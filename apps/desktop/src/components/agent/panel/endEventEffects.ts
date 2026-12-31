// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../../../api'
import { track } from '../../../lib/analytics'

import { buildClosedConversationNotification } from './closedConversationNotification'
import { fromPersistedMessages } from './persistence'

import type { PanelCtx } from './ctx'
import type { EndDecision } from './endEventDecision'
import type { StallDetail } from './stall'

type EndEffectArgs = {
  streamId: string
  sawTurnComplete: boolean
  sawTurnPaused: { reason: string; detail?: StallDetail } | undefined
  streamOwner: { sessionId: string; title: string } | undefined
  decision: EndDecision
  startedAt: number | null | undefined
}

function notifyClosedConversationStop(
  ctx: Pick<PanelCtx, 'fireStopNotification' | 'teamIdRef'>,
  streamOwner: { sessionId: string; title: string },
) {
  const { sessionId, title } = streamOwner
  const teamId = ctx.teamIdRef.current

  void buildClosedConversationNotification({
    title,
    fetchMessages: async () => {
      const detail = await api.agentGetConversation(sessionId, teamId, { tail: 4 })

      return fromPersistedMessages(detail.messages)
    },
  }).then((notification) => ctx.fireStopNotification(notification, sessionId))
}

export function runEndEventEffects(
  ctx: Pick<PanelCtx, 'fireStopNotification' | 'tabsRef' | 'teamIdRef'>,
  args: EndEffectArgs,
) {
  const { tabsRef, fireStopNotification } = ctx
  const { streamId, sawTurnComplete, sawTurnPaused, streamOwner, decision, startedAt } = args

  // Which end-of-stream outcome this turn took. Behind the guard with every
  // other side effect — a double-counted outcome would misread as two turns ending.
  const outcome = decision.clientToolPayload ? 'client_tool_handoff' : 'clean_end'

  track('agent_stream_end_decided', {
    stream_id: streamId,
    outcome,
    saw_turn_complete: sawTurnComplete,
    saw_turn_paused: sawTurnPaused?.reason ?? null,
    orphaned: decision.orphaned,
    deferred: !decision.updaterRan,
  })

  if (startedAt && !decision.clientToolPayload)
    track('task_ended', {
      finished: sawTurnComplete,
      seconds: (Date.now() - startedAt) / 1000,
    })

  // Outside the updater: one native notification per stop, not one per updater run.
  // The main process still decides whether to show it (it is suppressed while
  // a window has focus).
  const stopped = decision.stopNotification

  if (stopped) fireStopNotification(stopped, stopped.sessionId)
  // The conversation itself must be gone, not merely un-streaming: a user stop
  // also clears streamId, and that end needs no notification at all. Its
  // transcript left memory with the tab, so the persisted one is fetched to
  // say why the agent stopped.
  else if (
    decision.orphaned &&
    streamOwner &&
    !tabsRef.current.some((t) => t.sessionId === streamOwner.sessionId)
  ) {
    notifyClosedConversationStop(ctx, streamOwner)
  }
}
