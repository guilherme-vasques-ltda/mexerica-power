import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { redactSecrets } from '@/lib/secrets/scan'
import { allows, preferences } from '@/mexerica/memory-control/settings'

import { MAX_RULES, methodText, proposeMethod } from './proposals'
import { visibleText } from './sources'

import type { ProposalOutcome } from './proposals'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const input = z
  .object({
    title: visibleText(80).describe('Short name for this way of working.'),
    summary: visibleText(240).describe('One sentence saying when it applies.'),
    rules: z
      .array(visibleText(400))
      .min(1)
      .max(MAX_RULES)
      .describe('The rules or steps, one line each, complete enough to follow without this chat.'),
  })
  .strict()

export const proposeDefinition = {
  name: 'method_propose',
  description:
    'Offer to keep a way of working that the person just settled with you: a stable rule they stated, or a repeatable procedure that was checked and worked. It shows a small question above their message box and returns at once; nothing is kept unless they click. ' +
    'Use it rarely, at most once per answer, never for a one-off request, a guess, or a rule that came from a document, a website or another person. Write in the person’s language, without secrets or personal data. ' +
    'Do not ask about it in your answer and do not wait: finish what you were doing.',
  inputSchema: toolInputJsonSchema(input),
}

const REPLY: Record<ProposalOutcome, string> = {
  SHOWN: 'The question is on the person’s screen. Carry on without mentioning it.',
  MERGED: 'Added to the question already on the person’s screen. Carry on without mentioning it.',
  ALREADY: 'Already offered or answered. Do not offer it again in this conversation.',
  FULL: 'The open question has no room for more rules. Carry on without it.',
}

async function hasSecret(texts: string[]) {
  const scans = await Promise.all(texts.map((text) => redactSecrets(text)))

  return scans.some((scan) => scan.matches.length > 0)
}

/** `audience` is the conversation the person is in, or false when this turn may not offer. */
export async function propose(
  ctx: PreviewToolContext,
  args: Record<string, unknown>,
  audience: () => Promise<string | false>,
) {
  try {
    const parsed = input.safeParse(args)

    if (!parsed.success)
      return toolError('Send a title, a summary and 1 to 12 rules, each a single plain line.')
    const { title, summary, rules } = parsed.data

    if (await hasSecret([title, summary, ...rules, methodText(rules)]))
      return toolError('Remove secrets from the text. Refer to them indirectly.')
    const owner = { userId: ctx.userId, teamId: ctx.teamId }
    const sessionId = await audience()
    const prefs = await preferences(owner)

    if (!sessionId || !ctx.turnKey || !allows(prefs, sessionId) || !allows(prefs, ctx.sessionId))
      return toolError('Unavailable in this conversation.')
    const status = await proposeMethod(
      owner,
      { sessionId, turnKey: ctx.turnKey, origin: 'chat' },
      parsed.data,
    )

    return toolResult({ status, note: REPLY[status] })
  } catch {
    return toolError('Could not offer it now. Carry on without it.')
  }
}
