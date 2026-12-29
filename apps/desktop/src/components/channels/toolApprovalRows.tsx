// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ExpiredApprovals } from '../../mexerica/approvals/ExpiredApprovals'
import { decidePlanStatus } from '../../mexerica/plan-status-approval/decide'

import { BotChatToolApproval } from './BotChatToolApproval'
import { pendingToolApprovals } from './toolApprovals'

import type { TimelineRow } from './ChannelMessages'
import type { PendingToolApproval } from './toolApprovals'
import type { AgentApprovalCard } from '../../api/agent-input-request'
import type { RuntimeExecution } from '../../lib/runtimeExecution'

/**
 * The tool calls the Bot's turn waits on, as lines in its chat at the time each
 * was asked, and those that expired in a row as one group. Only the owner is asked to allow them, here as in the Bot's panel.
 */
export function toolApprovalRows(
  teamId: string,
  botId: string | undefined,
  botOwned: boolean,
  runtimeState: RuntimeExecution | undefined,
  cards?: readonly AgentApprovalCard[],
  botName?: string,
): (TimelineRow & { expired?: boolean })[] {
  if (!botId || !botOwned) return []

  const groups: PendingToolApproval[][] = []

  for (const approval of pendingToolApprovals(runtimeState, cards)) {
    const last = groups.at(-1)

    if (approval.timedOut && last?.[0]?.timedOut) last.push(approval)
    else groups.push([approval])
  }

  return groups.map((group) => {
    const [approval] = group

    if (approval.timedOut)
      return {
        at: group.at(-1)!.at,
        key: `tool-approval-${approval.waitId}`,
        expired: true,
        node: (
          <div className="px-[2.375rem]">
            <ExpiredApprovals
              approvals={group}
              sessionId={botId}
              teamId={teamId}
              botName={botName}
            />
          </div>
        ),
      }

    return {
      at: approval.at,
      key: `tool-approval-${approval.waitId}`,
      node: (
        // Inset past the faces on both sides, so the card lines up with the bubbles.
        <div className="px-[2.375rem]" data-open-question>
          <BotChatToolApproval
            teamId={teamId}
            botId={botId}
            approval={approval}
            botName={botName}
            planStatus={
              approval.planStatus === undefined
                ? undefined
                : {
                    offer: approval.planStatus,
                    decide: (answer) => decidePlanStatus(teamId, botId, approval, answer),
                  }
            }
          />
        </div>
      ),
    }
  })
}
