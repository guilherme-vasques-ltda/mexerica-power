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
  const independent =
    !turn.resumed &&
    (turn.freshAutomation ||
      marks.some(
        ({ source, sender, askedFrom }) =>
          // A new Berga delegation has its own request even when the receiving Bot is the same.
          (source === 'agent.thread' && Boolean(askedFrom)) ||
          (source === 'agent.resource' &&
            sender.type === 'system' &&
            (sender.id === 'github' || sender.id.startsWith('channel:'))),
      ))

  // Without a verified start, remind, retry or continue the current chain.
  if (turn.before && (turn.resumed || human || (!passes.length && !independent)))
    passes.push(turn.before)
  const pass = mergePasses(passes)

  if (!pass && !turn.before) return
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
