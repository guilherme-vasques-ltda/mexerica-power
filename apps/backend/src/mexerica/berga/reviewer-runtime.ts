import { resolveLocalRuntimeEndpoint } from '@/lib/claude-code-preview/local-runtime-catalog'
import { authRefusedRuntimes } from '@/lib/claude-code-preview/runtime-auth-refusal'
import { AppError } from '@/lib/errors'
import { topicModelRuntime, topicRuntimeOutdated } from '@/mexerica/bot-topics/model'
import { ENGINE } from '@/mexerica/engine/report'

import { assertModelAllowed } from './delegation-model'
import { readPolicy } from './routing-policy'

import type { ReviewerPick } from './reviewer-pick'
import type { AgentConversation } from '@/lib/agent/db'
import type { BergaScope } from './dispatch-store'

export const reviewerUnavailable = () =>
  new AppError(
    409,
    'berga_reviewer_unavailable',
    'The required reviewer is unavailable. Check the computer and AI account, or send a new request with another reviewer.',
  )

export async function assertReviewerAllowed(
  scope: BergaScope,
  bot: AgentConversation,
  pick: ReviewerPick,
  locale: string,
) {
  const policy = await readPolicy(scope, bot.sessionId)
  const runtimes = policy?.runtimeIds?.length ? policy.runtimeIds : [bot.runtimeId]

  if (!runtimes.includes(pick.runtimeId)) throw reviewerUnavailable()
  assertModelAllowed(locale, bot.title, policy?.models, pick.modelId)
}

export async function reviewerRuntime(scope: BergaScope, pick: ReviewerPick) {
  const [instance, refused] = await Promise.all([
    topicModelRuntime(scope, pick).catch(() => null),
    authRefusedRuntimes(scope.teamId),
  ])

  if (
    instance?.kind !== 'local' ||
    !instance.local?.online ||
    instance.local.shared ||
    instance.local.signedIn !== true ||
    instance.provider === ENGINE ||
    refused.has(pick.runtimeId)
  )
    throw reviewerUnavailable()

  return instance
}

/** Check support before creating the job. The actual prompt checks again on its own transport. */
export async function assertReviewerRuntime(scope: BergaScope, pick: ReviewerPick) {
  await reviewerRuntime(scope, pick)
  const { controlRegistry } = await import('@/lib/claude-code-preview/agent-chat-registry')
  const client = await resolveLocalRuntimeEndpoint(
    scope.teamId,
    pick.runtimeId,
    scope.userId,
    'transport',
  )
    .then((endpoint) => controlRegistry.acquire(scope.teamId, endpoint))
    .catch(() => null)

  if (!client) throw reviewerUnavailable()
  if (!client.supportsRequiredModel) throw topicRuntimeOutdated()
}
