// Renaming a conversation: when it needs no card, and its undo on record.
import { z } from 'zod'

import { agentConversations } from '@/lib/agent/db/shared'

import { isBergaSession } from '../berga/marker'

import { actorOf, mayActAlone, ranAlone } from './policy'
import { asksFirst, recorded } from './store'
import { tasksAsk } from './task-edit'

import type { AloneKind } from './kinds'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export const RENAME_TOOL = 'rename_conversation'

type Input = { title?: unknown; session_id?: unknown; only_if_unnamed?: unknown }
type Tool = { execute?: (input: never, options: never) => unknown }

const inputOf = (value: unknown) => (value && typeof value === 'object' ? (value as Input) : {})

/** Tools a person's "Always ask first", or a sync with Todoist, gives a card. A note or a contact becomes a suggestion instead. */
const CARD: Record<string, AloneKind> = {
  [RENAME_TOOL]: 'rename',
  personal_task_create: 'task',
  personal_task_update: 'task',
}

/** The person asked to decide it: Full Access does not skip this card. Naming a new task does. */
export async function renameAsks(
  sessionId: string,
  userId: string,
  tool: string | null,
  input: unknown,
): Promise<boolean> {
  const kind = tool ? CARD[tool] : undefined

  if (!kind || (kind === 'rename' && inputOf(input).only_if_unnamed === true)) return false
  const row = await agentConversations().findOne({ sessionId }, { projection: { teamId: 1 } })

  if (!row?.teamId) return false
  const scope = { teamId: row.teamId, userId }

  return kind === 'task' ? tasksAsk(scope) : asksFirst(scope, kind)
}

const plain = z
  .object({
    title: z.string().trim().min(1).max(120),
    session_id: z.string().min(1).max(128).optional(),
    label: z.string().max(200).optional(),
  })
  .strict()

export const plainRename = (input: unknown) => plain.safeParse(input).success

/** Berga never has Full Access, so its card for a rename is decided here. */
export async function bergaRenamesAlone(turn: {
  userId: string
  teamId: string
  sessionId: string
}): Promise<boolean> {
  if (!(await isBergaSession(turn.sessionId))) return false
  const { resolvePreviewToolContext } =
    await import('@/lib/claude-code-preview/preview-tool-context-resolve')

  return mayActAlone(
    await resolvePreviewToolContext({ ...turn, conversationOwnerUserId: turn.userId }),
    'rename',
  )
}

class Refused extends Error {}

async function renamed(
  ctx: PreviewToolContext,
  sessionId: string,
  title: string,
  run: () => Promise<Record<string, unknown>>,
) {
  const { teamId, userId } = ctx
  const target = await agentConversations().findOne(
    { sessionId, userId, teamId, avatar: { $exists: false } },
    { projection: { title: 1, titleManuallySet: 1 } },
  )

  if (!target?.title || target.title === title) return run()
  const from = target.title
  const changes = [{ field: 'title', from: from.slice(0, 200), to: title }]
  const alone = await ranAlone(ctx, 'rename')
  let result: Record<string, unknown> = {}

  try {
    const { actionId } = await recorded(
      await actorOf(ctx),
      {
        kind: 'rename',
        ...(alone ? { alone } : {}),
        title,
        changes,
        target: sessionId,
        before: { title: from, manual: target.titleManuallySet === true },
        after: title,
      },
      async () => {
        result = await run()
        if ('error' in result) throw new Refused()

        return null
      },
    )

    return actionId
      ? { ...result, acted: { id: actionId, teamId, kind: 'rename', title, changes } }
      : result
  } catch (error) {
    if (error instanceof Refused) return result
    throw error
  }
}

/** The session tools with the undo of a rename on record; a task naming itself keeps none. */
export function withRenameUndo<T extends Record<string, unknown>>(
  tools: T,
  ctx: PreviewToolContext,
): T {
  const tool = tools[RENAME_TOOL] as Tool | undefined
  const execute = tool?.execute

  if (!execute) return tools

  return {
    ...tools,
    [RENAME_TOOL]: {
      ...tool,
      execute: async (input: unknown, options: unknown) => {
        const { title, session_id: id, only_if_unnamed: naming } = inputOf(input)
        const run = async () =>
          (await execute(input as never, options as never)) as Record<string, unknown>

        return naming === true || typeof title !== 'string'
          ? run()
          : renamed(ctx, typeof id === 'string' ? id : ctx.sessionId, title.trim(), run)
      },
    },
  }
}
