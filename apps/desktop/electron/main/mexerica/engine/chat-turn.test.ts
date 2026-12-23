import assert from 'node:assert/strict'
import { test } from 'node:test'

import { prompt, startSession } from './chat-session.ts'
import { chatTurn } from './chat-turn.ts'

import type { Runtime } from './chat-turn.ts'
import type { EngineHost } from './host.ts'

const runtime = {
  model: 'local',
  managed: false,
  identity: { server: 'https://server.invalid' },
  revision: 1,
  check: () => {},
  checkChatModel: () => undefined,
  discard: () => {},
  readModels: () => ({ available: ['local'], visible: ['local'] }),
} as unknown as Runtime

function systemPrompt(value: unknown) {
  const meta = {
    'dev.openab/credentials': { NUPHOS_TOKEN: 'token' },
    'ai.nuphos/session': {
      env: { NUPHOS_TEAM_ID: 'team', NUPHOS_SESSION_ID: 'bot' },
      systemPrompt: value,
    },
  }
  const { request, cancel } = chatTurn(
    runtime,
    'instance',
    { id: 'session', scope: JSON.stringify(['team', 'bot']) },
    { prompt: [{ type: 'text', text: 'oi' }], _meta: { 'dev.openab/sessionMeta': meta } },
  )

  cancel()

  return request.systemPrompt
}

test('everything the server sends after the chat marker follows the chat rules intact', () => {
  const rules = systemPrompt(undefined)
  const sent = [
    'You are the Mexerica Agent.\n\n# How to answer\n\n- Lead with the answer.',
    '<nuphos_instructions>\nUse short replies.\n</nuphos_instructions>',
    '<nuphos_bot_role>\n- A brief is all a Task knows.\n</nuphos_bot_role>',
  ].join('\n\n')

  assert.equal(systemPrompt(`[Mexerica chat v1]\n${sent}`), `${rules}\n\n${sent}`)
  assert.equal(systemPrompt('[Mexerica chat v1]\n'), `${rules}\n\n`)
})

test('a prompt without the chat marker leaves only the chat rules', () => {
  const rules = systemPrompt(undefined)

  assert.ok(rules.startsWith('You are a Mexerica bot.'))
  assert.equal(systemPrompt('You are the Mexerica Agent.'), rules)
  assert.equal(systemPrompt(' [Mexerica chat v1]\nUse short replies.'), rules)
})

test('a reply cut at the output limit ends as one, and a whole reply does not', async () => {
  const meta = {
    'dev.openab/credentials': { NUPHOS_TOKEN: 'token' },
    'ai.nuphos/session': { env: { NUPHOS_TEAM_ID: 'team', NUPHOS_SESSION_ID: 'bot' } },
  }

  for (const cut of [true, false]) {
    const session = startSession('session', JSON.stringify(['team', 'bot']))
    const { stopReason } = await prompt({
      host: {
        turn: () => Promise.resolve({ usage: undefined, coverage: undefined, cut }),
      } as unknown as EngineHost,
      runtime,
      session,
      instanceId: 'instance',
      params: { prompt: [{ type: 'text', text: 'oi' }], _meta: { 'dev.openab/sessionMeta': meta } },
      requestId: 1,
      notify: () => undefined,
    })

    assert.equal(stopReason, cut ? 'max_tokens' : 'end_turn')
    assert.deepEqual(session.lastOutcome, { result: { stopReason } })
  }
})

test('a Responses turn sends one usage frame in both the old and new formats', async () => {
  const meta = {
    'dev.openab/credentials': { NUPHOS_TOKEN: 'token' },
    'ai.nuphos/session': { env: { NUPHOS_TEAM_ID: 'team', NUPHOS_SESSION_ID: 'bot' } },
  }
  const modelCall = {
    id: '00000000-0000-4000-8000-000000000001',
    modelId: 'gpt-6.3-astra',
    route: 'openai-responses',
    dispatchedAt: Date.UTC(2027, 0, 1),
    outcome: 'completed',
    inputTokens: 42,
    outputTokens: 2,
  } as const
  const legacy = { inputTokens: 32, cachedReadTokens: 10, outputTokens: 2 }

  for (const outcome of ['done', 'cancelled', 'failed'] as const) {
    const updates: Record<string, unknown>[] = []
    const session = startSession('session', JSON.stringify(['team', 'bot']))
    const host = {
      turn: async (_: string, args: Parameters<EngineHost['turn']>[1]) => {
        args.onModelCall?.(modelCall)
        if (outcome === 'done') return { usage: legacy, coverage: undefined }
        if (outcome === 'cancelled') session.active?.cancel()
        throw new Error('Fake upstream failure')
      },
    } as EngineHost
    const turn = prompt({
      host,
      runtime,
      session,
      instanceId: 'instance',
      params: { prompt: [{ type: 'text', text: 'oi' }], _meta: { 'dev.openab/sessionMeta': meta } },
      requestId: 1,
      notify(_method, params) {
        updates.push(params.update as Record<string, unknown>)
      },
    })

    if (outcome === 'failed') await assert.rejects(turn)
    else assert.equal((await turn).stopReason, outcome === 'done' ? 'end_turn' : 'cancelled')
    assert.deepEqual(
      updates.filter((update) => update.sessionUpdate === 'turn_usage'),
      [
        {
          sessionUpdate: 'turn_usage',
          usage: { ...(outcome === 'done' && legacy), modelCalls: [modelCall] },
          stopReason: { done: 'end_turn', cancelled: 'cancelled', failed: 'error' }[outcome],
        },
      ],
    )
  }
})
