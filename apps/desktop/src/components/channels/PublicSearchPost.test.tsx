import assert from 'node:assert/strict'

import { spyOn, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { bindingSession } from '../../../electron/main/mexerica/engine/bindings'
import { chatTools } from '../../../electron/main/mexerica/engine/chat-tools'
import { executeTurn } from '../../../electron/main/mexerica/engine/execute-turn'

import { ChannelMessage } from './ChannelPost'

import type { AgentPersistedMessage } from '../../api'

test('the search host publishes one cited response that the chat renders as a link', async () => {
  const channelId = '72234611-130a-40bc-9a6f-fb9ca20f9659'
  const server = 'https://server.invalid'
  const query = 'When does the library open?'
  const prior = 'Private earlier conversation'
  const citation = 'https://library.example/hours'
  const identity = { owner: 'owner', device: 'device', server }
  const { owner: payer, device } = identity
  const scope = {
    team: 'team',
    bot: 'bot',
    runtime: `local_${payer}_${device}_mexerica-engine_connection`,
    turn: 'turn',
    payer,
    model: 'claude-fixture',
    connection: 'connection',
    revision: 'revision',
  }
  const { team, bot, turn, model, revision } = scope
  const provider = 'https://api.anthropic.com/v1'
  const binding = { protocol: 'anthropic-messages', baseUrl: provider, model, revision } as const
  const token = () =>
    `fixture.${Buffer.from(JSON.stringify({ aud: 'mexerica-engine', engine: { turn, publicSearch: true } })).toString('base64url')}.fixture`
  const fetches: string[] = []
  const posts: AgentPersistedMessage[] = []
  const session = bindingSession()
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const body = JSON.parse(String(init?.body))

    assert.ok(!JSON.stringify(body).includes(prior))
    if (url === `${provider}/messages`) {
      fetches.push('provider')
      assert.deepEqual(body.messages, [{ role: 'user', content: query }])
      assert.equal(body.tools.length, 1)
      assert.equal(body.tools[0].max_uses, 1)

      return Response.json({
        stop_reason: 'end_turn',
        usage: { server_tool_use: { web_search_requests: 1 } },
        content: [
          {
            type: 'text',
            text: 'The doors open at noon.',
            citations: [
              { type: 'web_search_result_location', url: citation },
              { type: 'web_search_result_location', url: 'https://denied.example/hidden' },
            ],
          },
        ],
      })
    }
    assert.equal(url, `${server}/agent-sessions/${bot}/teams/${team}/mcp-tools`)
    assert.equal(body.method, 'tools/call')
    const { name, arguments: args } = body.params

    fetches.push(name)

    if (name === 'engine_public_search') {
      const structuredContent = {
        ...scope,
        v: 1,
        channel: channelId,
        query,
        blockedDomains: ['denied.example'],
        priceRevision: 'fixture',
        anthropicVersion: '2026-10-21',
        maxOutputTokensPerSample: 512,
        maxCostMicros: 1000,
        reservedCostMicros: 1000,
        expiresAt: Date.now() + 5000,
      }

      return Response.json({ jsonrpc: '2.0', id: 1, result: { structuredContent } })
    }
    assert.equal(name, 'channel_post')
    assert.equal(args.channelId, channelId)
    assert.equal(args.text, `The doors open at noon\\. [1](<${citation}>)`)
    const sentAt = new Date().toISOString()

    posts.push({
      id: 'posted-response',
      role: 'user',
      parts: [{ type: 'text', text: args.text }],
      metadata: {
        version: 1,
        source: 'agent.thread',
        sentAt,
        sender: { type: 'agent', id: bot, displayName: 'Library Bot' },
      },
    })

    return Response.json({
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: '{"posted":true}' }] },
    })
  })

  try {
    await executeTurn(
      {
        account: 'fixture',
        identity,
        home: '',
        bytes: Buffer.alloc(0),
        binding,
        connection: { ...binding, key: async () => 'sk-ant-api-fixture' },
        session,
        check: () => assert.equal(session.histories.size, 0),
        tools: [],
      },
      {
        conversation: bot,
        model,
        revision,
        prompt: prior,
        systemPrompt: prior,
        text: () => assert.fail('the search reply belongs in the chat, not the worker transcript'),
        access: {
          team,
          chat: bot,
          instanceId: scope.connection,
          token,
          cancel: () => assert.fail('the search turn must not be cancelled'),
        },
        tools: chatTools(server, { NUPHOS_TEAM_ID: team, NUPHOS_SESSION_ID: bot }, token),
      },
      { currentBinding: async () => binding, monitorAccount: () => new AbortController().signal },
    )
  } finally {
    fetch.mockRestore()
  }
  assert.deepEqual(fetches, ['engine_public_search', 'provider', 'channel_post'])
  assert.equal(session.histories.size, 0)
  const [message, ...repeated] = posts

  assert.ok(message)
  assert.deepEqual(repeated, [])
  const html = renderToStaticMarkup(
    <ChannelMessage
      message={message}
      at={Date.now()}
      first={false}
      fresh={false}
      viewerId={payer}
      teamId={team}
      links={{ channelId, renderLink: () => null }}
      onOpenBot={() => assert.fail('rendering the post must not open the Agent')}
    />,
  )

  assert.match(html, /The doors open at noon\./u)
  assert.match(html, /<a\b[^>]*href="https:\/\/library\.example\/hours"[^>]*>1<\/a>/u)
  assert.doesNotMatch(html, /denied\.example/u)
})
