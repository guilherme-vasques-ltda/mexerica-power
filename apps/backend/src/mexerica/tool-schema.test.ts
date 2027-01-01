import { ToolSchema } from '@modelcontextprotocol/core'
import { describe, expect, spyOn, test } from 'bun:test'
import { z } from 'zod'

import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { handleMcpMessage } from '@/lib/mcp/protocol'

import { everyTool } from './every-tool-test-support'
import { acceptedTools } from './tool-schema'

import type { Listed } from './every-tool-test-support'

const refusal = (tool: Listed) => {
  const checked = ToolSchema.safeParse(tool)

  if (!checked.success) return `${tool.name}: ${checked.error.issues[0]?.path.join('.')}`
  const union = ['oneOf', 'anyOf', 'allOf'].find((key) => key in tool.inputSchema!)

  return union && `${tool.name}: ${union} at the root`
}

describe('the tools a client is told about', () => {
  test('all have an input that Claude Code and the model API take', async () => {
    const tools = await everyTool()
    const names = new Set(tools.map(({ name }) => name))

    for (const name of [
      'berga_method',
      'calendar_events',
      'calendly_accounts',
      'check_in',
      'create_thread',
      'linear_accounts',
      'local_browser',
      'mcp_call',
      'otto_accounts',
      'routine_connection',
      'skyberga_steps',
      'todoist_tasks',
      'treg_call',
    ])
      expect(names).toContain(name)
    expect(tools.map(refusal).filter(Boolean)).toEqual([])
  })

  test('one a client would refuse is left out and logged, and the others still go', async () => {
    const good = { name: 'good', inputSchema: { type: 'object' } }
    const bad = [
      { name: 'no_type', inputSchema: { oneOf: [{ type: 'object' }] } },
      { name: 'union', inputSchema: { type: 'object', anyOf: [{ type: 'object' }] } },
      { name: 'no_input' },
      null,
    ]
    const logged = spyOn(console, 'error').mockImplementation(() => {})

    try {
      const answer = await handleMcpMessage(
        { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        {},
        { serverName: 's', instructions: '', toolDefinitions: [...bad, good] },
      )

      expect(answer).toMatchObject({ result: { tools: [good] } })
      expect(acceptedTools(bad)).toEqual([])
      expect(logged.mock.calls.flat().join()).toContain('"tool":"no_type"')
    } finally {
      logged.mockRestore()
    }
  })
})

describe('an input with options', () => {
  test('becomes one object that says which fields go with each choice', () => {
    const input = z.discriminatedUnion('action', [
      z.strictObject({ action: z.literal('list') }),
      z.strictObject({ action: z.literal('read'), id: z.string(), page: z.number().optional() }),
      z.strictObject({ action: z.literal('find'), id: z.number() }),
    ])

    expect(toolInputJsonSchema(input)).toEqual({
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'read', 'find'],
          description: 'list: nothing else; read: id, page (optional); find: id',
        },
        id: { anyOf: [{ type: 'string' }, { type: 'number' }] },
        page: { type: 'number' },
      },
      required: ['action'],
      additionalProperties: false,
    })
  })

  test('any other root is still announced as an object, and the tool checks the rest', () => {
    const one = z.object({ a: z.string() })

    for (const input of [z.any(), z.string(), z.union([one, z.string()])])
      expect(toolInputJsonSchema(input)).toEqual({ type: 'object' })
    expect(toolInputJsonSchema(z.union([one, z.object({ b: z.string() })]))).toMatchObject({
      type: 'object',
      required: [],
    })
  })
})
