import { config } from '@/config'
import { AppError } from '@/lib/errors'

import { approvedDeadline } from '../projects/agreements/service'
import { mongoDecisions } from '../projects/agreements/store'
import { decisionAccess } from '../projects/decision-store'
import { mongoDeliverableStore } from '../projects/deliverables/store'

import type { BergaScope, BergaStep } from './dispatch-store'
import type { AgentConversation } from '@/lib/agent/db'

function refuse(): never {
  throw new AppError(
    409,
    'berga_steps_invalid',
    'Review the current decision and the two draft owners before delegating.',
  )
}

/** Only the owner can ask Berga to share a field. Never insert the decision text, a draft or its metadata. */
export async function deadlineBrief(
  scope: BergaScope,
  steps: Pick<BergaStep, 'botId' | 'projectDeadline' | 'dependsOn' | 'until'>[],
  bots: Pick<AgentConversation, 'mexericaProjectId' | 'sessionId'>[],
  pinnedCheck?: string,
) {
  const ref = steps[0]?.projectDeadline

  if (
    !ref ||
    !config.projectNotes ||
    !config.mexericaProjectDeliverables ||
    steps.length !== 2 ||
    bots.length !== 2 ||
    steps[0]?.botId === steps[1]?.botId ||
    steps.some(
      ({ projectDeadline: link, botId, dependsOn, until }) =>
        link?.decisionId !== ref.decisionId ||
        link.version !== ref.version ||
        link.projectId !== ref.projectId ||
        until ||
        dependsOn?.length ||
        !bots.some((bot) => bot.sessionId === botId && bot.mexericaProjectId === ref.projectId),
    )
  )
    return refuse()

  const { projectId, decisionId, version } = ref
  const access = await decisionAccess(scope, projectId)

  if (!access.canEdit || access.project.createdBy !== scope.userId) return refuse()
  const row = await mongoDecisions.read(scope.teamId, projectId, decisionId)
  const check = row?.deadlineCheck
  const field = row && approvedDeadline(row)

  if (
    !check ||
    !field ||
    row.version !== version ||
    check.decisionVersion !== version ||
    check.approvedBy !== scope.userId ||
    (pinnedCheck && pinnedCheck !== check.id)
  )
    return refuse()
  const drafts = await Promise.all(
    check.deliverableIds.map((id) => mongoDeliverableStore.get(scope.teamId, projectId, id)),
  )

  if (
    steps.some(
      ({ botId }) =>
        !drafts.some(
          (draft) =>
            draft &&
            !draft.link &&
            draft.source.by === 'bot' &&
            draft.source.userId === scope.userId &&
            draft.source.botId === botId,
        ),
    )
  )
    return refuse()

  const current = await mongoDecisions.read(scope.teamId, projectId, decisionId)
  const again = await decisionAccess(scope, projectId)

  if (
    current?.version !== version ||
    current.deadlineCheck?.id !== check.id ||
    !again.canEdit ||
    again.project.revision !== access.project.revision
  )
    return refuse()

  return {
    checkId: check.id,
    instruction:
      'Prepare a suggested correction for human review. Include the agreed deadline below as a standalone paragraph. If you can already read the draft, cite its revision and line. Do not edit, publish or send.\n\nDeadline: ' +
      field.value,
  }
}
