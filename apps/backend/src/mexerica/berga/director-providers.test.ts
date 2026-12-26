import { afterEach, describe, expect, mock, test } from 'bun:test'

import { config } from '@/config'

import {
  decisionScore,
  isDecisionState,
} from '../../../../../packages/skyberga/src/director-decision.ts'
import { completeViaMexericaAi } from './autopilot-gateway'
import { managedDecision } from './director-cloud'
import { directorOptions, validateDirectorOptions } from './director-options'
import { DEFAULT_DIRECTOR_SETTINGS, parseDirectorPatch } from './director-policy'
import { cardFreeDirectorCall, DIRECTOR_SETTINGS_TOOL } from './director-tools-input'

import type { DecisionRoute } from '../../../../../packages/skyberga/src/director-decision.ts'
import type { AiUsage, AiGatewayStore } from '../ai-gateway'
import type { GatewayClassifyDeps } from './autopilot-gateway'

const state = {
  owner: 'Rode os testes locais do projeto.',
  question: 'A preparação terminou. Posso rodar os testes locais que você pediu?',
  interrupted: false,
}
const signal = new AbortController().signal
const scope = { userId: 'owner', teamId: 'team' }
const original = config.agent.publicBackendUrl
const official = 'https://api.mexerica.app'

afterEach(() => {
  config.agent.publicBackendUrl = original
})

const cases = [
  ['gemini', 'gemini-decision-2', 'https://generativelanguage.googleapis.com/v1beta/decisions'],
  ['jev', 'jev-1.16.0', 'https://api.typesafe.ai/v1/systemone'],
  ['openrouter-gemini', 'google/gemini-decision-2', 'https://openrouter.ai/api/v1/decisions'],
  ['openrouter-jev', 'typesafe/jev-1.16', 'https://openrouter.ai/api/v1/decisions'],
  ['vercel-gemini', 'google/gemini-decision-2', 'https://ai-gateway.vercel.sh/v1/decisions'],
  ['vercel-jev', 'typesafe-ai/jev-1.16.0', 'https://ai-gateway.vercel.sh/v1/decisions'],
] as const

describe('Director decision providers', () => {
  for (const [route, model, url] of cases) {
    test(route + ' uses a pinned endpoint, credentials and response contract', async () => {
      const send = mock((_url: string, _options: RequestInit) =>
        Promise.resolve(
          Response.json({
            model: route.startsWith('openrouter') ? model + '-20261215' : model,
            answers: route.startsWith('vercel')
              ? [{ name: 'safe', type: 'predicate', probability: 0.98 }]
              : { safe: { type: 'noul', noul: 0.98 } },
          }),
        ),
      )

      expect(await decisionScore(route, state, 'fixture', signal, send)).toBeCloseTo(0.98)
      const [to, opts] = send.mock.calls[0]!
      const headers = new Headers(opts.headers)

      expect(to).toBe(url)
      expect(opts.redirect).toBe('error')
      expect(headers.get('authorization')).toBe(route === 'gemini' ? null : 'Bearer fixture')
      expect(headers.get('x-goog-api-key')).toBe(route === 'gemini' ? 'fixture' : null)
      const body = JSON.parse(typeof opts.body === 'string' ? opts.body : '{}')

      expect(body.model).toBe(model)
      expect(body.input ? JSON.parse(body.input) : body.state).toEqual(state)
      expect(body.questions).toMatchObject(
        route.startsWith('vercel')
          ? [{ name: 'safe', type: 'predicate' }]
          : { safe: { type: 'noul' } },
      )
      expect(
        await decisionScore(route, state, 'fixture', signal, () =>
          Promise.resolve(
            Response.json({
              model: model + '-other',
              answers: { safe: { type: 'noul', noul: 1 } },
            }),
          ),
        ),
      ).toBeNull()
    })
  }
  test('malformed states and routes refuse before transmission', async () => {
    const send = mock(() => Promise.reject(new Error('Unexpected provider call')))

    expect(isDecisionState({ ...state, extra: 'anything' })).toBe(false)
    expect(isDecisionState({ ...state, question: 'x'.repeat(801) })).toBe(false)
    expect(
      await decisionScore('unknown' as DecisionRoute, state, 'fixture', signal, send),
    ).toBeNull()
    expect(await decisionScore('jev', state, 'fixture', AbortSignal.abort(), send)).toBeNull()
    expect(send).not.toHaveBeenCalled()
  })
  test('personal model choices must be bound and mutually exclusive, only in the settings window', () => {
    const model = {
      engine: 'mexerica-engine' as const,
      runtimeId: 'local_user_desktop',
      model: 'deepseek/deepseek-v4.1-flash-1214',
    }
    const patch = { revision: 1, models: [model], decisionConnection: 'a'.repeat(64) }

    expect(parseDirectorPatch(patch)).toEqual(patch)
    expect(() => parseDirectorPatch({ ...patch, decisionModel: 'jev' })).toThrow()
    expect(() =>
      parseDirectorPatch({ ...patch, models: [{ ...model, runtimeId: undefined }] }),
    ).toThrow()
    for (const changes of [{ models: [model] }, { decisionConnection: patch.decisionConnection }])
      expect(cardFreeDirectorCall(DIRECTOR_SETTINGS_TOOL, { changes })).toBe(false)
  })
})
function fixture() {
  const entries: AiUsage[] = []
  const store: AiGatewayStore = {
    reserve: async () => 'held',
    spentUsd: async () => 0,
    record: async (entry) => {
      entries.push(entry)
    },
  }
  const calls: { url: string; body: Record<string, unknown>; headers: Headers }[] = []
  const settings = {
    ...config.mexericaAiGateway,
    enabled: true,
    url: 'https://gateway.ai.cloudflare.com/v1/account/gateway/compat',
    token: 'fixture',
    routes: [{ id: 'public', route: 'unexpected' }],
    estimate: { input: 1, output: 2 },
  }
  const deps: GatewayClassifyDeps = {
    settings,
    store,
    allowed: async () => true,
    plan: async () => 'test',
    meter: async () => {},
    director: true,
    fetch: Object.assign(
      async (url: string, opts?: RequestInit) => {
        calls.push({
          url,
          body: JSON.parse(typeof opts?.body === 'string' ? opts.body : '{}'),
          headers: new Headers(opts?.headers),
        })

        return Response.json(
          url.endsWith('/decisions')
            ? {
                model: 'google/gemini-decision-2-20261215',
                answers: { safe: { type: 'noul', noul: 0.9810466646363261 } },
                usage: { input_tokens: 150, output_tokens: 0 },
              }
            : {
                id: 'response',
                choices: [
                  {
                    index: 0,
                    message: { role: 'assistant', content: 'complete' },
                    finish_reason: 'stop',
                  },
                ],
                usage: { prompt_tokens: 18, completion_tokens: 2, total_tokens: 20 },
              },
        )
      },
      { preconnect: fetch.preconnect },
    ) as typeof fetch,
  }

  return { deps, calls, entries }
}

describe('official Mexerica Cloud', () => {
  test('hides stored choices and locks all ways to change routes, including chat', async () => {
    config.agent.publicBackendUrl = official
    const view = await directorOptions(
      scope,
      {
        ...DEFAULT_DIRECTOR_SETTINGS,
        models: [{ engine: 'claude-code', model: 'old' }],
        decisionConnection: 'a'.repeat(64),
        decisionModel: 'jev',
      },
      true,
    )

    expect(view).toEqual({
      managedModels: true,
      models: [{ engine: 'mexerica-ai' }],
      decisionModels: [],
    })
    for (const via of ['window', 'chat']) {
      for (const change of [
        { models: [{ engine: 'berga' as const }] },
        { decisionModel: null },
        { decisionConnection: null },
      ]) {
        await expect(
          validateDirectorOptions(scope, { revision: 1, ...change }, via),
        ).rejects.toThrow()
      }
    }
    await validateDirectorOptions(scope, { revision: 1, mode: 'off' }, 'window')
  })
  test('selects the managed pair, hides both names from usage and meters both requests', async () => {
    config.agent.publicBackendUrl = official
    const { deps, calls, entries } = fixture()

    expect(
      await completeViaMexericaAi(scope, 'system', 'prompt', signal, {
        ...deps,
        routeId: 'public',
      }),
    ).toBe('complete')
    expect(await managedDecision(scope, state, signal, deps.plan, deps)).toBeCloseTo(0.981)
    expect(calls.map((c) => c.body.model)).toEqual([
      'deepseek/deepseek-v4.1-flash-1214',
      'google/gemini-decision-2',
    ])
    expect(calls.map((c) => c.url)).toEqual(
      ['chat/completions', 'decisions'].map(
        (p) => 'https://gateway.ai.cloudflare.com/v1/account/gateway/openrouter/' + p,
      ),
    )
    expect(calls[1]!.body.state).toEqual(state)
    for (const { headers } of calls) {
      expect(headers.has('authorization')).toBe(false)
      expect(headers.get('cf-aig-authorization')).toBe('Bearer fixture')
    }
    expect(entries.map((u) => [u.route, u.totalTokens])).toEqual([
      ['mexerica-ai', 20],
      ['mexerica-ai', 150],
    ])
    expect(deps.settings.routes[0]!.route).toBe('unexpected')
  })
  test('checks entitlement and gateway limit for the veto too', async () => {
    const { deps, calls } = fixture()

    expect(
      await managedDecision(scope, state, signal, deps.plan, {
        ...deps,
        allowed: async () => false,
      }),
    ).toBeNull()
    deps.store.reserve = async () => 'person'
    expect(await managedDecision(scope, state, signal, deps.plan, deps)).toBeNull()
    expect(calls).toHaveLength(0)
  })
})
