// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { Rejected } from './adapter'
import { createParadevAdapter, createT3Adapter } from './mcp'

import type { Remote, Target } from './adapter'
import type { McpTransport } from './mcp-transport'

const token = 'test-oauth-token'
const apiKey = 'sk_live_mock_only'
const endpoint = 'https://test-environment.t3coderelay.com/mcp'
const t3Target: Target = { provider: 't3', project: 'project-1', endpoint }
const hostTarget: Target = {
  provider: 'paradev',
  project: 'project-1',
  host: 'host-1',
  agent: 'codex',
}
const workspaceId = 'c0d677bc-d5d0-41a6-bdae-2c2c6de3cf53'
const remote: Remote = { id: 'thread-1', runId: 'run-1', status: 'running' }

type Call = { name: string; arguments: Record<string, unknown> }
function harness(result: (call: Call) => unknown) {
  const calls: Call[] = []
  const requests: { url: string; headers: Headers; method: string }[] = []
  const transport: McpTransport = async (url, init) => {
    const body = JSON.parse(init.body) as { id?: number; method: string; params: Call }

    requests.push({ url, headers: init.headers, method: body.method })
    if (body.method === 'notifications/initialized') return new Response(null, { status: 202 })
    let value: unknown = { protocolVersion: '2025-03-26' }

    if (body.method === 'tools/call') {
      calls.push(body.params)
      value = { structuredContent: await result(body.params) }
    }

    return Response.json(
      { jsonrpc: '2.0', id: body.id, result: value },
      { headers: { 'Mcp-Session-Id': 'session-safe' } },
    )
  }

  return { calls, requests, transport }
}

describe('T3 native adapter', () => {
  test('verifies project without writes; bearer and session stay server-side', async () => {
    const h = harness(() => ({ id: 'project-1' }))
    const description = await createT3Adapter(h.transport).verify(t3Target, token)

    expect(description).toContain('project-1')
    expect(description).not.toContain(token)
    expect(h.calls.map((call) => call.name)).toEqual(['t3_project_read'])
    expect(h.requests[2]?.headers.get('Authorization')).toBe(`Bearer ${token}`)
    expect(h.requests[2]?.headers.get('Mcp-Session-Id')).toBe('session-safe')
  })
  test('launch sends a prompt as data and an isolated worktree', async () => {
    const h = harness(() => ({ threadId: 'thread-1', runId: 'run-1', status: 'running' }))

    expect(
      await createT3Adapter(h.transport).launch(
        { ...t3Target, branch: 'origin/main' },
        token,
        'Fix $(never execute)',
        'request-1',
      ),
    ).toEqual(remote)
    expect(h.calls[0]).toEqual({
      name: 't3_thread_launch',
      arguments: {
        projectId: 'project-1',
        title: 'Mexerica request-1',
        message: 'Fix $(never execute)',
        clientRequestId: 'request-1',
        workspaceStrategy: { type: 'worktree', baseRef: 'origin/main' },
      },
    })
  })
  test('reads status and sanitizes assistant result', async () => {
    const h = harness(() => ({
      thread: {
        threadId: remote.id,
        projectId: t3Target.project,
        status: 'completed',
        latestRunId: 'run-1',
        runCount: 1,
      },
      items: [
        { type: 'assistant_message', text: `Done ${token} sk_live_secret` },
        { type: 'user_message', text: 'private user request' },
      ],
    }))
    const adapter = createT3Adapter(h.transport)
    const result = await adapter.status(t3Target, token, remote, true)

    expect(result.status).toBe('completed')
    expect(result.summary).toBe('Done [redacted] [redacted]')
    expect((await adapter.status(t3Target, token, remote, false)).summary).toBeUndefined()
  })
  test('keeps the receipt when the run id carries the encoded thread id', async () => {
    const threadId = 'mcp:launch:9f3d4e61'
    const runId = 'run:thread:mcp%3Alaunch%3A9f3d4e61:ordinal:1'
    const h = harness((call) =>
      call.name === 't3_thread_read'
        ? {
            thread: {
              threadId,
              projectId: t3Target.project,
              status: 'running',
              latestRunId: runId,
            },
            items: [],
          }
        : { threadId, runId, status: 'preparing' },
    )
    const adapter = createT3Adapter(h.transport)
    const sent = await adapter.launch(t3Target, token, 'Fix', 'request-1')

    expect(sent).toEqual({ id: threadId, runId, status: 'running' })
    expect((await adapter.status(t3Target, token, sent, false)).runId).toBe(runId)
    await adapter.stop!(t3Target, token, sent)
    expect(h.calls.at(-1)?.arguments).toEqual({ threadId, runId })
  })
  test('follow-up and stop use explicit message/interrupt tools', async () => {
    const h = harness((call) => ({
      threadId: remote.id,
      runId: call.name === 't3_thread_send' ? 'run-2' : remote.runId,
      status: call.name === 't3_thread_send' ? 'queued' : 'interrupt_requested',
    }))
    const adapter = createT3Adapter(h.transport)
    const sent = await adapter.followUp!(t3Target, token, remote, 'Continue', 'request-2')

    expect(sent).toEqual({
      id: remote.id,
      runId: 'run-2',
      status: 'running',
      remoteQueued: true,
    })
    const stopped = await adapter.stop!(t3Target, token, remote)

    expect(stopped.status).toBe('unknown')
    expect(h.calls).toEqual([
      {
        name: 't3_thread_send',
        arguments: {
          threadId: remote.id,
          message: 'Continue',
          mode: 'queue',
          clientRequestId: 'request-2',
        },
      },
      { name: 't3_thread_interrupt', arguments: { threadId: remote.id, runId: remote.runId } },
    ])
  })
  test('a follow-up with no new run id stays unconfirmed', async () => {
    for (const runId of [undefined, remote.runId]) {
      const h = harness(() => ({ threadId: remote.id, runId, status: 'running' }))
      const adapter = createT3Adapter(h.transport)
      const outcome = await adapter.followUp!(t3Target, token, remote, 'Continue', 'request-2')

      expect(outcome).toMatchObject({ id: remote.id, runId: remote.runId, status: 'unknown' })
      expect(h.calls).toHaveLength(1)
    }
  })
  test('interrupts only a known run and keeps its receipt in an ambiguous response', async () => {
    const h = harness(() => ({ threadId: remote.id, runId: 'other-run', status: 'interrupted' }))
    const adapter = createT3Adapter(h.transport)

    await expect(adapter.stop!(t3Target, token, { ...remote, runId: undefined })).rejects.toThrow(
      'Invalid run identifier',
    )
    expect(h.calls).toHaveLength(0)
    const stopped = await adapter.stop!(t3Target, token, remote)

    expect(stopped).toMatchObject({ id: remote.id, runId: remote.runId, status: 'unknown' })
    expect(h.calls).toEqual([
      { name: 't3_thread_interrupt', arguments: { threadId: remote.id, runId: remote.runId } },
    ])
  })
  test('transport failure after dispatch returns unknown and never retries', async () => {
    const h = harness(() => {
      throw new Error(`Network ${token}`)
    })
    const result = await createT3Adapter(h.transport).launch(t3Target, token, 'Fix', 'request-1')

    expect(result).toMatchObject({ id: 'request-1', status: 'unknown' })
    expect(result.summary).not.toContain(token)
    expect(h.calls).toHaveLength(1)
  })
  test('malformed mutation response is unknown, not a rejection', async () => {
    const h = harness(() => ({ threadId: '../../etc', status: 'completed' }))

    expect(
      (await createT3Adapter(h.transport).launch(t3Target, token, 'Fix', 'request-1')).status,
    ).toBe('unknown')
    expect(h.calls).toHaveLength(1)
  })
  test('rejects mismatched project on status', async () => {
    const h = harness(() => ({
      thread: { threadId: remote.id, projectId: 'other', status: 'running' },
      items: [],
    }))

    await expect(
      createT3Adapter(h.transport).status(t3Target, token, remote, false),
    ).rejects.toThrow('mismatch')
  })
  test.each([
    'http://test.t3coderelay.com/mcp',
    'https://localhost/mcp',
    'https://127.0.0.1/mcp',
    'https://test.t3coderelay.com.evil.test/mcp',
    'https://nested.test.t3coderelay.com/mcp',
    'https://user:pass@test.t3coderelay.com/mcp',
    'https://test.t3coderelay.com/mcp?token=secret',
    'https://test.t3coderelay.com:444/mcp',
    'https://test.t3coderelay.com/mcp#fragment',
    'https://test.t3coderelay.com/other',
  ])('rejects untrusted endpoint %s', (url) => {
    expect(() => createT3Adapter().validate({ ...t3Target, endpoint: url })).toThrow(Rejected)
  })
  test('rejects bad input before transport', async () => {
    const h = harness(() => ({}))
    const adapter = createT3Adapter(h.transport)

    await expect(adapter.launch(t3Target, token, ' ', 'request-1')).rejects.toThrow(Rejected)
    await expect(adapter.launch(t3Target, 'bad\nheader', 'fix', 'request-1')).rejects.toThrow(
      Rejected,
    )
    expect(() => adapter.validate({ ...t3Target, agent: 'codex' })).toThrow(Rejected)
    expect(() => adapter.validate({ ...t3Target, branch: '../main' })).toThrow(Rejected)
    expect(h.requests).toHaveLength(0)
  })
})

describe('Paradev native adapter', () => {
  test('verifies host project and cloud environment with read-only tools', async () => {
    const h = harness(() => ({ result: [{ id: 'project-1' }] }))
    const adapter = createParadevAdapter(h.transport)

    await adapter.verify(hostTarget, apiKey)
    await adapter.verify({ ...hostTarget, host: 'cloud' }, apiKey)
    expect(h.calls).toEqual([
      { name: 'projects_list', arguments: { hostId: 'host-1' } },
      { name: 'environments_list', arguments: {} },
    ])
    expect(h.requests.every((request) => request.url === 'https://api.paradev.com/mcp')).toBe(true)
  })
  test('creates a host workspace and captures the agent session', async () => {
    const h = harness(() => ({
      workspace: { id: workspaceId },
      agents: [{ ok: true, kind: 'terminal', sessionId: 'session-1' }],
    }))

    expect(
      await createParadevAdapter(h.transport).launch(hostTarget, apiKey, 'Fix', 'request-1'),
    ).toEqual({ id: workspaceId, runId: 'terminal:session-1', status: 'running' })
    expect(h.calls[0]?.arguments).toEqual({
      hostId: 'host-1',
      projectId: 'project-1',
      name: 'Mexerica request-1',
      agents: [{ agent: 'codex', prompt: 'Fix' }],
    })
  })
  test('creates a cloud workspace with environment, never host-only fields', async () => {
    const h = harness(() => ({ id: workspaceId, status: 'provisioning' }))

    expect(
      await createParadevAdapter(h.transport).launch(
        { ...hostTarget, host: 'cloud', branch: 'main' },
        apiKey,
        'Fix',
        'request-1',
      ),
    ).toEqual({ id: workspaceId, status: 'running' })
    expect(h.calls[0]?.arguments).toEqual({
      environment: 'project-1',
      name: 'Mexerica request-1',
      baseBranch: 'main',
      agents: [{ agent: 'codex', prompt: 'Fix' }],
    })
  })
  test('reports partial creation without re-launching a failed agent', async () => {
    const h = harness(() => ({
      workspace: { id: workspaceId },
      agents: [{ ok: false, error: apiKey }],
    }))

    expect(
      await createParadevAdapter(h.transport).launch(hostTarget, apiKey, 'Fix', 'request-1'),
    ).toEqual({ id: workspaceId, status: 'failed' })
    expect(h.calls).toHaveLength(1)
  })
  test('polls agent and reads transcript without terminal input', async () => {
    const h = harness((call) => {
      if (call.name === 'workspaces_get') return { id: workspaceId, projectId: hostTarget.project }
      if (call.name === 'agents_wait') return { state: 'idle' }

      return { text: `Done ${apiKey}` }
    })
    const adapter = createParadevAdapter(h.transport)
    const result = await adapter.status(
      hostTarget,
      apiKey,
      { id: workspaceId, runId: 'terminal:session-1', status: 'running' },
      true,
    )

    expect(result).toMatchObject({ status: 'completed', summary: 'Done [redacted]' })
    expect(h.calls.map((call) => call.name)).toEqual([
      'workspaces_get',
      'agents_wait',
      'agents_read',
    ])
    expect('followUp' in adapter).toBe(false)
    expect('stop' in adapter).toBe(false)
  })
  test.each([
    ['working', 'running'],
    ['needs_input', 'waiting'],
    ['idle', 'unknown'],
    [null, 'unknown'],
  ] as const)(
    'a wait that fails on a workspace that says %s reads as %s',
    async (agentStatus, status) => {
      const h = harness((call) => {
        if (call.name === 'agents_wait') throw new Error('timed out')

        return { id: workspaceId, agentStatus }
      })

      expect(
        await createParadevAdapter(h.transport).status(
          hostTarget,
          apiKey,
          { id: workspaceId, runId: 'chat:s1', status: 'running' },
          false,
        ),
      ).toEqual({ id: workspaceId, runId: 'chat:s1', status })
    },
  )
  test('a host agent that has not settled is asked whether it is working', async () => {
    const h = harness((call) => {
      if (call.name === 'workspaces_get') return { id: workspaceId, projectId: hostTarget.project }
      if (call.arguments.until === 'working') return { state: 'working' }
      throw new Error('timed out')
    })

    expect(
      (
        await createParadevAdapter(h.transport).status(
          hostTarget,
          apiKey,
          { id: workspaceId, runId: 'terminal:session-1', status: 'running' },
          false,
        )
      ).status,
    ).toBe('running')
  })
  test.each([
    ['review', 'completed'],
    ['permission', 'waiting'],
    ['failed', 'failed'],
  ] as const)('a cloud agent reported as %s reads as %s', async (agentStatus, status) => {
    const h = harness(() => ({ id: workspaceId, status: 'ready', agentStatus }))

    expect(
      (
        await createParadevAdapter(h.transport).status(
          { ...hostTarget, host: 'cloud' },
          apiKey,
          { id: workspaceId, status: 'running' },
          false,
        )
      ).status,
    ).toBe(status)
  })
  test('cloud machine awake is not evidence that an agent finished', async () => {
    const h = harness(() => ({ id: workspaceId, status: 'awake', agentStatus: null }))

    expect(
      (
        await createParadevAdapter(h.transport).status(
          { ...hostTarget, host: 'cloud' },
          apiKey,
          { id: workspaceId, status: 'running' },
          false,
        )
      ).status,
    ).toBe('unknown')
  })
  test('rejects bad credentials, cloud agents and endpoint overrides', async () => {
    const h = harness(() => ({}))
    const adapter = createParadevAdapter(h.transport)

    await expect(adapter.verify(hostTarget, token)).rejects.toThrow(Rejected)
    expect(() => adapter.validate({ ...hostTarget, host: 'cloud', agent: 'shell' })).toThrow(
      Rejected,
    )
    expect(() => adapter.validate({ ...hostTarget, endpoint })).toThrow(Rejected)
    expect(h.requests).toHaveLength(0)
  })
})
