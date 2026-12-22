// One-time checks (MEP-1554): the Bot's only way in is a proposal. Nothing is scheduled or read until
// the person who owns the conversation accepts it in the app.
import { z } from 'zod'

import { config } from '@/config'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { AppError } from '@/lib/errors'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { MAX_GATE_EXPECT_BODY_LENGTH, MAX_GATE_URL_LENGTH } from '../types'

import { MAX_LABEL } from './policy'
import { createCheck } from './service'

import type { PreviewToolModule } from '@/lib/claude-code-preview/preview-tool-context'

export const PROPOSE_CHECK_TOOL = 'one_time_check_propose'

const schema = z
  .object({
    label: z.string().min(1).max(MAX_LABEL).describe('What it checks, in the person’s language.'),
    url: z.string().min(1).max(MAX_GATE_URL_LENGTH).describe('Public https address, no secrets.'),
    at: z.string().max(40).describe('ISO time with Z or an offset, up to 90 days ahead.'),
    method: z.enum(['GET', 'HEAD']).optional(),
    expectStatus: z.number().int().min(100).max(599).optional(),
    expectBodyContains: z.string().min(1).max(MAX_GATE_EXPECT_BODY_LENGTH).optional(),
  })
  .strict()

const definitions = [
  {
    name: PROPOSE_CHECK_TOOL,
    description:
      'Propose one read-only check of a public https page or API, to run once at a set time without waking you: the server makes a single GET or HEAD and writes the result in this conversation. ' +
      'Use it for "look at this address tomorrow and tell me"; use loop_schedule when you must think about the result. It sends no login, header or body and follows no redirect. ' +
      'It only runs after the person accepts it in Automation calendar, One-time checks: tell them that in one line, and never say it is scheduled before they do.',
    inputSchema: toolInputJsonSchema(schema),
  },
] as const

export function oneTimeCheckToolModule(
  enabled = config.mexericaScheduledChecks,
): PreviewToolModule {
  if (!enabled) return { definitions: [], handlers: () => ({}) }

  return {
    definitions,
    handlers: (ctx) => ({
      [PROPOSE_CHECK_TOOL]: async (args) => {
        const data = schema.safeParse(args)

        if (!data.success) return toolError('Invalid arguments. Check the tool definition.')
        const { label, at, ...http } = data.data

        try {
          const row = await createCheck({
            userId: ctx.conversationOwnerUserId ?? ctx.userId,
            teamId: ctx.teamId,
            sessionId: ctx.sessionId,
            agentCaller: true,
            request: { label, dueAt: at, check: { kind: 'http', ...http } },
          })

          return toolResult({
            checkId: row._id.toHexString(),
            status: 'waiting_for_the_person',
            dueAt: row.dueAt.toISOString(),
          })
        } catch (error) {
          if (error instanceof AppError) return toolError(error.message)
          throw error
        }
      },
    }),
  }
}
