import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'

import { mergePasses } from './pass'

import type { BotPass } from './pass'

export async function stampBotPass(
  turn: {
    sessionId: string
    teamId: string
    turnKey: string
    resumed: boolean
    signedIn?: boolean
    freshAutomation?: boolean
    before?: BotPass
  },
  messages: { metadata?: unknown }[],
) {
  if (!config.mexericaBotQuestions.enabled) return
  const marks = messages.flatMap(({ metadata }) => parseMessageMetadata(metadata) ?? [])
  const passes = marks.flatMap(({ botPass }) => botPass ?? [])
  const human =
    !turn.resumed && turn.signedIn && parseMessageMetadata(messages.at(-1)?.metadata)?.typedInApp
  const freshAutomation =
    !turn.resumed &&
    (turn.freshAutomation ||
      marks.some(
        ({ source, sender }) =>
          source === 'agent.resource' &&
          sender.type === 'system' &&
          (sender.id === 'github' || sender.id.startsWith('channel:')),
      ))

  // Without a verified start, remind, retry or continue the current chain.
  if (turn.before && (turn.resumed || human || (!passes.length && !freshAutomation)))
    passes.push(turn.before)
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
