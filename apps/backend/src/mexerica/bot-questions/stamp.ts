import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'

import { mergePasses } from './pass'

import type { BotPass } from './pass'

export async function stampBotPass(
  turn: { sessionId: string; teamId: string; turnKey: string; resumed: boolean; before?: BotPass },
  messages: { metadata?: unknown }[],
) {
  if (!config.mexericaBotQuestions.enabled) return
  const marks = messages.flatMap(({ metadata }) => parseMessageMetadata(metadata) ?? [])
  const passes = marks.flatMap(({ botPass }) => botPass ?? [])
  const human = marks.some(
    ({ sender, cliTokenId, unattested, agentWritten }) =>
      sender.type === 'user' && !cliTokenId && !unattested && !agentWritten,
  )
  const notice = marks.some(
    ({ source, sender }) =>
      source === 'agent.resource' &&
      (sender.id === 'nuphos' ||
        sender.id === 'nuphos:decision' ||
        sender.id.startsWith('nuphos:thread-reminder:')),
  )

  if ((human || turn.resumed || notice) && turn.before) passes.push(turn.before)
  const pass = mergePasses(passes)

  if (human && pass) pass.passes = 0
  await agentConversations().updateOne(
    {
      sessionId: turn.sessionId,
      teamId: turn.teamId,
      'claudeCodePreviewContext.activeTurnKey': turn.turnKey,
    },
    pass ? { $set: { mexericaBotPass: pass } } : { $unset: { mexericaBotPass: '' } },
  )
}
