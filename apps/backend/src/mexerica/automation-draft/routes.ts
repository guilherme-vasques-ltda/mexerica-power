// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { config } from '@/config'
import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { findEmbeddedSecret } from '@/lib/secrets/scan'
import { zv } from '@/lib/validate'

import { askInterview, canInterview } from '../bot-interview/ask'
import { reserveKeyCheck } from '../voice/key-store'

import { automationDraftFromAnswer } from './suggestion'

import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: AuthVariables }
const text = (max: number) => z.string().trim().min(1).max(max)
const body = zv(
  'json',
  z
    .object({
      teamId: text(100),
      goal: text(2400),
      locale: text(35),
      zone: text(100),
      expression: z.string().max(250),
    })
    .strict(),
)

const system = `Help a user draft a scheduled automation. Return only a JSON object with optional keys:
name (up to 100 characters), instructions (plain text up to 4000 characters), hour (0-23) and minute
(0-59) together when the user asks for a new time, and days (unique numbers) when the user specifies
a weekly schedule. Encode days as Sunday = 0, Monday = 1, Tuesday = 2, Wednesday = 3, Thursday = 4,
Friday = 5, Saturday = 6. Omit a field when unknown. Use the requested language.
Use the weekdays in the user's goal when specified, even if the current schedule differs. Offer
changes only when the user's goal asks for them. Write any
condition as part of the instructions, for example: "Check for overdue orders. Notify me only if any
are overdue." A condition does not change the schedule. Never choose a destination or act on the draft.`

const appSession = createMiddleware<Env>(async (c, next) => {
  if (!config.mexericaAutomationDraft) throw new AppError(404, 'not_found', 'Not found')
  if (
    !c.get('sessionId') ||
    c.get('cliToken') ||
    c.get('agentRun') ||
    c.get('previewConversationOwnerUserId')
  )
    throw new AppError(403, 'session_required', 'Sign in to draft an automation')
  await next()
})

export function createAutomationDraftRoutes(
  teamOf: (c: Context<Env>, team: string) => Promise<string | undefined>,
  ask = askInterview,
) {
  return new Hono<Env>().post(
    '/conversations/:sessionId/automation-draft',
    appSession,
    body,
    async (c) => {
      const { teamId, ...request } = c.req.valid('json')
      const team = await teamOf(c, teamId)
      const userId = c.get('userId')
      const conversation =
        team && (await getReadableConversation(c.req.param('sessionId'), userId, team))

      if (
        !team ||
        !conversation ||
        conversation.teamId !== team ||
        conversation.userId !== userId ||
        conversation.archivedAt
      )
        throw new AppError(404, 'not_found', 'Conversation not found')
      if (!canInterview(conversation))
        throw new AppError(409, 'unsupported', 'This AI cannot draft without tools')
      if (await findEmbeddedSecret(request.goal))
        throw new AppError(422, 'secret_not_allowed', 'Use instructions without keys or passwords')
      if (!(await reserveKeyCheck(`automation-draft:${userId}`, 30, 86_400_000)))
        throw new AppError(429, 'draft_limit', 'Too many suggestions today. Try again tomorrow.')
      const result = await ask(
        { ...conversation, teamId: team },
        {
          system,
          text: JSON.stringify(request),
        },
        c.req.raw.signal,
      )
      const suggestion = 'answer' in result && automationDraftFromAnswer(result.answer, request)

      if (!suggestion)
        throw new AppError(409, 'no_suggestion', 'The AI did not return a usable suggestion')
      if (await findEmbeddedSecret(`${suggestion.name ?? ''}\n${suggestion.instructions ?? ''}`))
        throw new AppError(422, 'secret_not_allowed', 'The suggestion contained a key or password')
      c.header('Cache-Control', 'no-store')

      return c.json(suggestion)
    },
  )
}
