import { AppError } from '@/lib/errors'

import { bergaDispatchDeps, scopeOf } from './dispatch-deps'
import { assertReviewerAllowed } from './reviewer-runtime'

import type {
  BergaRequestDoc,
  BergaRoute,
  BergaScope,
  BergaStep,
  StoredStep,
} from './dispatch-store'
import type { ReviewerPick } from './reviewer-pick'
import type { AgentConversation } from '@/lib/agent/db'

function matches(pick: ReviewerPick, route: Pick<BergaRoute, 'model' | 'runtimeId'> | undefined) {
  return route?.model === pick.modelId && route.runtimeId === pick.runtimeId
}

const wrongStep = () =>
  new AppError(
    409,
    'berga_reviewer_mismatch',
    'This request needs one review step with the chosen model and computer. Ask the owner before changing either.',
  )

export async function assertDispatchReviewer(
  scope: BergaScope,
  locale: string,
  steps: BergaStep[],
  bots: Map<string, AgentConversation>,
  pick: ReviewerPick,
) {
  const [step] = steps
  const bot = step && bots.get(step.botId)

  if (
    steps.length !== 1 ||
    !step ||
    !bot ||
    step.until ||
    step.projectDeadline ||
    !matches(pick, step)
  )
    throw wrongStep()
  await assertReviewerAllowed(scope, bot, pick, locale)
  await bergaDispatchDeps.checkReviewerRuntime(scope, pick)
}

export async function assertLaunchReviewer(
  doc: BergaRequestDoc,
  step: StoredStep,
  bot: AgentConversation,
  route: BergaRoute | undefined,
) {
  const pick = step.requiredReviewer

  if (!pick) return
  if (!matches(pick, route)) throw wrongStep()
  await assertReviewerAllowed(scopeOf(doc), bot, pick, doc.locale)
  await bergaDispatchDeps.checkReviewerRuntime(scopeOf(doc), pick)
}
