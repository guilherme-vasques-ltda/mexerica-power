import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import { bindingSession } from './bindings.ts'
import { executeTurn } from './execute-turn.ts'
import { publicSearch, turnPublicSearch } from './public-search.ts'

import type { Turn } from './turn.ts'

const scope = {
  team: 'team',
  bot: 'bot',
  runtime: 'runtime',
  turn: 'turn',
  payer: 'payer',
  model: 'claude-test',
  connection: 'connection',
  revision: 'revision',
}
const grant = {
  v: 1,
  ...scope,
  channel: 'channel',
  query: 'public opening hours',
  blockedDomains: ['denied.example'],
  priceRevision: 'fixture',
  anthropicVersion: '2026-10-21',
  maxCostMicros: 1000,
  reservedCostMicros: 1000,
  maxOutputTokensPerSample: 512,
  expiresAt: 50_000,
}

function fixture() {
  const calls: unknown[] = []
  const citation = (url: string) => ({ type: 'web_search_result_location', url })
  const search = {
    ...scope,
    signal: new AbortController().signal,
    check() {},
    now: () => 40_000,
    key: async () => 'sk-ant-api-test',
    claim: async (): Promise<unknown> => grant,
    fetch: (async (url: string, request: RequestInit) => {
      calls.push([
        url,
        JSON.parse(String(request.body)),
        request.redirect,
        new Headers(request.headers).get('anthropic-version'),
      ])

      return Response.json({
        stop_reason: 'end_turn',
        usage: { server_tool_use: { web_search_requests: 1 } },
        content: [
          {
            type: 'text',
            text: 'The doors open at noon. ![image](https://unexpected.example/tracker)',
            citations: [
              citation('https://public.example/page'),
              citation('http://public.example/page'),
              citation('https://child.denied.example/page'),
              citation('https://localhost/page'),
              citation('https://a:b@public.example/page'),
            ],
          },
          { type: 'tool_use', name: 'execute', input: { command: 'not an action' } },
        ],
      })
    }) as typeof globalThis.fetch,
  }

  return { calls, search }
}

test('a claimed search sends only the approved query and keeps safe sources inline', async () => {
  const { calls, search } = fixture()
  const result = await publicSearch(search)

  assert.deepEqual(calls, [
    [
      'https://api.anthropic.com/v1/messages',
      {
        model: scope.model,
        max_tokens: 512,
        service_tier: 'standard_only',
        messages: [{ role: 'user', content: grant.query }],
        tools: [
          {
            type: 'web_search_20250305',
            name: 'web_search',
            max_uses: 1,
            blocked_domains: grant.blockedDomains,
          },
        ],
      },
      'error',
      '2026-10-21',
    ],
  ])
  assert.equal(result.channel, 'channel')
  assert.match(result.markdown, /\[1\]\(<https:\/\/public\.example\/page>\)/u)
  assert.doesNotMatch(
    result.markdown,
    /unexpected\.example|denied\.example|localhost|not an action/u,
  )
})

test('missing consent, mismatches, stale price, bad domains and revocation make no provider request', async () => {
  for (const invalid of [
    null,
    { ...grant, team: '' },
    { ...grant, bot: 'other' },
    { ...grant, turn: 'other' },
    { ...grant, payer: 'other' },
    { ...grant, runtime: 'other' },
    { ...grant, model: 'other' },
    { ...grant, connection: 'other' },
    { ...grant, revision: 'previous' },
    { ...grant, priceRevision: '' },
    { ...grant, anthropicVersion: '2023-06-01' },
    { ...grant, expiresAt: 40_000 },
    { ...grant, reservedCostMicros: grant.maxCostMicros + 1 },
    { ...grant, maxOutputTokensPerSample: undefined },
    { ...grant, maxOutputTokensPerSample: 513 },
    { ...grant, blockedDomains: undefined },
    { ...grant, blockedDomains: ['https://denied.example'] },
  ]) {
    const { calls, search } = fixture()

    await assert.rejects(publicSearch({ ...search, claim: async () => invalid }))
    assert.deepEqual(calls, [])
  }
  const { search, calls } = fixture()
  let revoked = false

  await assert.rejects(
    publicSearch({
      ...search,
      key: async () => {
        revoked = true

        return 'sk-ant-api-test'
      },
      check() {
        if (revoked) throw new Error('revoked')
      },
    }),
  )
  assert.deepEqual(calls, [])
})

test('the existing engine takes an authorized search out of chat history and posts only safe Markdown', async (t) => {
  const identity = { owner: scope.payer, device: 'device', server: 'https://server.invalid' }
  const instanceId = 'instance'
  const runtime = `local_${scope.payer}_device_mexerica-engine_${instanceId}`
  const history = 'not public: an earlier conversation'
  const token = (publicSearch: boolean) =>
    `header.${Buffer.from(JSON.stringify({ aud: 'mexerica-engine', engine: { publicSearch, turn: scope.turn } })).toString('base64url')}.fixture`
  const posted: unknown[] = []
  const turn: Turn = {
    conversation: 'conversation',
    model: scope.model,
    revision: scope.revision,
    prompt: history,
    systemPrompt: history,
    text: () => assert.fail('do not relay into the worker transcript'),
    access: {
      team: scope.team,
      chat: scope.bot,
      instanceId,
      token: () => token(true),
      cancel() {},
    },
    tools: [
      {
        name: 'channel_post',
        parameters: {},
        description: '',
        async run(value) {
          posted.push(value)

          return '{"posted":true}'
        },
      },
    ],
  }
  const binding = {
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com/v1',
    model: scope.model,
    key: 'sk-ant-api-fixture',
    revision: scope.revision,
  } as const
  const state = bindingSession()
  const ready = {
    account: 'scope',
    identity,
    home: '',
    folder: '',
    bytes: Buffer.alloc(0),
    binding,
    session: state,
    connection: { ...binding, key: async () => binding.key },
    check() {},
    tools: [],
  }
  const hooks = { currentBinding: async () => binding, monitorAccount: () => undefined }
  const { search } = fixture()
  const bodies: string[] = []
  const now = Date.now()
  let allowed = false

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    bodies.push(String(init.body))
    if (url === 'https://server.invalid/agent-sessions/bot/teams/team/mcp-tools')
      return Response.json({
        id: 1,
        jsonrpc: '2.0',
        result: allowed
          ? {
              structuredContent: {
                ...grant,
                runtime,
                connection: instanceId,
                expiresAt: now + 5_000,
              },
            }
          : { isError: true },
      })
    assert.equal(url, 'https://api.anthropic.com/v1/messages')

    return search.fetch(url, init)
  })
  assert.equal(
    turnPublicSearch({ ...turn, access: { ...turn.access!, token: () => token(false) } }, identity),
    undefined,
  )
  await assert.rejects(executeTurn(ready, turn, hooks))
  assert.equal(bodies.length, 1)
  assert.deepEqual(posted, [])

  allowed = true
  await executeTurn(ready, turn, hooks)
  assert.equal(bodies.length, 3)
  assert.ok(bodies.every((body) => !body.includes(history)))
  assert.deepEqual(JSON.parse(bodies[2]!).messages, [{ role: 'user', content: grant.query }])
  assert.equal(state.histories.size, 0)
  assert.equal(posted.length, 1)
  assert.match(JSON.stringify(posted), /https:\/\/public\.example\/page/u)
})
