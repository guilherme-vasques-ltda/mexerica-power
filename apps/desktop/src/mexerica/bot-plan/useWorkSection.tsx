import { t } from '../../i18n'
import { runtimeTurnActive } from '../../lib/runtimeExecution'
import { requestMessageReveal } from '../search/messageNavigation'

import { liveLine } from './liveLine'
import { useWorkPlan } from './useWorkPlan'
import { workView } from './workModel'
import { WorkSection } from './WorkSection'

import type { JournalChatTarget } from '../../lib/journalEvent'
import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { LiveLine } from './liveLine'
import type { PlanItem } from './plan'
import type { WorkPlan } from './workModel'

/** Where a step happened: the call it was made for, else the answer that holds the list. */
export function openStep(
  item: PlanItem,
  { sessionId, plan, line }: { sessionId: string; plan: WorkPlan | null; line: LiveLine },
  onOpenRequest: (sessionId: string, target?: JournalChatTarget) => void,
): void {
  if (plan?.message) {
    onOpenRequest(sessionId)
    requestMessageReveal({
      sessionId,
      messageId: plan.message.id,
      messageIndex: plan.message.index,
      conversationKind: 'agent',
      ...(item.callId ? { toolCallId: item.callId } : {}),
    })

    return
  }
  const toolCallId = item.callId ?? (item.status === 'in_progress' ? line.callId : undefined)

  onOpenRequest(sessionId, toolCallId ? { toolCallId } : undefined)
}

/** The summary's Work section, or null while the conversation has no work to show. */
export function useWorkSection({
  sessionId,
  teamId,
  enabled = true,
  runtimeState,
  onOpenRequest,
}: {
  sessionId: string
  teamId: string
  enabled?: boolean
  runtimeState: RuntimeExecution | undefined
  onOpenRequest: (sessionId: string, target?: JournalChatTarget) => void
}) {
  const plan = useWorkPlan(teamId, sessionId, runtimeTurnActive(runtimeState), enabled)
  const view = enabled ? workView(plan, runtimeState) : null

  if (!view) return null
  const line = liveLine(runtimeState)

  return {
    id: 'work',
    title: t('Progress|work-section'),
    content: (
      <WorkSection
        view={view}
        line={line}
        onOpen={(item) => openStep(item, { sessionId, plan, line }, onOpenRequest)}
      />
    ),
  }
}
