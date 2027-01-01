// The web research of one quick question, on the person's own service and key: one search and at most
// two page reads. What a page or the AI says never changes how many calls go out or where.
import { AppError } from '@/lib/errors'
import { accessPin, matchesAccess, researchAccess } from '@/mexerica/research/research-access'
import { runResearch } from '@/mexerica/research/run'
import { RESEARCH_SERVICE_NAMES } from '@/mexerica/research/services'

import type { QuickQuestionSource } from './contract'
import type { StorageBot } from '@/mexerica/bot-storage/bots'
import type { ResearchAnswer, ResearchRefusal, ResearchRunDeps } from '@/mexerica/research/run'

const RESULTS = 5
const READS = 2

export const CALLS_PER_QUESTION = 1 + READS
export const QUERY_CHARS = 500

/** Stands where an Agent's id would: its limits and usage rows are the person's alone. */
export const quickQuestionBot = (userId: string, teamId: string): StorageBot => ({
  teamId,
  userId,
  sessionId: `quick-question:${userId}`,
})

/** The person asked with the switch on, so this id may use the service in use. Nothing is saved. */
function allowing(deps: ResearchRunDeps, bot: StorageBot): ResearchRunDeps {
  return {
    ...deps,
    choices: {
      read: async (userId) => {
        const choice = await deps.choices.read(userId)

        if (userId !== bot.userId || !choice.active) return choice

        return { ...choice, bots: { ...choice.bots, [choice.active]: [bot.sessionId] } }
      },
    },
  }
}

export async function researchOffer(deps: ResearchRunDeps, bot: StorageBot) {
  const { enabled, callsPerTurn, callsPerDay } = deps.settings()
  const limits = { callsPerQuestion: Math.min(CALLS_PER_QUESTION, callsPerTurn), callsPerDay }

  if (!enabled) return { service: null, ready: false, problem: 'research_off', ...limits }
  const { active } = await deps.choices.read(bot.userId)
  const access = await researchAccess(allowing(deps, bot), bot)

  return {
    service: active ? RESEARCH_SERVICE_NAMES[active] : null,
    ready: typeof access !== 'string',
    ...(typeof access === 'string' && { problem: access }),
    ...limits,
  }
}

const refusal = (code: ResearchRefusal, message: string) =>
  new AppError(code.endsWith('_limit') || code === 'research_limited' ? 429 : 409, code, message)

/** Gives up waiting once the question is cancelled or out of time. */
function until<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      reject(new DOMException('The question is over', 'AbortError'))
    }

    if (signal.aborted) {
      stop()

      return
    }
    signal.addEventListener('abort', stop, { once: true })
    void work.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', stop)
    })
  })
}

export type ReadSource = QuickQuestionSource & { text: string }

function readingOf(page: ResearchAnswer): Pick<ReadSource, 'reading' | 'next'> & { text?: string } {
  if (!page.text) return { reading: 'found' }

  const cut = page.truncated || page.next || page.pdfLimit

  return {
    reading: cut ? 'partial' : 'consulted',
    text: page.text,
    ...(page.next && { next: page.next.continuation }),
  }
}

/** The next part of a page one of this person's questions already read and paid for. */
export async function continueReading(
  base: ResearchRunDeps,
  bot: StorageBot,
  read: { id: string; url: string; continuation: string },
) {
  const turn = { sessionId: bot.sessionId, turnKey: read.id }
  const outcome = await runResearch(allowing(base, bot), bot, turn, {
    kind: 'read',
    url: read.url,
    continuation: read.continuation,
  })

  if (!outcome.ok) throw refusal(outcome.code, outcome.message)

  return readingOf(outcome.answer)
}

export async function researchQuestion(
  base: ResearchRunDeps,
  bot: StorageBot,
  question: { id: string; query: string },
  signal: AbortSignal,
) {
  const deps = allowing(
    {
      ...base,
      // Nothing leaves once the question is over, even from a call already being prepared.
      http: (request) =>
        signal.aborted
          ? Promise.resolve({
              ok: false,
              code: 'websearch_timeout',
              reason: 'The question is over',
              sentNetworkRequest: false,
            })
          : base.http(request),
    },
    bot,
  )
  const turn = { sessionId: bot.sessionId, turnKey: question.id }
  const access = await until(researchAccess(deps, bot), signal)

  if (typeof access === 'string') throw refusal(access, 'Web research is not available')
  const pin = accessPin(access)
  const search = await until(
    runResearch(deps, bot, turn, { kind: 'search', query: question.query, count: RESULTS }),
    signal,
  )

  if (!search.ok) throw refusal(search.code, search.message)
  const sources: ReadSource[] = search.answer.sources.map((source, index) => ({
    id: index + 1,
    title: source.title,
    url: source.url,
    domain: source.domain,
    ...(source.date && { date: source.date }),
    reading: 'found',
    text: source.snippet ?? '',
  }))
  let failed = false

  for (const source of sources.slice(0, READS)) {
    const now = await until(researchAccess(deps, bot), signal)

    // A key removed or replaced, or another service: no further call of this question goes out.
    if (typeof now === 'string' || !matchesAccess(now, pin)) {
      failed = true
      break
    }
    const page = await until(
      runResearch(deps, bot, turn, { kind: 'read', url: source.url }),
      signal,
    )

    if (page.ok) Object.assign(source, readingOf(page.answer))
    else failed = true
  }

  return { service: search.answer.service, sources, partial: failed }
}
