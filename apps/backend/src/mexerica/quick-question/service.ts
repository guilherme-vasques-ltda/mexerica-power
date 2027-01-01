// One answer from the person's own AI, with no Agent, no tools and no history. Web research runs only
// when they turn it on, and only after the AI's session proved it has no tools. Nothing is stored.
import { resolveLocalRuntimeEndpoint } from '@/lib/claude-code-preview/local-runtime-catalog'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logEvent } from '@/lib/observability'
import { redactSecrets } from '@/lib/secrets/scan'
import { listOwnKeyRuntimes } from '@/mexerica/next-prompt/replies/pi-keys'
import { ownAiAnswerLater } from '@/mexerica/own-ai-answer'
import { researchRunDeps } from '@/mexerica/research/wiring'
import { withoutSecrets } from '@/mexerica/secret-values'
import { claimOnce, reserveKeyCheck } from '@/mexerica/voice/key-store'

import { quickQuestionCatalog } from './catalog'
import { QUICK_QUESTION_SYSTEM, quickQuestionPrompt } from './prompt'
import {
  continueReading,
  QUERY_CHARS,
  quickQuestionBot,
  researchOffer,
  researchQuestion,
} from './research'

import type {
  QuickQuestionAnswer,
  QuickQuestionContinuation,
  QuickQuestionContinueRequest,
  QuickQuestionOffer,
  QuickQuestionRequest,
} from './contract'
import type { ToollessQuestion } from '@/mexerica/own-ai-answer'

const TRIES_PER_MINUTE = 6
/** As long as research keeps a question's own counter. */
const ID_KEPT_MS = 7 * 24 * 60 * 60 * 1000

export const QUICK_ANSWER_CHARS = 8000
/** Research and answer together, below the 100 s a proxy in front of the server waits. */
const TIMEOUT_MS = 85_000

type Question = ToollessQuestion<() => Promise<string>>

const connect: NonNullable<Parameters<typeof ownAiAnswerLater>[1]> = (endpoint) =>
  OpenAbAcpClient.connect({ ...endpoint, callTimeoutMs: 15_000, promptTimeoutMs: TIMEOUT_MS })

/** What the service runs on; tests replace the computer, the AI and the research service. */
export const quickQuestionDeps = {
  member: (userId: string, teamId: string): Promise<unknown> => getTeamMembership(userId, teamId),
  runtimes: listOwnKeyRuntimes,
  endpoint: resolveLocalRuntimeEndpoint,
  mayTry: (userId: string) => reserveKeyCheck(`quick-question:${userId}`, TRIES_PER_MINUTE, 60_000),
  /** Each question id is answered once, so a repeat never pays again. */
  claim: (userId: string, id: string) =>
    claimOnce(`quick-question-id:${userId}:${id.toLowerCase()}`, ID_KEPT_MS),
  research: researchRunDeps,
  answer: (question: Question) => ownAiAnswerLater(question, connect),
  timeoutMs: TIMEOUT_MS,
}
export type QuickQuestionDeps = typeof quickQuestionDeps

type Person = { userId: string; teamId: string }

const notFound = () => new AppError(404, 'not_found', 'Not found')
const unavailable = () =>
  new AppError(409, 'quick_question_unavailable', 'This AI is not available now')
const unsupported = () =>
  new AppError(409, 'quick_question_unsupported', 'This AI cannot answer a quick question')
const failed = () =>
  new AppError(502, 'quick_question_failed', 'The question could not be answered')

async function stillMember({ userId, teamId }: Person, deps: QuickQuestionDeps) {
  if (!(await deps.member(userId, teamId))) throw notFound()
}

async function catalogOf({ userId, teamId }: Person, deps: QuickQuestionDeps) {
  return quickQuestionCatalog(await deps.runtimes(teamId, userId), userId)
}

export async function quickQuestionOffer(
  person: Person,
  deps: QuickQuestionDeps = quickQuestionDeps,
): Promise<QuickQuestionOffer> {
  await stillMember(person, deps)
  const { ai, usable } = await catalogOf(person, deps)
  const bot = quickQuestionBot(person.userId, person.teamId)

  return {
    version: 1,
    ai,
    connections: usable.map(({ connection }) => connection),
    research: await researchOffer(deps.research(), bot),
  }
}

export async function continueQuickQuestion(
  userId: string,
  { teamId, ...read }: QuickQuestionContinueRequest,
  deps: QuickQuestionDeps = quickQuestionDeps,
): Promise<QuickQuestionContinuation> {
  await stillMember({ userId, teamId }, deps)
  const bot = quickQuestionBot(userId, teamId)
  const { text = '', next, reading } = await continueReading(deps.research(), bot, read)

  return { version: 1, text, ...(next && { next }), reading }
}

/** The connection asked for, when it is still one of the person's own, with the model to use. */
async function target(person: Person, request: QuickQuestionRequest, deps: QuickQuestionDeps) {
  const { usable } = await catalogOf(person, deps)
  const found = usable.find(({ connection }) => connection.runtimeId === request.runtimeId)

  if (!found) throw unavailable()
  const { models } = found.connection
  const model = request.model ?? models[0]

  if (model !== undefined && !models.includes(model)) throw unavailable()
  const endpoint = await deps
    .endpoint(person.teamId, request.runtimeId, person.userId, 'transport')
    .catch((error: unknown) => {
      if (error instanceof AppError && error.status < 500) throw unavailable()
      throw error
    })

  return { provider: found.instance.provider, endpoint, model }
}

const searchQuery = (question: string, previous?: string) => {
  const current = question.slice(0, QUERY_CHARS)
  const room = QUERY_CHARS - current.length - 1

  return previous && room > 0 ? `${previous.slice(0, room)} ${current}` : current
}

const researchState = (partial?: boolean) => {
  if (partial === undefined) return 'off'

  return partial ? 'partial' : 'done'
}

export async function answerQuickQuestion(
  userId: string,
  request: QuickQuestionRequest,
  requestSignal: AbortSignal,
  deps: QuickQuestionDeps = quickQuestionDeps,
): Promise<QuickQuestionAnswer> {
  const person = { userId, teamId: request.teamId }

  await stillMember(person, deps)
  if (!(await deps.mayTry(userId)))
    throw new AppError(429, 'quick_question_busy', 'Too many questions. Try again in a minute')
  if (!(await deps.claim(userId, request.id)))
    throw new AppError(409, 'quick_question_repeated', 'This question was already asked')
  const { provider, endpoint, model } = await target(person, request, deps)
  const asked = (await withoutSecrets({
    question: request.question,
    locale: request.locale,
    previous: request.previous,
  })) as Pick<QuickQuestionRequest, 'question' | 'locale' | 'previous'>
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(deps.timeoutMs)])
  const bot = quickQuestionBot(userId, request.teamId)
  let found: Awaited<ReturnType<typeof researchQuestion>> | undefined
  /** Whether the AI got as far as a session proved to have no tools. */
  let proven = false
  let refused: AppError | undefined
  const text = async () => {
    proven = true
    try {
      if (request.search) {
        const query = searchQuery(asked.question, asked.previous?.question)

        found = await researchQuestion(deps.research(), bot, { id: request.id, query }, signal)
      }
      await stillMember(person, deps)
    } catch (error) {
      if (error instanceof AppError) refused = error
      throw error
    }

    return quickQuestionPrompt(asked, found?.sources)
  }
  const result = await deps
    .answer({
      provider,
      endpoint,
      model,
      system: QUICK_QUESTION_SYSTEM,
      text,
      scope: { teamId: request.teamId, sessionId: bot.sessionId },
      maxChars: QUICK_ANSWER_CHARS,
      timeoutMs: deps.timeoutMs,
      signal,
    })
    .catch((error: unknown) => {
      if (refused) throw refused
      // Only the kind of error: its message may quote the question.
      logEvent('info', 'mexerica.quick_question.failed', {
        error: error instanceof Error ? error.name : 'unknown',
      })
      throw failed()
    })

  await stillMember(person, deps)
  // Out of time or cancelled says nothing about what the AI can do.
  if (signal.aborted) throw failed()
  if (!proven) throw unsupported()
  if (!result) throw failed()

  return {
    version: 1,
    id: request.id,
    text: (await redactSecrets(result)).redacted,
    ...(found && { service: found.service }),
    research: researchState(found?.partial),
    sources: found?.sources.map(({ text: _, ...source }) => source) ?? [],
  }
}
