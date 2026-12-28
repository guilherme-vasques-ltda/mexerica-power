import { agentConversations } from '@/lib/agent/db/shared'
import { projectBotOfSession } from '@/mexerica/projects/bot-wall'

import { reservedRootOf } from './boundary'
import { askOwnerToShare } from './share'

import type { ShareDeps } from './share'

type SaveInput = {
  scope: 'personal' | 'team'
  text?: string
  gene?: unknown
  title?: string
  keywords?: string[]
  tags?: string[]
  type?: string
  supersedes?: string
}

/** Everything a shared record puts out, in the order it is read: hook, text, search words, categories. */
export function sharedMemoryText(input: SaveInput): string {
  return [
    input.title,
    input.text,
    input.keywords?.length ? input.keywords.map((word) => `#${word}`).join(' ') : '',
    input.tags?.length ? `[${input.tags.join(', ')}]` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/**
 * What a memory write from a reserved Bot may do. Its personal memories are bound to its own session
 * (the restriction every other Bot's search and get already honors); a shared team memory needs the
 * owner's approval of the exact text; a team Playbook is too long to approve and is refused. A sub-agent
 * below it saves nothing, since a record bound to its own session would be unreadable by the Bot.
 */
export async function reservedMemoryGate(
  args: { userId: string; conversationId: string; input: SaveInput },
  deps?: ShareDeps,
): Promise<{ refusal?: string; restrictedToSessionId?: string }> {
  const root = await reservedRootOf(args.conversationId)

  if (!root)
    // A project's Bot, and what it opened, keep a personal memory to themselves (MEP-1974).
    return args.input.scope === 'personal' && (await projectBotOfSession(args.conversationId))
      ? { restrictedToSessionId: args.conversationId }
      : {}
  if (root !== args.conversationId)
    return { refusal: 'Only the reserved Bot itself saves memories, not its helper jobs.' }
  if (args.input.supersedes && args.input.scope === 'team')
    return { refusal: 'A reserved Bot does not replace a shared memory.' }
  if (args.input.scope === 'personal') return { restrictedToSessionId: root }
  if (args.input.gene || !args.input.text)
    return {
      refusal: 'A reserved Bot shares a short team memory only; a Playbook cannot be approved.',
    }
  const bot = await agentConversations().findOne(
    { sessionId: root },
    { projection: { title: 1, userId: 1 } },
  )

  if (!bot) return { refusal: 'The reserved Bot could not be found, so its owner cannot be asked.' }
  const refusal = await askOwnerToShare(
    { userId: args.userId, sessionId: args.conversationId },
    { kind: 'memory', bot: bot.title, owner: bot.userId, text: sharedMemoryText(args.input) },
    deps,
  )

  return refusal ? { refusal } : {}
}
