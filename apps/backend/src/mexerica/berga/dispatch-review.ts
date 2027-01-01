import { createHash } from 'node:crypto'

import { activeDeadline } from './dispatch-deadline'
import { bergaDispatchDeps, eligibleBot, scopeOf } from './dispatch-deps'
import { dependenciesOf } from './dispatch-store'

import type { BergaStep, BergaRequestDoc, BergaRoute, StoredStep } from './dispatch-store'
import type { AgentConversation } from '@/lib/agent/db'

import { AppError } from '@/lib/errors'
import { redactSecretsSync } from '@/lib/secrets/scan'

/** A private revision of everything the server has approved for this specialist. */
export function delegationRevision(
  step: BergaStep,
  bot: Pick<
    AgentConversation,
    'sessionId' | 'title' | 'instructions' | 'credentialAccess' | 'agentRuntime'
  >,
  deadline: string | undefined,
  dependencies: readonly Pick<BergaStep, 'botId' | 'title'>[],
) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        step: {
          botId: step.botId,
          title: step.title,
          prompt: step.prompt,
          runtimeId: step.runtimeId,
          model: step.model,
          effort: step.effort,
          dependsOn: step.dependsOn,
          method: step.method,
          projectDeadline: step.projectDeadline,
          until: step.until,
        },
        bot: {
          sessionId: bot.sessionId,
          title: bot.title,
          instructions: bot.instructions,
          credentialAccess: bot.credentialAccess,
          agentRuntime: bot.agentRuntime,
        },
        deadline: deadline ?? null,
        dependencies: dependencies.map(({ botId, title }) => ({ botId, title })),
      }),
    )
    .digest('hex')
}

function refused() {
  return new AppError(
    409,
    'review_required',
    'The delegation was not confirmed or changed. Review it again before starting.',
  )
}

export async function reviewedStep(
  doc: BergaRequestDoc,
  step: StoredStep,
  bot: AgentConversation,
  route: BergaRoute | undefined,
) {
  if (!route || step.methodWait || step.until) throw refused()
  const dependency = dependenciesOf(doc, step)
  const deadline = step.projectDeadline ? (await activeDeadline(doc, step)).instruction : undefined
  const revision = delegationRevision(step, bot, deadline, dependency)

  return {
    deadline,
    stamp: createHash('sha256')
      .update(
        JSON.stringify([
          revision,
          step.methodPin,
          step.requiredReviewer,
          step.project,
          route.runtimeId,
          route.model,
          route.effort,
          route.policyRevision,
        ]),
      )
      .digest('hex'),
  }
}

export async function assertReviewed(
  doc: BergaRequestDoc,
  step: StoredStep,
  bot: AgentConversation,
  route: BergaRoute | undefined,
) {
  if (!step.reviewStamp) return
  const { stamp } = await reviewedStep(doc, step, bot, route)

  if (stamp !== step.reviewStamp) throw refused()
}

const ask = async (doc: BergaRequestDoc, line: string) => {
  const { askChatCardOutcome } = await import('@/mexerica/computer-access/access-card')

  return askChatCardOutcome(
    { userId: doc.userId, sessionId: doc.originSessionId, conversationOwnerUserId: doc.userId },
    {
      toolName: 'berga_delegate',
      line,
      phoneLine: line,
      deviceId: '',
      access: 'command',
      protectedCard: true,
    },
  )
}

export async function confirmDistribution(doc: BergaRequestDoc, confirm = ask) {
  if (doc.originChannelId) throw refused()
  const scope = scopeOf(doc)
  const pt = doc.locale.startsWith('pt')
  const lines = [
    pt
      ? 'Conferir pedidos antes de enviar. Esta aprovação só distribui o trabalho. Para corrigir uma etapa, recuse e envie o pedido corrigido em uma nova mensagem.'
      : 'Review requests before sending. This only approves assigning the work. To correct a step, reject and send the corrected request in a new message.',
  ]

  for (const step of doc.steps) {
    const bot = await eligibleBot(scope, step.botId, doc.originSessionId)
    const route = await bergaDispatchDeps.forecastRoute(scope, bot, step, doc.locale)
    const { stamp, deadline } = await reviewedStep(doc, step, bot, route)

    step.reviewStamp = stamp
    const dependencies = step.dependsOn.map((i) => i + 1).join(', ')
    const settings = [route.reason, route.model, route.effort].filter(Boolean).join(' · ')
    const method = step.method
      ? `${step.method.packageId} / ${step.method.skill}${step.method.accounts?.length ? ` · ${step.method.accounts.map(({ provider }) => provider).join(', ')}` : ''}`
      : ''
    const accountScope = pt
      ? 'Contas e conexões seguem os ajustes do Agente; confira-os nos ajustes. A aprovação não amplia acesso.'
      : 'Accounts and connections follow the Agent’s settings; check them there. Approval does not expand access.'
    const visible = [bot.title, step.title, step.prompt, deadline, settings, method]
      .filter(Boolean)
      .join('\n')

    if (redactSecretsSync(visible) !== visible || /[\u202a-\u202e\u2066-\u2069]/u.test(visible))
      throw refused()
    lines.push(
      [
        `${String(step.index + 1)}. ${JSON.stringify(bot.title)} · ${JSON.stringify(step.title)}`,
        settings,
        method,
        accountScope,
        dependencies ? (pt ? 'Após ' : 'After ') + dependencies : '',
        JSON.stringify(step.prompt),
        deadline,
      ]
        .filter(Boolean)
        .join('\n'),
    )
  }
  const line = lines.join('\n\n')

  if (line.length > 4000 || (await confirm(doc, line)) !== 'approved') throw refused()
  for (const step of doc.steps) {
    const bot = await eligibleBot(scope, step.botId, doc.originSessionId)
    const route = await bergaDispatchDeps.forecastRoute(scope, bot, step, doc.locale)

    await assertReviewed(doc, step, bot, route)
  }
}
