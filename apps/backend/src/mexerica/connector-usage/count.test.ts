import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import { countConnectorCall, countNativeTools, countPluginExecute, countTeamMcp } from './count'

import type { CountDeps } from './count'
import type { ConnectorUse } from './store'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { AgentVars } from '@/routes/agent-sessions/shared'

const settled = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)))

function recorder(on = true) {
  const uses: ConnectorUse[] = []
  const deps: CountDeps = {
    enabled: () => on,
    record: (use) => {
      uses.push(use)

      return Promise.resolve()
    },
  }

  return { uses, deps }
}

const use = { userId: 'u1', origin: 'native', connector: 'github' } as const
const agent = { userId: 'guest', conversationOwnerUserId: 'owner', sessionId: 's' }
const rpc = (...messages: unknown[]) =>
  new TextEncoder().encode(JSON.stringify(messages.length === 1 ? messages[0] : messages))
const call = (id: number) => ({
  jsonrpc: '2.0',
  id,
  method: 'tools/call',
  params: { name: 'secret_tool', arguments: { q: 'private words' } },
})

describe('counting a connector call', () => {
  test('a call that ends counts as a use, one that throws as a failure, and the error goes on', async () => {
    const { uses, deps } = recorder()

    expect(await countConnectorCall(use, () => Promise.resolve(7), undefined, deps)).toBe(7)
    await expect(
      countConnectorCall(use, () => Promise.reject(new Error('down')), undefined, deps),
    ).rejects.toThrow('down')
    await settled()
    expect(uses.map((entry) => entry.ok)).toEqual([true, false])
  })

  test('off, nothing is recorded; a failing record never reaches the call', async () => {
    const off = recorder(false)

    await countConnectorCall(use, () => Promise.resolve(1), undefined, off.deps)
    await settled()
    expect(off.uses).toEqual([])
    const broken = { enabled: () => true, record: () => Promise.reject(new Error('db')) }

    expect(await countConnectorCall(use, () => Promise.resolve(1), undefined, broken)).toBe(1)
    await settled()
  })

  test('our tools: the owner is counted, errors are failures, other tools stay as they were', async () => {
    const { uses, deps } = recorder()
    const memory = () => Promise.resolve(toolResult({ saved: true }))
    const [module] = countNativeTools(
      [
        {
          definitions: [],
          handlers: () => ({
            linear_get_issue: () => Promise.resolve(toolResult({ title: 'private words' })),
            linear_comment: () => Promise.resolve(toolError('linear_failed')),
            slack_post: () => Promise.resolve(toolResult({ ok: false, errorCode: 'x' })),
            linear_accounts: () => Promise.resolve(toolResult({ accounts: [] })),
            save_memory: memory,
          }),
        },
      ],
      deps,
    )
    const tools = module!.handlers(agent as unknown as PreviewToolContext)

    for (const tool of Object.values(tools)) await tool({ q: 'private words' })
    await settled()
    expect(tools.save_memory).toBe(memory)
    expect(uses).toEqual([
      { userId: 'owner', origin: 'native', connector: 'linear', calls: 1, ok: true },
      { userId: 'owner', origin: 'native', connector: 'linear', calls: 1, ok: false },
      { userId: 'owner', origin: 'native', connector: 'slack', calls: 1, ok: false },
    ])
  })

  test('a team MCP server: only tool calls count, with no tool, content or server', async () => {
    const { uses, deps } = recorder()
    const ok = () => Promise.resolve(new Response('{}'))

    await countTeamMcp(agent, rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), ok, deps)
    await countTeamMcp(agent, undefined, ok, deps)
    await countTeamMcp(agent, rpc(call(1), call(2)), ok, deps)
    await countTeamMcp(
      agent,
      rpc(call(3)),
      () => Promise.resolve(new Response('', { status: 500 })),
      deps,
    )
    await settled()
    expect(uses).toEqual([
      { userId: 'owner', origin: 'mcp', connector: 'custom', calls: 2, ok: true },
      { userId: 'owner', origin: 'mcp', connector: 'custom', calls: 1, ok: false },
    ])
  })

  test('a team connector run through Plugins: refused before leaving is not a use', async () => {
    const { uses, deps } = recorder()
    const app = new Hono<{ Variables: AgentVars }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('agent', agent)
      await next()
    })
    app.use('*', countPluginExecute(deps))
    app.post('/trello-integrations/:id/execute', (c) => {
      if (c.req.param('id') === 'denied') throw new AppError(403, 'forbidden', 'no')
      if (c.req.param('id') === 'down') throw new AppError(502, 'trello_tool_failed', 'no')

      return c.json({ successful: true })
    })
    app.get('/plaud-accounts/:id/credentials', (c) => c.json({}))
    for (const id of ['a', 'denied', 'down'])
      await app.request(`/trello-integrations/${id}/execute`, { method: 'POST' })
    await app.request('/plaud-accounts/a/credentials')
    await settled()
    expect(uses.map((entry) => [entry.connector, entry.origin, entry.ok])).toEqual([
      ['trello', 'plugins', true],
      ['trello', 'plugins', false],
    ])
  })
})
