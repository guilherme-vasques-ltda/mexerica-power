// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useContext, useLayoutEffect, useMemo, useState } from 'react'

import { waitingToolApprovals } from '../../channels/toolApprovals'

import { ApprovalSelectionContext } from './approvalSelectionContext'
import { approvalWaitId } from './decisionAnswers'
import { holdDecisions } from './decisionHold'
import { AuthorizationActionContext } from './parts'

import type { PendingToolApproval } from '../../channels/toolApprovals'
import type { Tab } from './model'
import type { ToolPart } from './parts'
import type { ReactNode } from 'react'

const waitIdOf = (part: ToolPart) => approvalWaitId(part) ?? part.toolCallId

/** Only the selected request takes a decision, even when its buttons arrived in the transcript. */
export function ApprovalSelection({ tab, children }: { tab: Tab; children: ReactNode }) {
  const authorization = useContext(AuthorizationActionContext)
  const [preferred, select] = useState<{ sessionId: string; waitId: string }>()
  const { tools, byWait } = useMemo(() => {
    const parts = tab.messages.flatMap(({ parts }) => parts.filter((part) => part.type === 'tool'))

    return {
      tools: new Map(parts.map((part) => [part.toolCallId, part])),
      byWait: new Map(parts.map((part) => [waitIdOf(part), part])),
    }
  }, [tab.messages])
  const stored = new Map(tab.approvalCards?.map((card) => [card.waitId, card]))
  const live = [...byWait.values()].filter((part) => {
    const card = stored.get(waitIdOf(part))

    return (
      part.state === 'approval-requested' &&
      (!card || (card.status === 'waiting' && card.canAnswer))
    )
  })
  const pending = tab.readOnly
    ? []
    : waitingToolApprovals(tab.runtimeState, tab.approvalCards).filter((entry) => {
        const part = byWait.get(entry.waitId)

        if (!part) return true
        if (part.state === 'output-error' && part.errorText === 'Permission denied') return false

        return (
          !part.approval || waitIdOf(part) !== entry.waitId || part.state === 'approval-requested'
        )
      })
  const available = (entry: PendingToolApproval) =>
    stored.has(entry.waitId) || live.some((part) => waitIdOf(part) === entry.waitId)
  const selected =
    preferred && preferred.sessionId === tab.sessionId
      ? pending.find((entry) => entry.waitId === preferred.waitId && available(entry))
      : undefined
  const requested = live.at(-1)
  const waitId =
    selected?.waitId ?? (requested && waitIdOf(requested)) ?? pending.find(available)?.waitId
  const drawn = live.find((part) => waitIdOf(part) === waitId)
  const fallback =
    !drawn && !tab.readOnly && (!tab.streaming || tab.connected) && waitId
      ? stored.get(waitId)
      : undefined
  const multiple = pending.some(({ waitId: id }) => id !== waitId)
  const activeToolCallId = tab.readOnly ? null : (drawn?.toolCallId ?? null)
  const activeApprovalId = drawn?.approval?.id
  const actions = authorization && {
    ...authorization,
    activeToolCallId,
    activeApprovalId,
    ownButtonsOnly: multiple ? true : authorization.ownButtonsOnly,
  }

  useLayoutEffect(() => {
    if (!waitId || !multiple) return
    holdDecisions()

    return holdDecisions
  }, [waitId, multiple])

  return (
    <ApprovalSelectionContext.Provider
      value={{
        tools,
        fallback,
        others: pending.filter((entry) => entry.waitId !== waitId && available(entry)),
        select: (id) => select({ sessionId: tab.sessionId, waitId: id }),
      }}
    >
      <AuthorizationActionContext.Provider value={actions}>
        {children}
      </AuthorizationActionContext.Provider>
    </ApprovalSelectionContext.Provider>
  )
}
