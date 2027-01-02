// The yes a person gives when the AI itself asks about a call of My tasks, kept until that call arrives.
import { agentConversations } from '@/lib/agent/db/shared'

import { hashed } from '../payment-card/mark'

import { PERSONAL_AREA_TOOLS, WRITES } from './schema'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

/** A yes to one call of My tasks, kept until that call arrives. It holds none of what the call says. */
export type TaskYes = {
  /** The request it answered: two equal calls have one each. */
  id: string
  turnKey: string
  tool: string
  call: string
  /** The person chose "always": it holds for this tool, in this conversation, on this computer. */
  always?: { runtimeId: string }
}

const MAX_KEPT = 20

export const isTaskTool = (tool: string | null): tool is keyof typeof PERSONAL_AREA_TOOLS =>
  tool !== null && (PERSONAL_AREA_TOOLS as Record<string, string>)[tool] === 'tasks'

export const writesTask = (tool: string | null): boolean => isTaskTool(tool) && WRITES.has(tool)

/** Keeps the yes the AI is about to be told of, for the call it will then make. */
export async function keepTaskYes(
  { sessionId, turnKey }: { sessionId: string; turnKey: string },
  { id, name, input }: { id: string; name: string | null; input: unknown },
  always?: TaskYes['always'],
): Promise<void> {
  if (!isTaskTool(name)) return
  const yes: TaskYes = {
    id,
    turnKey,
    tool: name,
    call: hashed(sessionId, input),
    ...(always ? { always } : {}),
  }

  await agentConversations().updateOne(
    { sessionId },
    { $push: { mexericaTaskYeses: { $each: [yes], $slice: -MAX_KEPT } } },
  )
}

/** Uses up the yes to this exact call or, where `standing`, finds the one that always holds. */
export async function saidYes(
  { sessionId, turnKey, runtimeId }: PreviewToolContext,
  tool: string,
  input: unknown,
  standing: boolean,
): Promise<boolean> {
  const row = await agentConversations().findOne(
    { sessionId },
    { projection: { mexericaTaskYeses: 1 } },
  )
  const yeses = (row?.mexericaTaskYeses ?? []).filter((yes) => yes.tool === tool)

  if (standing && yeses.some((yes) => yes.always && yes.always.runtimeId === runtimeId)) return true
  const call = hashed(sessionId, input)

  for (const { id } of yeses.filter((yes) => yes.turnKey === turnKey && yes.call === call)) {
    const { modifiedCount } = await agentConversations().updateOne(
      { sessionId, mexericaTaskYeses: { $elemMatch: { id, turnKey, tool, call } } },
      { $pull: { mexericaTaskYeses: { id, turnKey, tool, call } } },
    )

    if (modifiedCount > 0) return true
  }

  return false
}
