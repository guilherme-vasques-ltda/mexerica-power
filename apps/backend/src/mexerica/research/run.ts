// One research call of a Bot: everything that allows it is read again, one call of the turn and of
// the day is taken, and only the service in use is called. Whatever fails, nothing else is tried.
import { randomUUID } from 'node:crypto'

import { redactSecretsSync } from '@/lib/secrets/scan'
import {
  sanitizeFetchedPage,
  sanitizeSearchItems,
  WEB_OUTSIDE_WARNING,
} from '@/mexerica/websearch/sanitize'

import { publicSource, RESEARCH_ADAPTERS, RESEARCH_SERVICE_NAMES } from './services'

import type { ResearchPage, ResearchRequest, ResearchSearch, ResearchService } from './services'
import type { ResearchChoiceStore, ResearchTurn, ResearchUsageStore } from './store'
import type { MexericaResearchSettings } from '@/config/mexerica-research'
import type { StorageBot } from '@/mexerica/bot-storage/bots'
import type { meterWebSearch } from '@/mexerica/metering/sources'
import type { VoiceKeySealer, VoiceKeyStore } from '@/mexerica/voice/keys'
import type { DomainPolicy } from '@/mexerica/websearch/domain-policy'
import type { SafeFetchResult } from '@/mexerica/websearch/policy-types'

export type ResearchHttp = (request: ResearchRequest) => Promise<SafeFetchResult>

export type ResearchRunDeps = {
  settings: () => MexericaResearchSettings
  choices: Pick<ResearchChoiceStore, 'read'>
  keys: Pick<VoiceKeyStore, 'get' | 'mark'>
  /** Whether the person asked to delete the account: nothing runs on their key from then on. */
  deletionPending: (userId: string) => Promise<boolean>
  sealer: Pick<VoiceKeySealer, 'open'>
  usage: ResearchUsageStore
  http: ResearchHttp
  /** The server's own domain rules, applied to every address asked for or brought back. */
  policy: () => DomainPolicy
  meter: typeof meterWebSearch
  now: () => Date
}

export type ResearchSourceView = {
  title: string
  url: string
  domain: string
  snippet?: string
  date?: string
  readAt?: string
  validUntil?: string
  refreshFailed?: true
}

export type ResearchAnswer = {
  service: string
  sources: ResearchSourceView[]
  query?: string
  text?: string
  truncated?: boolean
  note: string
}

export type ResearchCall = ({ kind: 'search' } & ResearchSearch) | { kind: 'read'; url: string }

const REFUSALS = {
  research_off: 'The person has no research service in use. Tell them to pick one in Settings.',
  research_not_allowed: 'This Bot may not use the research service in use. Tell the person.',
  research_key_missing: 'The research service in use has no working key. Tell the person.',
  research_key_invalid: 'The research service refused the key. Tell the person to replace it.',
  research_changed:
    'The person changed the research service during this turn, so research stopped. Tell them; the next message uses the new choice.',
  research_turn_limit: 'This turn reached its research limit. Answer with what you have.',
  research_daily_limit: 'This Bot reached its research limit for today. Tell the person.',
  research_url_blocked: 'This address is not a public page this server allows.',
  research_secret: 'The request looks like it holds a password or key. Remove it and ask again.',
  research_no_credit: 'The research service account has no credit left. Tell the person.',
  research_limited: 'The research service is limiting requests. Tell the person to try later.',
  research_refused: 'The research service refused this request.',
  research_page_unreadable: 'The research service could not read this page.',
  research_unavailable:
    'The research service did not answer. Tell the person; do not look for another way.',
} as const

export type ResearchRefusal = keyof typeof REFUSALS

export type ResearchOutcome =
  { ok: true; answer: ResearchAnswer } | { ok: false; code: ResearchRefusal; message: string }

export const refused = (code: ResearchRefusal): ResearchOutcome => ({
  ok: false,
  code,
  message: REFUSALS[code],
})

function statusRefusal(status: number): ResearchRefusal | null {
  if (status >= 200 && status < 300) return null
  if (status === 401) return 'research_key_invalid'
  if (status === 402) return 'research_no_credit'
  if (status === 429) return 'research_limited'

  return status >= 400 && status < 500 ? 'research_refused' : 'research_unavailable'
}

function json(body: string): unknown {
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

function searchAnswer(
  service: ResearchService,
  call: ResearchSearch,
  body: unknown,
  policy: DomainPolicy,
): ResearchOutcome {
  const found = RESEARCH_ADAPTERS[service].found(body)

  if (!found) return refused('research_unavailable')
  const allowed = found.flatMap((item) => {
    const source = publicSource(item.url, policy)

    return source ? [{ ...item, ...source }] : []
  })

  return {
    ok: true,
    answer: {
      service: RESEARCH_SERVICE_NAMES[service],
      query: call.query,
      sources: sanitizeSearchItems(allowed, call.count).items,
      note: `${WEB_OUTSIDE_WARNING} Cite the sources you use, with their links.`,
    },
  }
}

function pageAnswer(
  service: ResearchService,
  page: ResearchPage | null,
  policy: DomainPolicy,
): ResearchOutcome {
  if (!page) return refused('research_page_unreadable')
  const source = publicSource(page.url, policy)

  if (!source) return refused('research_url_blocked')
  const { page: clean } = sanitizeFetchedPage({
    url: source.url,
    finalUrl: source.url,
    title: page.title,
    text: page.text,
    contentType: 'text/markdown',
    streamTruncated: false,
  })

  return {
    ok: true,
    answer: {
      service: RESEARCH_SERVICE_NAMES[service],
      sources: [{ title: clean.title, ...source, ...(page.date ? { date: page.date } : {}) }],
      text: clean.text,
      truncated: clean.truncated,
      note: `${WEB_OUTSIDE_WARNING} Cite the page, with its link.`,
    },
  }
}

/** Refuses an address or a query before anything is taken or sent. */
function inputRefusal(call: ResearchCall, policy: DomainPolicy): ResearchRefusal | null {
  const sent = call.kind === 'search' ? call.query : call.url

  if (call.kind === 'read' && !publicSource(call.url, policy)) return 'research_url_blocked'

  return redactSecretsSync(sent) === sent ? null : 'research_secret'
}

/** The service in use for this Bot now, with its key; or why there is none. */
export async function researchAccess(
  deps: Pick<ResearchRunDeps, 'choices' | 'keys' | 'deletionPending'>,
  bot: StorageBot,
) {
  const choice = await deps.choices.read(bot.userId)

  if (!choice.active) return 'research_off'
  if (!choice.bots[choice.active].includes(bot.sessionId)) return 'research_not_allowed'
  const key = await deps.keys.get(bot.userId, choice.active)

  if (key?.status !== 'ok') return 'research_key_missing'
  // Asked last, so a request that lands while the key is read still stops the call.
  if (await deps.deletionPending(bot.userId)) return 'research_off'

  return { service: choice.active, revision: choice.revision, key }
}

export async function runResearch(
  deps: ResearchRunDeps,
  bot: StorageBot,
  turn: ResearchTurn,
  call: ResearchCall,
): Promise<ResearchOutcome> {
  const { callsPerTurn, callsPerDay } = deps.settings()
  const policy = deps.policy()
  const invalid = inputRefusal(call, policy)

  if (invalid) return refused(invalid)
  const access = await researchAccess(deps, bot)

  if (typeof access === 'string') return refused(access)
  const { service, revision, key } = access
  const admitted = await deps.usage.admit(bot, turn, revision, callsPerTurn)

  if (admitted !== 'ok')
    return refused(admitted === 'changed' ? 'research_changed' : 'research_turn_limit')
  const at = deps.now()
  const day = at.toISOString().slice(0, 10)

  if (!(await deps.usage.reserve(bot, day, callsPerDay))) return refused('research_daily_limit')
  const adapter = RESEARCH_ADAPTERS[service]
  const secret = deps.sealer.open(key.secret)
  const res = await deps.http(
    call.kind === 'search' ? adapter.search(secret, call, at) : adapter.read(secret, call.url),
  )
  const refusal = res.ok ? statusRefusal(res.status) : 'research_unavailable'
  // Only a request that never left, or that the service refused, surely spent nothing.
  const spent = res.ok ? res.status < 400 || res.status >= 500 : res.sentNetworkRequest

  if (!spent) await deps.usage.release(bot, day)
  await deps
    .meter({
      requestId: randomUUID(),
      provider: service,
      payerUserId: bot.userId,
      actorUserId: bot.userId,
      teamId: bot.teamId,
      botId: bot.sessionId,
      keySource: 'own',
      estimatedCostUsd: null,
      ok: refusal === null,
      at,
    })
    .catch(() => undefined)
  if (refusal === 'research_key_invalid')
    await deps.keys.mark(bot.userId, service, key.revision, 'invalid', deps.now())
  if (refusal || !res.ok) return refused(refusal ?? 'research_unavailable')
  const body = json(res.body)

  return call.kind === 'search'
    ? searchAnswer(service, call, body, policy)
    : pageAnswer(service, adapter.page(body, call.url), policy)
}
