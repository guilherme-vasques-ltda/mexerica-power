import { describe, expect, test } from 'bun:test'

import { forProvider } from './redact'
import { ROUTER_TOOLS, openAIRouter, proposalOf, voiceRouter } from './router'

const KEY = 'fixture-router-key-0123456789'

function fakeOpenAI(body: unknown = completed(), status = 200) {
  const requests: {
    url: string
    headers: Record<string, string>
    body: Record<string, unknown>
  }[] = []
  const fetcher = (url: string, init: RequestInit) => {
    requests.push({
      url,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(init.body as string) as Record<string, unknown>,
    })

    return Promise.resolve(Response.json(body, { status }))
  }

  return { fetcher, requests }
}

const call = (name: string, args: unknown) => ({
  type: 'function_call',
  name,
  arguments: JSON.stringify(args),
  call_id: 'call_fixture',
  status: 'completed',
})

const completed = (...output: unknown[]) => ({ status: 'completed', output })
const refusal = {
  type: 'message',
  role: 'assistant',
  content: [{ type: 'refusal', refusal: 'No' }],
}

describe('the GPT-Live router', () => {
  test('every request is store false, on the person key in the header only', async () => {
    const api = fakeOpenAI(completed(call('bot_status', {})))
    const route = openAIRouter(KEY, api.fetcher)

    for (const said of ['hello', 'sim', 'tchau'])
      await route({ said: [await forProvider(said, 'request')], card: 'card-1' })
    expect(api.requests).toHaveLength(3)
    for (const request of api.requests) {
      expect(request.url).toBe('https://api.openai.com/v1/responses')
      expect(request.body.store).toBe(false)
      expect(request.body).toMatchObject({
        model: 'gpt-6.1-terra',
        reasoning: { effort: 'low' },
        max_output_tokens: 1_000,
        tool_choice: 'auto',
        parallel_tool_calls: false,
      })
      expect(request.body).not.toHaveProperty('previous_response_id')
      expect(request.headers.Authorization).toBe(`Bearer ${KEY}`)
      expect(JSON.stringify(request.body)).not.toContain(KEY)
    }
  })

  test('the request holds only the person words, redacted, and the card id', async () => {
    const api = fakeOpenAI()
    const secret = ['ghp', 'Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2Jh1Gf0EdCbA'].join('_')

    await openAIRouter(
      KEY,
      api.fetcher,
    )({ said: [await forProvider(`use ${secret}`, 'request')], card: 'card-3' })
    const body = api.requests[0]?.body

    expect(body?.input).toEqual([
      { role: 'developer', content: 'Announced card: card-3.' },
      { role: 'user', content: expect.not.stringContaining(secret) },
    ])
    expect(body?.tools as unknown[]).toHaveLength(4)
  })

  test('only one known function with valid arguments is a proposal', () => {
    expect(proposalOf(completed(call('send_to_bot', {})))).toEqual({ name: 'send_to_bot' })
    expect(proposalOf(completed(call('recent_messages', { count: 1 })))).toBeNull()
    expect(
      proposalOf(completed(call('answer_approval', { card: 'card-1', answer: 'unclear' }))),
    ).toEqual({
      name: 'answer_approval',
      card: 'card-1',
      answer: 'unclear',
    })
    for (const answer of [undefined, 'maybe', true])
      expect(proposalOf(completed(call('answer_approval', { card: 'card-1', answer })))).toBeNull()
    expect(proposalOf(completed({ type: 'reasoning' }, call('bot_status', {})))).toEqual({
      name: 'bot_status',
    })
    expect(proposalOf(completed(call('end_call', {})))).toEqual({ name: 'end_call' })
    expect(proposalOf(completed(call('allow_always', {})))).toBeNull()
    expect(proposalOf(completed(call('bot_status', {}), call('end_call', {})))).toBeNull()
    expect(
      proposalOf(completed({ type: 'function_call', name: 'end_call', arguments: '{' })),
    ).toBeNull()
    expect(proposalOf(completed({ type: 'message', content: 'end_call' }))).toBeNull()
    expect(proposalOf(completed(call('end_call', { unexpected: true })))).toBeNull()
    expect(proposalOf(completed(call('send_to_bot', { text: 'yes', extra: true })))).toBeNull()
    expect(proposalOf(completed(call('answer_approval', { card: '', answer: 'yes' })))).toBeNull()
    expect(proposalOf(null)).toBeNull()
  })

  test.each([
    ['no action for unclear speech', completed({ type: 'reasoning' })],
    ['model refusal', completed(refusal)],
    ['model refusal even if accompanied by an action', completed(refusal, call('end_call', {}))],
    ['partial tool call', completed({ ...call('end_call', {}), status: 'incomplete' })],
    ['incomplete response', { ...completed(call('end_call', {})), status: 'incomplete' }],
    ['failed response', { ...completed(call('end_call', {})), status: 'failed' }],
    ['missing response status', { output: [call('end_call', {})] }],
  ])('%s makes no proposal', async (_label, body) => {
    const api = fakeOpenAI(body)
    const route = openAIRouter(KEY, api.fetcher)
    const said = await forProvider('talvez, não sei', 'request')

    expect(await route({ said: [said], card: null })).toBeNull()
    expect(api.requests.map(({ body }) => body.reasoning)).toEqual([
      { effort: 'none' },
      { effort: 'low' },
    ])
  })

  test('a request for the Bot is taken from the quick answer; any other action is decided with reasoning', async () => {
    const said = [await forProvider('roda os testes', 'request')]
    const efforts = async (name: string, card: string | null = null) => {
      const api = fakeOpenAI(completed(call(name, {})))

      expect((await openAIRouter(KEY, api.fetcher)({ said, card }))?.name as string).toBe(name)

      return api.requests.map(({ body }) => (body.reasoning as { effort: string }).effort)
    }

    expect(await efforts('send_to_bot')).toEqual(['none'])
    expect(await efforts('end_call')).toEqual(['none', 'low'])
    expect(await efforts('bot_status')).toEqual(['none', 'low'])
    expect(await efforts('send_to_bot', 'card-1')).toEqual(['low'])
  })

  test('where an automation by place may be asked for, nothing is sent on the quick answer', async () => {
    const said = [await forProvider('quando eu chegar em casa, acenda as luzes', 'request')]
    const words = { event: 'arrive', place: 'casa', task: 'acenda as luzes' } as const
    const quick = fakeOpenAI(completed(call('send_to_bot', {})))
    const whole = fakeOpenAI(completed(call('place_automation', words)))
    const fetcher = (url: string, init: RequestInit) =>
      ((init.body as string).includes('"effort":"low"') ? whole : quick).fetcher(url, init)

    expect(await openAIRouter(KEY, fetcher, true)({ said, card: null })).toEqual({
      name: 'place_automation',
      ...words,
    })
    expect([quick.requests.length, whole.requests.length]).toEqual([0, 1])
  })

  test('an HTTP error is a code, never the response body or the key', async () => {
    const api = fakeOpenAI(completed(call('end_call', {})), 403)
    const error = await openAIRouter(
      KEY,
      api.fetcher,
    )({ said: [], card: null }).catch((caught: unknown) => caught)

    expect(error).toMatchObject({ code: 'voice_router_failed' })
    expect(JSON.stringify(error)).not.toContain(KEY)
    expect(api.requests).toHaveLength(1)
  })

  test('a transport failure does not retry and sanitizes the error', async () => {
    let attempts = 0
    const route = openAIRouter(KEY, () => {
      attempts++

      return Promise.reject(new Error(KEY))
    })
    const error = await route({ said: [], card: null }).catch((caught: unknown) => caught)

    expect(error).toMatchObject({ code: 'voice_router_failed' })
    expect(JSON.stringify(error)).not.toContain(KEY)
    expect(attempts).toBe(1)
  })

  test('a question about the conversation goes to the Bot, which holds it: the router never refuses it', async () => {
    const api = fakeOpenAI()

    await openAIRouter(
      KEY,
      api.fetcher,
    )({ said: [await forProvider('o que eu escrevi antes?', 'request')], card: null })
    const body = JSON.stringify(api.requests[0]?.body)

    expect(body).toContain(
      'a question about what was written or done before, who the Bot is or what it can use goes to it too',
    )
    expect(body).not.toContain('cannot be read')
  })

  test('the four tools are strict functions, and none reads the chat', () => {
    expect(ROUTER_TOOLS.map((tool) => tool.name)).toEqual([
      'send_to_bot',
      'bot_status',
      'answer_approval',
      'end_call',
    ])
    for (const tool of ROUTER_TOOLS) expect(tool).toMatchObject({ type: 'function', strict: true })
  })
})

describe('the router of a Gemini call', () => {
  test('a request is the words the person said, by the action the voice model named', async () => {
    const said = await forProvider('qual é o código do pedido?', 'request')

    expect(await voiceRouter({ said: [said], card: null, action: 'send' })).toEqual({
      name: 'send_to_bot',
    })
    expect(await voiceRouter({ said: [said], card: null, action: 'status' })).toEqual({
      name: 'bot_status',
    })
  })

  test('while something is announced the words answer it; it never ends the call, and proposes nothing without an action or words', async () => {
    const yes = await forProvider('sim', 'request')
    const more = await forProvider('o de vendas', 'request')

    expect(await voiceRouter({ said: [yes], card: 'card-1' })).toMatchObject({
      name: 'answer_approval',
      card: 'card-1',
    })
    // A card takes only the plain phrases, so anything else is asked again; a question takes words.
    expect(await voiceRouter({ said: [more], card: 'card-1', action: 'send' })).toMatchObject({
      answer: 'unclear',
    })
    expect(await voiceRouter({ said: [more], card: 'question-1', action: 'send' })).toMatchObject({
      answer: 'other',
    })
    expect(await voiceRouter({ said: [], card: null, action: 'send' })).toBeNull()
    expect(await voiceRouter({ said: [yes], card: null })).toBeNull()
  })
})
