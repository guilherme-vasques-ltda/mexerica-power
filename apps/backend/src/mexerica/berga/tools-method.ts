import { methodAction } from './tools-input'

import type { BergaScope } from './dispatch-store'
import type { ThreadActor } from '@/lib/agent/thread-bridge'
import type { z } from 'zod'

export const METHOD_TOOL = {
  name: 'berga_method',
  description:
    'Inspect the exact required package Skill on an owned specialist, or recheck a waiting step in this private chat after the owner asks. Use the current step receipt from the overview. Rechecking never grants access.',
  input: methodAction,
}

/** Use the selected Agent's package. The tool's private-turn wrapper verifies the owner. */
export async function runMethodAction(
  { actor, scope }: { actor: ThreadActor; scope: BergaScope },
  args: z.output<typeof methodAction>,
) {
  if (args.action === 'recheck')
    return (await import('./dispatch-method')).recheckMethod(actor, args)
  const { eligibleBot } = await import('./dispatch-deps')
  const bot = await eligibleBot(scope, args.botId, actor.sessionId)
  const { inspectMethod } = await import('../bot-packages/required-method')

  return { method: await inspectMethod({ ...scope, botId: bot.sessionId }, args.skill) }
}
