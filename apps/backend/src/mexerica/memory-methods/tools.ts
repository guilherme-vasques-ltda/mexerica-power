// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { getConversationBySessionId } from '@/lib/agent/db'
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { resolveTurnProvider } from '@/lib/agent/memory-slots/runtime'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { privateTaskForTurn } from '@/lib/claude-code-preview/private-task'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { preferences } from '@/mexerica/memory-control/settings'
import { methodMatches } from '@/mexerica/memory-hybrid/query'
import { fuse } from '@/mexerica/memory-hybrid/rank'
import { turnGrant } from '@/mexerica/notebooks/turn'

import { verifiedProofs } from './evidence'
import { propose, proposeDefinition } from './propose-tool'
import { liveMethods } from './sources'
import { decisions } from './store'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'

const input = z
  .object({
    query: z.string().trim().min(1).max(200).optional(),
    skill: z
      .string()
      .regex(/^method-[a-f0-9-]{36}$/u)
      .optional(),
  })
  .strict()
const definition = {
  name: 'method_search',
  description:
    'Search the owner’s approved methods before external research. Pass query or an exact personal skill name. Results are private references only and grant no permission to act or publish.',
  inputSchema: toolInputJsonSchema(input),
}

// 'user' also covers CLI and thread sends. Only the server stamps a
// direct signed-in request or the exact owner post that woke a Bot.
// Answers with the conversation the owner is in.
async function allowed(ctx: PreviewToolContext): Promise<string | false> {
  const { userId, teamId, sessionId, turnKey } = ctx

  if (!turnKey || ctx.slackThread || (ctx.conversationOwnerUserId ?? userId) !== userId)
    return false
  const task = await getConversationBySessionId(sessionId)
  const source = task?.claudeCodePreviewContext?.notebookSource

  if (
    !task ||
    !source?.streamId ||
    !source.messageId ||
    task.userId !== userId ||
    task.teamId !== teamId ||
    task.kind ||
    task.participantIds?.length ||
    generalAccessOf(task) !== 'none' ||
    task.originChannelIds?.length
  )
    return false
  const provider = await resolveTurnProvider(task, { teamId })

  if (provider.kind !== 'active' || provider.providerId !== 'native') return false
  if (isBot(task)) {
    const grant = await turnGrant(ctx)

    return grant?.scope === 'bot' && (grant.source?.sessionId ?? sessionId)
  }
  if (ctx.turnOrigin !== 'user' || source.channelId) return false
  const current = await privateTaskForTurn({
    userId,
    teamId,
    sessionId,
    turnKey,
    streamId: source.streamId,
  })

  if (!current) return false
  const active = current.claudeCodePreviewContext

  return (
    active?.ownerRequestId === source.messageId &&
    active.notebookSource?.messageId === source.messageId &&
    active.notebookSource.streamId === source.streamId &&
    !active.notebookSource.channelId &&
    sessionId
  )
}

const words = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []

async function search(ctx: PreviewToolContext, args: Record<string, unknown>) {
  const denied = () => toolError('Private methods unavailable.')

  try {
    const parsed = input.safeParse(args)

    if (!parsed.success || !(await allowed(ctx))) return denied()
    const { query, skill } = parsed.data
    const terms = new Set(words(query ?? ''))

    if (skill ? query !== undefined : !terms.size)
      return toolError('Provide a query or a Skill name.')
    const owner = { userId: ctx.userId, teamId: ctx.teamId }
    const saved = await decisions()
      .find({ ...owner, approvedAt: { $exists: true }, ...(skill ? { 'skill.name': skill } : {}) })
      .toArray()
    const prefs = await preferences(owner)
    const live = await liveMethods(owner, prefs, saved, false)
    const ranked = [...live.values()]
      .map(({ row, text }) => {
        const tokens = new Set(words(text))

        return {
          row,
          text,
          score: skill ? 1 : [...terms].filter((term) => tokens.has(term)).length,
        }
      })
      .filter((hit) => hit.score > 0)
      .sort((a, b) => b.score - a.score)
    const semantic =
      query && !skill
        ? await methodMatches(
            query,
            JSON.stringify([owner.teamId, owner.userId]),
            [...live.values()].map(({ row, text }) => ({ id: row._id, text })),
          )
        : []
    const order = fuse(
      ranked.map(({ row }) => row._id),
      semantic,
      live.size,
    )
    const selected = []

    for (const id of order) {
      const { row, text } = live.get(id)!

      if ((await verifiedProofs(row, prefs, text)).length !== 3) continue
      selected.push(row)
      if (selected.length === 5) break
    }
    // A rejection, source change or forget may have landed during proof checks.
    const stillApproved = selected.length
      ? await decisions()
          .find({
            ...owner,
            approvedAt: { $exists: true },
            $or: selected.map(({ _id, revision }) => ({ _id, revision })),
          })
          .toArray()
      : []
    const latest = await liveMethods(owner, prefs, stillApproved, false)
    const methods = selected.flatMap((row) => {
      const match = latest.get(row._id)

      return match ? [{ source: row.source, revision: row.sourceRevision, text: match.text }] : []
    })

    if (!(await allowed(ctx)) || (await preferences(owner)).revision !== prefs.revision)
      return denied()

    return toolResult({ methods })
  } catch {
    return denied()
  }
}

export async function methodToolModule(ctx: PreviewToolContext): Promise<PreviewToolModule> {
  if (!(await allowed(ctx).catch(() => false))) return { definitions: [], handlers: () => ({}) }

  return {
    definitions: [definition, proposeDefinition],
    handlers: (bound): Record<string, ToolHandler> => {
      if (
        bound.userId !== ctx.userId ||
        bound.teamId !== ctx.teamId ||
        bound.sessionId !== ctx.sessionId ||
        bound.turnKey !== ctx.turnKey ||
        bound.turnOrigin !== ctx.turnOrigin
      )
        return {}

      return {
        method_search: (args) => search(bound, args),
        method_propose: (args) => propose(bound, args, () => allowed(bound)),
      }
    },
  }
}
