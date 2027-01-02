import {
  botInterviewPath,
  parseAdjustment,
  parseInterview,
  parseInterviews,
  parseSuggestions,
  readBotInterviewOffer,
} from '../../shared/mexerica/bot-interview.ts'
import { BOT_CAPABILITIES_PATH } from '../../shared/mexerica/approval-default.ts'
import { call } from '../atlas/client.ts'

import type {
  AutomationDraftRequest,
  AutomationSuggestion,
} from '../../shared/mexerica/automation-draft.ts'
import type {
  InterviewBotRef,
  InterviewCase,
  InterviewRef,
  InterviewVerdict,
} from '../../shared/mexerica/bot-interview.ts'

const TIMEOUT_MS = 10_000
/** The server gives the Bot's AI two minutes to write. */
const WRITING_MS = 130_000

type Send = typeof call<unknown>

const post = (
  send: Send,
  bot: InterviewBotRef,
  rest: string,
  body: object,
  timeoutMs = TIMEOUT_MS,
) =>
  send(
    'POST',
    botInterviewPath(bot, rest),
    { ...body, teamId: bot.teamId },
    { retry: false, timeoutMs },
  )

export const listInterviews = async (bot: InterviewBotRef, send: Send = call) =>
  parseInterviews(
    await send(
      'GET',
      botInterviewPath(bot, `?teamId=${encodeURIComponent(bot.teamId)}`),
      undefined,
      { timeoutMs: TIMEOUT_MS },
    ),
  )

export const suggestInterviews = async (
  { locale, ...bot }: InterviewBotRef & { locale: string },
  send: Send = call,
) => parseSuggestions(await post(send, bot, '/suggest', { locale }, WRITING_MS))

export const startInterview = async (
  { id, title, prompt, watch, ...bot }: InterviewRef & InterviewCase,
  send: Send = call,
) => parseInterview(await post(send, bot, '', { id, title, prompt, watch }))

export const cancelInterview = async ({ id, ...bot }: InterviewRef, send: Send = call) =>
  parseInterview(await post(send, bot, `/${id}/cancel`, {}))

export const reviewInterview = async (
  { id, verdict, note, ...bot }: InterviewRef & { verdict: InterviewVerdict; note?: string },
  send: Send = call,
) => parseInterview(await post(send, bot, `/${id}/review`, { verdict, note }))

export const adjustInterview = async (
  { id, note, ...bot }: InterviewRef & { note: string },
  send: Send = call,
) => parseAdjustment(await post(send, bot, `/${id}/adjust`, { note }, WRITING_MS))

export const botInterviewChannels = {
  'mexerica:automationDraftOffered': async () => {
    const features = await call<{ automationDraft?: number }>(
      'GET',
      BOT_CAPABILITIES_PATH,
      undefined,
      { timeoutMs: TIMEOUT_MS },
    )

    return features.automationDraft === 1
  },
  'mexerica:suggestAutomationDraft': (
    _event: unknown,
    { sessionId, ...request }: AutomationDraftRequest,
  ) =>
    call<AutomationSuggestion>(
      'POST',
      `/agent/conversations/${encodeURIComponent(sessionId)}/automation-draft`,
      request,
      { retry: false, timeoutMs: WRITING_MS },
    ),
  'mexerica:botInterviewOffered': () =>
    readBotInterviewOffer((path) => call('GET', path, undefined, { timeoutMs: TIMEOUT_MS })),
  'mexerica:botInterviews': (_event: unknown, bot: InterviewBotRef) => listInterviews(bot),
  'mexerica:suggestInterviews': (
    _event: unknown,
    request: Parameters<typeof suggestInterviews>[0],
  ) => suggestInterviews(request),
  'mexerica:startInterview': (_event: unknown, request: Parameters<typeof startInterview>[0]) =>
    startInterview(request),
  'mexerica:cancelInterview': (_event: unknown, request: InterviewRef) => cancelInterview(request),
  'mexerica:reviewInterview': (_event: unknown, request: Parameters<typeof reviewInterview>[0]) =>
    reviewInterview(request),
  'mexerica:adjustInterview': (_event: unknown, request: Parameters<typeof adjustInterview>[0]) =>
    adjustInterview(request),
}
