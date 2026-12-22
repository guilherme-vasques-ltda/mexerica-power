// Research with everything in memory and a stand-in for the services: nothing leaves the test.
import { RESEARCH_SERVICES } from './services'
import { NO_RESEARCH } from './store'

import type { ResearchModuleDeps } from './module'
import type { ResearchRequest, ResearchService } from './services'
import type { ResearchChoice } from './store'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { SafeFetchResult } from '@/mexerica/websearch/policy-types'
import type { StoredVoiceKey, VoiceKeyStore } from '@/mexerica/voice/keys'

export const MAKER = '64b5f1c2e4b0a1d2c3e4f501'
export const BOT = { teamId: 'team-1', sessionId: 'bot-1', userId: MAKER }
export const secretOf = (service: ResearchService) => `${service}-fixture-key-0123456789`

export const makerTurn = (overrides: Partial<PreviewToolContext> = {}): PreviewToolContext => ({
  userId: MAKER,
  teamId: BOT.teamId,
  sessionId: BOT.sessionId,
  turnKey: 'turn-1',
  turnOrigin: 'user',
  turnHuman: true,
  locale: 'en',
  ...overrides,
})

export const answered = (body: unknown, status = 200): SafeFetchResult => ({
  ok: true,
  status,
  url: '',
  finalUrl: '',
  contentType: 'application/json',
  body: typeof body === 'string' ? body : JSON.stringify(body),
  truncated: false,
})

export const EXA_FOUND = {
  results: [
    {
      title: 'First',
      url: 'https://news.example.com/first',
      publishedDate: '2026-12-19T10:00:00.000Z',
      highlights: ['One excerpt.', 'Another.'],
    },
    { title: null, url: 'http://127.0.0.1/admin', highlights: ['private'] },
  ],
}
export const FIRECRAWL_FOUND = {
  success: true,
  data: { web: [{ title: 'Page', url: 'https://docs.example.org/a', description: 'About it' }] },
}

export function researchDeps() {
  const calls: ResearchRequest[] = []
  const metered: { provider: string; keySource: string; ok: boolean }[] = []
  const keys = new Map<string, StoredVoiceKey>()
  const turns = new Map<string, { revision: string; count: number }>()
  const days = new Map<string, number>()
  const checks = { left: 30 }
  const state = {
    choice: structuredClone(NO_RESEARCH) as ResearchChoice,
    revisions: 0,
    leaving: false,
    answer: (request: ResearchRequest): SafeFetchResult =>
      answered(request.url.includes('exa') ? EXA_FOUND : FIRECRAWL_FOUND),
    settings: { enabled: true, callsPerTurn: 5, callsPerDay: 8 },
    policy: { blockedDomains: ['blocked.example'], allowedDomains: [] as string[] },
  }
  const keyStore: VoiceKeyStore = {
    list: () => Promise.resolve([...keys.values()]),
    get: (_userId, provider) => Promise.resolve(keys.get(provider) ?? null),
    put: (entry) => {
      keys.set(entry.provider, entry)

      return Promise.resolve()
    },
    mark: (_userId, provider, revision, status, checkedAt) => {
      const entry = keys.get(provider)

      if (entry?.revision !== revision) return Promise.resolve(false)
      keys.set(provider, { ...entry, status, checkedAt })

      return Promise.resolve(true)
    },
    remove: (_userId, provider) => Promise.resolve(keys.delete(provider)),
    reserve: () => Promise.resolve(checks.left-- > 0),
  }
  const setActive = (service: ResearchService | null) => {
    if (state.choice.active !== service)
      state.choice = {
        ...state.choice,
        active: service,
        revision: `r${String(++state.revisions)}`,
      }

    return Promise.resolve()
  }
  const choices = {
    read: () => Promise.resolve(state.choice),
    setActive: (_userId: string, service: ResearchService | null) => setActive(service),
    clearActive: (_userId: string, service: ResearchService) =>
      state.choice.active === service ? setActive(null) : Promise.resolve(),
    allowBot: (_userId: string, service: ResearchService, botId: string, allowed: boolean) => {
      const others = state.choice.bots[service].filter((id) => id !== botId)

      state.choice = {
        ...state.choice,
        bots: { ...state.choice.bots, [service]: allowed ? [...others, botId] : others },
      }

      return Promise.resolve()
    },
  }
  const sealer = {
    seal: (plaintext: string) => ({
      v: 1 as const,
      alg: 'A256GCM' as const,
      keyId: 'test',
      iv: '',
      authTag: '',
      ciphertext: Buffer.from(plaintext).toString('base64'),
    }),
    open: (envelope: { ciphertext: string }) =>
      Buffer.from(envelope.ciphertext, 'base64').toString(),
  }
  const deps: ResearchModuleDeps = {
    settings: () => state.settings,
    bot: (sessionId, teamId) =>
      Promise.resolve(sessionId === BOT.sessionId && teamId === BOT.teamId ? BOT : null),
    ownerPost: () => Promise.resolve(false),
    choices,
    keys: keyStore,
    deletionPending: () => Promise.resolve(state.leaving),
    sealer,
    usage: {
      admit: (_bot, turn, revision, limit) => {
        const id = `${turn.sessionId}:${turn.turnKey}`
        const row = turns.get(id) ?? { revision, count: 0 }

        if (row.revision !== revision) return Promise.resolve('changed')
        if (row.count >= limit) return Promise.resolve('limit')
        turns.set(id, { revision, count: row.count + 1 })

        return Promise.resolve('ok')
      },
      reserve: (bot, day, limit) => {
        const id = `${bot.sessionId}:${day}`
        const count = days.get(id) ?? 0

        if (count >= limit) return Promise.resolve(false)
        days.set(id, count + 1)

        return Promise.resolve(true)
      },
      release: (bot, day) => {
        const id = `${bot.sessionId}:${day}`

        days.set(id, (days.get(id) ?? 1) - 1)

        return Promise.resolve()
      },
    },
    http: (request) => {
      calls.push(request)

      return Promise.resolve(state.answer(request))
    },
    policy: () => state.policy,
    meter: (use) => {
      metered.push(use)

      return Promise.resolve()
    },
    now: () => new Date('2026-12-21T12:00:00Z'),
  }

  for (const service of RESEARCH_SERVICES)
    keys.set(service, {
      userId: MAKER,
      provider: service,
      secret: sealer.seal(secretOf(service)),
      revision: `key-${service}`,
      last4: '6789',
      status: 'ok',
      checkedAt: new Date(),
      updatedAt: new Date(),
    })

  return { deps, state, calls, metered, keys, keyStore, choices, sealer, checks, days }
}
