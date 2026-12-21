// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations, agentMessages } from '@/lib/agent/db'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { agentTokenUsage } from '@/lib/agent/token-usage-db'
import { allows } from '@/mexerica/memory-control/settings'
import { ownedPrivateTask } from '@/mexerica/memory-control/tasks'

import type { Decision } from './store'
import type { Owner, Preferences } from '@/mexerica/memory-control/settings'

// The runtime records turn completion, the signed-in person attests that
// this exact method worked. Neither alone is proof. Count each task once.
const completion = ({ userId, teamId }: Owner) => ({
  userId,
  teamId,
  actorUserId: userId,
  turnSource: 'app',
  source: 'agent-runtime' as const,
  operation: 'agent.turn',
  kind: 'step_total' as const,
  triggerId: { $exists: false },
  finishReason: 'end_turn',
  'tokens.outputTokens': { $gt: 0 },
})

// A completion alone cannot show which procedure was tried. Require that
// the last human message preceding it contains the exact procedure. Keep
// that message local to this check, never in the response or proof.
async function trial(owner: Owner, sessionId: string, completedAt: Date) {
  const row = await agentMessages().findOne(
    { sessionId, userId: owner.userId, role: 'user', createdAt: { $lte: completedAt } },
    { sort: { createdAt: -1, index: -1 }, maxTimeMS: 500 },
  )

  if (
    !row ||
    row.metadata?.unattested ||
    row.metadata?.cliTokenId ||
    row.metadata?.sourceSessionId ||
    row.metadata?.sender?.onBehalfOf ||
    row.origin ||
    row.turnKind ||
    row.turnOrigin
  )
    return
  const meta = parseMessageMetadata(row.metadata)

  if (
    meta?.source !== 'nuphos' ||
    meta.sender.type !== 'user' ||
    meta.sender.id !== owner.userId ||
    meta.sender.onBehalfOf ||
    meta.cliTokenId ||
    meta.unattested ||
    meta.requestId ||
    meta.sourceSessionId ||
    meta.replyTo
  )
    return
  for (const part of row.parts) {
    const block = part as { type?: unknown; text?: unknown } | null

    if (block?.type === 'text' && typeof block.text === 'string')
      return block.text.replaceAll('\r\n', '\n')
  }
}

export function tried(request: string | undefined, method: string) {
  if (!request || !method.trim()) return false

  // Boundaries prevent a short method from matching a word inside unrelated prose.
  return `\n${request.trim()}\n`.includes(`\n${method.trim()}\n`)
}

export async function recentTasks(owner: Owner, prefs: Preferences) {
  if (prefs.paused) return []
  const rows = await agentTokenUsage()
    .find(completion(owner), { projection: { sessionId: 1, recordId: 1, createdAt: 1 } })
    .sort({ createdAt: -1 })
    .limit(100)
    .toArray()
  const unique = new Map<string, (typeof rows)[number]>()

  for (const row of rows) {
    if (allows(prefs, row.sessionId) && !unique.has(row.sessionId)) unique.set(row.sessionId, row)
  }
  const tasks = await agentConversations()
    .find(
      {
        userId: owner.userId,
        teamId: owner.teamId,
        sessionId: { $in: [...unique.keys()] },
        generalAccess: 'none',
        avatar: { $exists: false },
        kind: { $exists: false },
        botTopicOf: { $exists: false },
        archivedAt: { $exists: false },
      },
      { projection: { sessionId: 1, title: 1 } },
    )
    .sort({ lastActiveAt: -1 })
    .limit(20)
    .toArray()
  const verified = await Promise.all(
    tasks.map(async (task) => {
      const row = unique.get(task.sessionId)

      if (!row || !(await ownedPrivateTask(owner, task.sessionId))) return null

      return {
        request: await trial(owner, task.sessionId, row.createdAt),
        id: task.sessionId,
        title: task.title,
        completedAt: row.createdAt.toISOString(),
        recordId: row.recordId,
      }
    }),
  )

  return verified.filter((task) => task !== null)
}

export async function verifiedProofs(row: Decision, prefs: Preferences, text: string) {
  if (prefs.paused || !row.proofs.length) return []
  const entries = await agentTokenUsage()
    .find(
      {
        ...completion(row),
        recordId: { $in: row.proofs.map((p) => p.recordId) },
        ...(row.rejectedAt ? { createdAt: { $gt: row.rejectedAt } } : {}),
      },
      { projection: { sessionId: 1, recordId: 1, createdAt: 1 } },
    )
    .toArray()
  const checked = await Promise.all(
    row.proofs.map(async (proof) => {
      const entry = entries.find(
        (e) => e.recordId === proof.recordId && e.sessionId === proof.taskId,
      )

      if (
        !entry ||
        !allows(prefs, proof.taskId) ||
        !(await ownedPrivateTask(row, proof.taskId)) ||
        !tried(await trial(row, proof.taskId, entry.createdAt), text)
      )
        return null

      return proof
    }),
  )

  return checked.filter((p) => p !== null)
}
