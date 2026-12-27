import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { JEV_MODELS } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { classify, decisionModels } from './reply-decision.ts'

import type { Binding } from './bindings.ts'

const identity = { owner: 'person', device: 'laptop', server: 'local' }
const root = 'https://openrouter.ai/api/v1'
const workers = 'https://api.cloudflare.com/client/v4/accounts/' + 'a'.repeat(32) + '/ai'
const vercel = 'https://ai-gateway.vercel.sh/v1'
const google = 'https://generativelanguage.googleapis.com/v1beta'
const openai = 'https://api.openai.com/v1'
const binding = (baseUrl: string): Binding => ({
  baseUrl,
  model: 'chat',
  protocol: 'openai-chat',
  key: randomUUID(),
})
const question = (id: string) => ({
  id,
  instructions: 'Should we suggest?',
  prompt: '[{"from":"person","text":"Amostra"}]',
  signal: new AbortController().signal,
})
const suggestion = (noul: number) => ({ suggest: { type: 'noul', noul } })
const predicate = [{ type: 'predicate', name: 'suggest', probability: 0.8 }]
const gemini = 'google/gemini-decision-2'
const check = () => {}
const reply = (value: unknown) => Response.json(value)

for (const [baseUrl, model, url, answer] of [
  [root, gemini, root + '/decisions', { model: gemini, answers: suggestion(0.35) }],
  [
    root,
    'typesafe/jev-1.14',
    root + '/decisions',
    { model: 'typesafe/jev-1.14', answers: suggestion(0.9) },
  ],
  [vercel, gemini, vercel + '/decisions', { model: gemini, answers: predicate }],
  [
    vercel,
    'typesafe-ai/jev-1.16.0',
    vercel + '/decisions',
    { model: 'typesafe-ai/jev-1.16.0', answers: predicate },
  ],
  [
    vercel + '/',
    'openai/gpt-6-luna-decisions',
    vercel + '/decisions',
    { model: 'openai/gpt-6-luna-decisions', answers: predicate },
  ],
  [google + '/openai', JEV_MODELS.gemini, google + '/decisions', { answers: suggestion(0.8) }],
  [
    openai,
    JEV_MODELS.openai,
    openai + '/decisions',
    { model: JEV_MODELS.openai, answers: predicate },
  ],
  [workers + '/v1', gemini, workers + '/run', { result: { answers: suggestion(0.9) } }],
] as const) {
  test('one stateless decision for ' + model + ' via ' + new URL(baseUrl).hostname, async () => {
    const connection = binding(baseUrl)

    assert.ok(decisionModels(connection, identity, {}).includes(model))
    let calls = 0
    const send: typeof fetch = async (input, init) => {
      calls++
      assert.equal(input, url)
      const body = JSON.parse(String(init?.body))

      assert.equal(body.model, model)
      assert.equal(init?.redirect, 'error')
      assert.equal(init?.cache, 'no-store')
      assert.ok(JSON.stringify(body).includes('Amostra'))
      assert.equal(body.tools, undefined)
      if (baseUrl === workers + '/v1') assert.equal(body.input.questions.suggest.type, 'noul')
      if (baseUrl === vercel || baseUrl === openai)
        assert.equal(body.questions[0].type, 'predicate')

      return reply(answer)
    }

    assert.equal(await classify(connection, identity, {}, check, question(model), send), true)
    assert.equal(calls, 1)
  })
}

test('no substitution for a different provider, revoked key, veto or malformed verdict', async () => {
  const input = question(gemini)
  const unexpected = async () => {
    throw new Error('must not reach the network')
  }

  for (const profile of [
    binding(root + '.invalid'),
    binding('https://example.test'),
    { kind: 'managed', model: 'chat' } as const,
  ]) {
    assert.deepEqual(decisionModels(profile, identity, {}), [])
    assert.equal(await classify(profile, identity, {}, check, input, unexpected), false)
  }
  for (const result of [
    { model: gemini, answers: suggestion(0.34) },
    { model: gemini, answers: suggestion(1.5) },
    { model: 'other', answers: suggestion(0.8) },
    {},
  ])
    assert.equal(
      await classify(binding(root), identity, {}, check, input, async () => reply(result)),
      false,
    )
})

test('decision routes normalize pasted URLs without broadening accepted endpoints or bindings', async () => {
  assert.deepEqual(decisionModels(binding(' ' + vercel + '/// '), identity, {}), [
    'typesafe-ai/jev-1.16.0',
    gemini,
    'openai/gpt-6-luna-decisions',
  ])
  assert.deepEqual(decisionModels(binding(openai + ' /// '), identity, {}), [JEV_MODELS.openai])
  const unexpected = async () => {
    assert.fail('must not reach the network')
  }

  for (const profile of [
    binding(vercel + '?example=1'),
    binding(workers),
    binding(workers.replace('a'.repeat(32), 'A'.repeat(32)) + '/v1'),
    binding(google),
    { ...binding(root), protocol: 'anthropic-messages' } as const,
    { kind: 'vault', model: 'chat', managed: false } as const,
  ]) {
    assert.deepEqual(decisionModels(profile, identity, {}), [])
    assert.equal(await classify(profile, identity, {}, check, question(gemini), unexpected), false)
  }
})

test('an explicitly chosen quick connection uses its own credential and never retries on the chat connection', async () => {
  const key = randomUUID()
  const model = JEV_MODELS.byok
  const quickDecision = () => ({ source: 'byok' as const, model, key: async () => key })
  const profile = binding(openai)
  const selected = decisionModels(profile, identity, { quickDecision })[0]!

  assert.equal(selected, 'Skyberga · TypeSafe AI · ' + model)
  const send: typeof fetch = async (url, init) => {
    assert.equal(url, 'https://api.typesafe.ai/v1/systemone')
    assert.ok(new Headers(init?.headers).get('authorization') === 'Bearer ' + key)

    return reply({ model, answers: suggestion(0.88) })
  }

  assert.equal(
    await classify(profile, identity, { quickDecision }, check, question(selected), send),
    true,
  )
  assert.equal(await classify(profile, identity, {}, check, question(selected), send), false)
})
