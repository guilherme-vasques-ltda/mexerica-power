import { describe, expect, test } from 'bun:test'

import {
  MAX_PROMPT_TEXT,
  clearMcpPromptsCacheForTest,
  flattenPromptMessages,
  getCachedMcpPrompts,
  getRemoteMcpPrompt,
  invalidateMcpPromptsCache,
  listRemoteMcpPrompts,
} from './prompts-client'

import type { McpPost } from '@/lib/mcp/remote-declaration'

describe('listRemoteMcpPrompts', () => {
  test('returns empty array when server does not advertise prompts capability', async () => {
    const methods: string[] = []
    const post: McpPost = async (_url, _headers, body) => {
      const rpc = body as { id?: number; method: string }

      methods.push(rpc.method)
      if (rpc.method === 'initialize') {
        return {
          status: 200,
          contentType: 'application/json',
          text: JSON.stringify({
            jsonrpc: '2.0',
            id: rpc.id,
            result: { protocolVersion: '2025-11-25', capabilities: { tools: {} } },
          }),
        }
      }
      if (rpc.method === 'notifications/initialized') {
        return { status: 202, contentType: 'application/json', text: '' }
      }
      throw new Error(`Unexpected call: ${rpc.method}`)
    }

    const res = await listRemoteMcpPrompts(
      { serverId: 's1', serverName: 'github', url: 'https://mcp.example.com', headers: [] },
      post,
    )

    expect(res).toEqual([])
    expect(methods).not.toContain('prompts/list')
  })

  test('paginates prompts/list and detects cursor loops', async () => {
    const post: McpPost = async (_url, headers, body) => {
      const rpc = body as { id?: number; method: string; params?: { cursor?: string } }

      if (rpc.method === 'initialize') {
        return {
          status: 200,
          contentType: 'application/json',
          sessionId: 'sess-1',
          text: JSON.stringify({
            jsonrpc: '2.0',
            id: rpc.id,
            result: { protocolVersion: '2025-11-25', capabilities: { prompts: {} } },
          }),
        }
      }
      if (rpc.method === 'notifications/initialized') {
        return { status: 202, contentType: 'application/json', text: '' }
      }
      expect(headers['mcp-session-id']).toBe('sess-1')
      if (!rpc.params?.cursor) {
        return {
          status: 200,
          contentType: 'application/json',
          text: JSON.stringify({
            jsonrpc: '2.0',
            id: rpc.id,
            result: {
              prompts: [
                {
                  name: 'review-pr',
                  title: 'Review PR',
                  description: 'Review pull request',
                  arguments: [{ name: 'pr', required: true }],
                },
              ],
              nextCursor: 'p2',
            },
          }),
        }
      }

      return {
        status: 200,
        contentType: 'application/json',
        text: JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            prompts: [{ name: 'triage', arguments: [] }],
          },
        }),
      }
    }

    const res = await listRemoteMcpPrompts(
      { serverId: 's1', serverName: 'github', url: 'https://mcp.example.com', headers: [] },
      post,
    )

    expect(res).toHaveLength(2)
    expect(res[0]).toMatchObject({ serverId: 's1', serverName: 'github', name: 'review-pr' })
    expect(res[1]).toMatchObject({ name: 'triage' })

    const loopingPost: McpPost = async (_u, _h, body) => {
      const rpc = body as { id?: number; method: string }

      if (rpc.method === 'initialize') {
        return {
          status: 200,
          contentType: 'application/json',
          text: JSON.stringify({
            jsonrpc: '2.0',
            id: rpc.id,
            result: { protocolVersion: '2025-11-25', capabilities: { prompts: {} } },
          }),
        }
      }
      if (rpc.method === 'notifications/initialized') {
        return { status: 202, contentType: 'application/json', text: '' }
      }

      return {
        status: 200,
        contentType: 'application/json',
        text: JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          result: { prompts: [{ name: 'a' }], nextCursor: 'same-cursor' },
        }),
      }
    }

    await expect(
      listRemoteMcpPrompts(
        { serverId: 's1', serverName: 'github', url: 'https://mcp.example.com', headers: [] },
        loopingPost,
      ),
    ).rejects.toThrow('cursor repeated')
  })
})

describe('getRemoteMcpPrompt & flattenPromptMessages', () => {
  test('flattens text and resource.text blocks, counts omitted media, and truncates at 20000 chars', () => {
    const out = flattenPromptMessages([
      { role: 'user', content: { type: 'text', text: 'First block' } },
      {
        role: 'user',
        content: [
          { type: 'image', data: 'abc', mimeType: 'image/png' },
          { type: 'resource', resource: { uri: 'file:///a.txt', text: 'Resource line' } },
          { type: 'resource', resource: { uri: 'file:///b.bin', blob: 'AQID' } },
        ],
      },
    ])

    expect(out).toEqual({
      text: 'First block\n\nResource line',
      omitted: 2,
      truncated: false,
    })

    const long = flattenPromptMessages([
      { role: 'user', content: [{ type: 'text', text: 'x'.repeat(MAX_PROMPT_TEXT + 50) }] },
    ])

    expect(long.truncated).toBe(true)
    expect(Array.from(long.text)).toHaveLength(MAX_PROMPT_TEXT)
    expect(() => flattenPromptMessages([])).toThrow('empty')
  })

  test('validates arguments and expands remote prompt', async () => {
    const post: McpPost = async (_url, _headers, body) => {
      const rpc = body as {
        id?: number
        method: string
        params?: { name?: string; arguments?: Record<string, string> }
      }

      if (rpc.method === 'initialize') {
        return {
          status: 200,
          contentType: 'application/json',
          text: JSON.stringify({
            jsonrpc: '2.0',
            id: rpc.id,
            result: { protocolVersion: '2025-11-25', capabilities: { prompts: {} } },
          }),
        }
      }
      if (rpc.method === 'notifications/initialized') {
        return { status: 202, contentType: 'application/json', text: '' }
      }

      return {
        status: 200,
        contentType: 'application/json',
        text: JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            description: 'PR Review',
            messages: [
              {
                role: 'user',
                content: [{ type: 'text', text: `Review #${rpc.params?.arguments?.pr}` }],
              },
            ],
          },
        }),
      }
    }

    await expect(
      getRemoteMcpPrompt(
        { url: 'https://mcp.example.com', headers: [] },
        'review',
        {
          pr: 'x'.repeat(2001),
        },
        post,
      ),
    ).rejects.toThrow('exceeds 2000')

    const expanded = await getRemoteMcpPrompt(
      { url: 'https://mcp.example.com', headers: [] },
      'review',
      { pr: '42' },
      post,
    )

    expect(expanded).toEqual({
      description: 'PR Review',
      text: 'Review #42',
      omitted: 0,
      truncated: false,
    })
  })

  test('caches per team/server/updatedAt and invalidates cleanly', async () => {
    clearMcpPromptsCacheForTest()
    let calls = 0
    const load = async () => {
      calls++

      return [{ serverId: 's1', serverName: 'gh', name: `p${String(calls)}`, arguments: [] }]
    }

    const a = await getCachedMcpPrompts('t1', 's1', 100, load, 1000)
    const b = await getCachedMcpPrompts('t1', 's1', 100, load, 2000)

    expect(a).toEqual(b)
    expect(calls).toBe(1)

    invalidateMcpPromptsCache('t1', 's1')
    const c = await getCachedMcpPrompts('t1', 's1', 100, load, 3000)

    expect(c[0]?.name).toBe('p2')
    expect(calls).toBe(2)
  })
})
