import { agentConversations } from '@/lib/agent/db/shared'

import { reservedRootOf } from './boundary'
import { askOwnerToShare } from './share'

import type { ShareDeps } from './share'

type SaveInput = { scope: 'personal' | 'team'; text?: string; gene?: unknown }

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

  if (!root) return {}
  if (root !== args.conversationId)
    return { refusal: 'Only the reserved Bot itself saves memories, not its sub-agents.' }
  if (args.input.scope === 'personal') return { restrictedToSessionId: root }
  if (args.input.gene || !args.input.text)
    return {
      refusal: 'A reserved Bot shares a short team memory only; a Playbook cannot be approved.',
    }
  const bot = await agentConversations().findOne({ sessionId: root }, { projection: { title: 1 } })
  const refusal = await askOwnerToShare(
    { userId: args.userId, sessionId: args.conversationId },
    { kind: 'memory', bot: bot?.title ?? 'Bot', text: args.input.text },
    deps,
  )

  return refusal ? { refusal } : {}
}
