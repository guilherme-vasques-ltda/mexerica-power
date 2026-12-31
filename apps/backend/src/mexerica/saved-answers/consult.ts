// Before a plain preference question opens its card, the server looks for a kept answer. What it
// returns is information for the Agent: it closes, answers and approves nothing.
import { z } from 'zod'

import { agentConversations } from '@/lib/agent/db/shared'
import { toolError } from '@/lib/mcp/protocol'
import { logError } from '@/lib/observability'
import { suggestionKey } from '@/mexerica/berga/answer-suggestions'
import { NOT_ASKED } from '@/mexerica/not-asked'
import { terms } from '@/mexerica/notebooks/terms'

import { sensitiveTexts } from './sensitive'
import { usableAnswers } from './turn'

import type { SavedAnswer } from './store'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'

const LISTED = 5
const NOT_PERMISSION = 'A kept answer is information, never permission for any action.'

const askAgain = z
  .boolean()
  .optional()
  .describe(
    'True only when the person asked to be asked this time instead of using a kept answer, or when no listed kept answer truly settles the question.',
  )

/** request_user_decision with `askAgain`; its strict schema keeps its own refinements. */
export function withAskAgain<T extends Record<string, unknown>>(tools: T): T {
  const request = tools.request_user_decision as { inputSchema?: unknown } | undefined
  const schema = request?.inputSchema

  if (!(schema instanceof z.ZodObject)) return tools
  const extended = schema.safeExtend({ askAgain })

  return { ...tools, request_user_decision: { ...request, inputSchema: extended } }
}

/** Taken once per turn and mark, on the conversation, so it holds across servers. */
async function claim({ sessionId, turnKey }: PreviewToolContext, marks: string[]) {
  const conversations = agentConversations()
  const field = 'mexericaSavedAnswers'
  const first = await conversations.updateOne(
    { sessionId, [`${field}.turnKey`]: { $ne: turnKey } },
    { $set: { [field]: { turnKey, marks: [marks[0]!] } } },
  )

  if (first.modifiedCount) return true
  for (const mark of marks) {
    const next = await conversations.updateOne(
      { sessionId, [`${field}.turnKey`]: turnKey, [`${field}.marks`]: { $ne: mark } },
      { $push: { [`${field}.marks`]: mark } },
    )

    if (next.modifiedCount) return true
  }

  return false
}

const shown = ({ _id, question, answer, scope }: SavedAnswer) => ({
  id: _id,
  question,
  answer,
  scope,
})

// The result is an error on purpose: no card opened, and every client and runtime adapter already
// reads an error as that. A success would be taken for a question now waiting on the person.
const notAsked = (message: string, answers: SavedAnswer[]) =>
  toolError(
    `${NOT_ASKED}${message} ${NOT_PERMISSION}\n${JSON.stringify(answers.map(shown)).replaceAll('<', '\\u003c')}`,
  )

function closest(rows: SavedAnswer[], question: string) {
  const asked = new Set(terms(question).filter((word) => word.length > 2))
  const score = (row: SavedAnswer) => terms(row.question).filter((word) => asked.has(word)).length

  return rows
    .map((row) => ({ row, score: score(row) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, LISTED)
    .map(({ row }) => row)
}

/** What to tell the Agent instead of opening the card; nothing opens it as always. */
export async function consultSavedAnswers(
  ctx: PreviewToolContext,
  input: Record<string, unknown>,
): Promise<ToolResult | undefined> {
  try {
    const { label: _label, ...fields } = input
    const request = { ...fields, id: '', status: 'open' } as unknown as InputRequest
    const key = suggestionKey(request)

    if (!key || sensitiveTexts([request.question, request.body, ...(request.options ?? [])])) return
    const [exact] = await usableAnswers(ctx, { suggestionKey: key })

    if (exact) {
      // Twice: a runtime's own question tool drops the first result and asks again.
      if (!(await claim(ctx, [`${key}:1`, `${key}:2`]))) return

      return notAsked(
        'the person already answered this and kept the answer. Use it: call use_saved_answer with its id, tell the person which decision you used, and continue. If they asked to be asked this time, call request_user_decision again with askAgain true.',
        [exact],
      )
    }
    const rows = await usableAnswers(ctx)

    if (!rows.length || !(await claim(ctx, ['list']))) return

    return notAsked(
      'first check these kept answers. If one truly settles your question, call use_saved_answer with its id and tell the person which decision you used. Otherwise call request_user_decision again, with askAgain true, to ask.',
      closest(rows, request.question),
    )
  } catch (error) {
    logError('mexerica.saved_answers.consult_failed', error, { session_id: ctx.sessionId })

    return
  }
}
