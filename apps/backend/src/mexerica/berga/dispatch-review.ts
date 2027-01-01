import { createHash } from 'node:crypto'

import type { BergaStep } from './dispatch-store'
import type { AgentConversation } from '@/lib/agent/db'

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
