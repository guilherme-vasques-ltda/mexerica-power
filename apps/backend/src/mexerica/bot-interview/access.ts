// Who reaches what a Bot's own AI is asked for outside a chat, and what a day of it allows.
import { createMiddleware } from 'hono/factory'

import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { isBerga } from '../berga/marker'
import { keyCheckLeft, reserveKeyCheck } from '../voice/key-store'

import { canInterview } from './ask'

import type { InterviewBot } from './ask'
import type { InterviewFailure } from './store'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: AuthVariables }

/** The most a person's own AI is asked for interviews in a day (UTC). */
export const INTERVIEWS_PER_DAY = 100
const DAY_MS = 24 * 60 * 60 * 1000
const bucket = (userId: string) => `bot-interview:${userId}`

/** Only a person signed in to the app, never a token or an agent; nothing is cached. */
export const appSessionOnly = (message: string) =>
  createMiddleware<Env>(async (c, next) => {
    if (
      !c.get('sessionId') ||
      c.get('cliToken') ||
      c.get('agentRun') ||
      c.get('previewConversationOwnerUserId')
    )
      throw new AppError(403, 'session_required', message)
    c.header('Cache-Control', 'no-store')
    await next()
  })

/** The Bot the path names, for its owner in the team the request names. */
export async function ownInterviewBot(
  c: Context<Env>,
  teamOf: (c: Context<Env>, bodyTeamId?: string) => Promise<string | undefined>,
  bodyTeamId?: string,
): Promise<InterviewBot> {
  const userId = c.get('userId')
  const team = await teamOf(c, bodyTeamId)
  const bot = await getReadableConversation(c.req.param('sessionId') ?? '', userId, team)

  if (
    !team ||
    !bot?.avatar ||
    bot.teamId !== team ||
    bot.userId !== userId ||
    bot.botTopicOf ||
    isBerga(bot)
  )
    throw new AppError(404, 'not_found', 'Bot not found')

  return { ...bot, teamId: team }
}

const FAILED: Record<InterviewFailure, string> = {
  unsupported: "This Bot's AI cannot answer without tools, or its computer needs an update.",
  offline: 'The computer that runs this Bot is offline.',
  sign_in: "Sign in to this Bot's AI again.",
  timeout: 'The AI took too long.',
  no_answer: 'The AI gave no usable answer.',
}

export const interviewFailed = (failure: InterviewFailure) =>
  new AppError(409, `interview_${failure}`, FAILED[failure])

const overLimit = () =>
  new AppError(429, 'interview_limit', 'Too many tests today. Try again tomorrow.')

/** One call of the day's budget; false once it is spent. */
export const reserveInterview = (userId: string) =>
  reserveKeyCheck(bucket(userId), INTERVIEWS_PER_DAY, DAY_MS)

/** Whether the day still has this many calls, without using any. */
export const interviewsLeft = (userId: string, calls: number) =>
  keyCheckLeft(bucket(userId), INTERVIEWS_PER_DAY - calls + 1, DAY_MS)

/** Refuses, without using any of the budget, what could not make a single call. */
export async function assertCanSpend(bot: InterviewBot) {
  if (!canInterview(bot)) throw interviewFailed('unsupported')
  if (!(await interviewsLeft(bot.userId, 1))) throw overLimit()
}

export async function spendInterview(bot: InterviewBot) {
  if (!canInterview(bot)) throw interviewFailed('unsupported')
  if (!(await reserveInterview(bot.userId))) throw overLimit()
}
