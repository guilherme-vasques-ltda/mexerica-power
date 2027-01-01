import { BOT_CAPABILITIES_PATH } from './approval-default.ts'

import type { AutomationDraftRequest, AutomationSuggestion } from './automation-draft.ts'

const STATUSES = ['running', 'answered', 'failed', 'cancelled'] as const
const FAILURES = ['unsupported', 'offline', 'sign_in', 'timeout', 'no_answer'] as const

export type InterviewCase = { title: string; prompt: string; watch: string }
export type InterviewStatus = (typeof STATUSES)[number]
export type InterviewFailure = (typeof FAILURES)[number]
export type InterviewVerdict = 'passed' | 'improve'
export type Interview = InterviewCase & {
  id: string
  status: InterviewStatus
  answer?: string
  failure?: InterviewFailure
  verdict?: InterviewVerdict
  note?: string
  /** False once the Bot's instructions are no longer the ones that answered. */
  current: boolean
}
export type InterviewList = {
  /** False when this Bot's AI has no session without tools. */
  supported: boolean
  items: Interview[]
}
export type InterviewBotRef = { teamId: string; sessionId: string }
export type InterviewRef = InterviewBotRef & { id: string }
export type InterviewAdjustment = { instructions: string; proposed: string }

export type BotInterviewWindowApi = {
  mexericaAutomationDraftOffered(): Promise<boolean>
  mexericaSuggestAutomationDraft(request: AutomationDraftRequest): Promise<AutomationSuggestion>
  mexericaBotInterviewOffered(): Promise<boolean>
  mexericaBotInterviews(bot: InterviewBotRef): Promise<InterviewList>
  mexericaSuggestInterviews(request: InterviewBotRef & { locale: string }): Promise<InterviewCase[]>
  /** `id` names the request: sending it again never runs the case twice. */
  mexericaStartInterview(request: InterviewRef & InterviewCase): Promise<Interview>
  mexericaCancelInterview(request: InterviewRef): Promise<Interview>
  mexericaReviewInterview(
    request: InterviewRef & { verdict: InterviewVerdict; note?: string },
  ): Promise<Interview>
  mexericaAdjustInterview(request: InterviewRef & { note: string }): Promise<InterviewAdjustment>
}

export const INTERVIEW_TEXT_MAX = 4000

export const botInterviewPath = ({ sessionId }: InterviewBotRef, rest = '') =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/interviews${rest}`

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** Only `botInterview: 1` counts: with an older server nothing is offered. */
export async function readBotInterviewOffer(read: (path: string) => Promise<unknown>) {
  const features = await read(BOT_CAPABILITIES_PATH).catch(() => null)

  return isObject(features) && features.botInterview === 1
}

function parseCase(value: unknown): InterviewCase | null {
  if (!isObject(value)) return null
  const { title, prompt, watch } = value

  if (typeof title !== 'string' || typeof prompt !== 'string') return null

  return { title, prompt, watch: typeof watch === 'string' ? watch : '' }
}

function parseItem(value: unknown): Interview | null {
  const tried = parseCase(value)

  if (!tried || !isObject(value) || typeof value.id !== 'string') return null
  const status = STATUSES.find((known) => known === value.status)
  const failure = FAILURES.find((known) => known === value.failure)
  const { verdict } = value

  if (!status) return null

  return {
    ...tried,
    id: value.id,
    status,
    current: value.current === true,
    ...(typeof value.answer === 'string' ? { answer: value.answer } : {}),
    ...(failure ? { failure } : {}),
    ...(verdict === 'passed' || verdict === 'improve' ? { verdict } : {}),
    ...(typeof value.note === 'string' ? { note: value.note } : {}),
  }
}

/** An answer this app cannot read is an error, never an empty list. */
export function parseInterviews(value: unknown): InterviewList {
  if (!isObject(value) || !Array.isArray(value.items)) throw new Error('Unreadable interviews')

  return {
    supported: value.supported === true,
    items: value.items.flatMap((item) => parseItem(item) ?? []),
  }
}

export function parseInterview(value: unknown): Interview {
  const item = isObject(value) ? parseItem(value.item) : null

  if (!item) throw new Error('Unreadable interview')

  return item
}

export function parseSuggestions(value: unknown): InterviewCase[] {
  if (!isObject(value) || !Array.isArray(value.items)) throw new Error('Unreadable suggestions')

  return value.items.flatMap((item) => parseCase(item) ?? [])
}

export function parseAdjustment(value: unknown): InterviewAdjustment {
  if (
    !isObject(value) ||
    typeof value.instructions !== 'string' ||
    typeof value.proposed !== 'string'
  )
    throw new Error('Unreadable adjustment')

  return { instructions: value.instructions, proposed: value.proposed }
}
