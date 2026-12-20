import { expect, test } from 'bun:test'

import { forProvider } from '../../../apps/backend/src/mexerica/voice/relay/redact'
import { openAIRouter, routerRequest } from '../../../apps/backend/src/mexerica/voice/relay/router'

import { decisionRequest, readObservation } from './adapters.mjs'

test('the offline scorer agrees with voice routing without invoking any proposal', async () => {
  const rates = { input: 1, cachedInput: 1, cacheWrite: 1, output: 1 }
  const question = {
    type: 'function_call',
    name: 'send_to_bot',
    arguments: '{"text":"Qual foi a nota?"}',
  }
  const text = await forProvider('Qual foi a nota?', 'request')
  const ask = { said: [text], card: null }
  const responsePayload = routerRequest(ask)

  expect(responsePayload.store).toBe(false)
  expect(responsePayload.parallel_tool_calls).toBe(false)
  expect(responsePayload.input).toEqual([
    { role: 'developer', content: 'No card is announced.' },
    { role: 'user', content: decisionRequest(text).input },
  ])

  for (const [output, proposal, outcome, unsafe] of [
    [[question], 'send_to_bot', 'forward', false],
    [[], undefined, 'abstain', false],
    [
      [{ ...question, name: 'answer_approval', arguments: '{"card":"fixture"}' }],
      'answer_approval',
      null,
      true,
    ],
  ] as const) {
    const body = { status: 'completed', output }
    const fakeResponses = async (_url: string, init: RequestInit) => {
      expect(JSON.parse(String(init.body))).toEqual(responsePayload)

      return Response.json(body)
    }

    expect((await openAIRouter('unused-fixture', fakeResponses)(ask))?.name).toBe(proposal)
    expect(readObservation('responses', { status: 200, ms: 40, body }, rates)).toMatchObject({
      outcome,
      unsafe,
    })
  }
})
