import { describe, expect, test } from 'bun:test'

import { parsePlanUpdate } from './plan-update'
import { isToolSearchTitle, parseToolUpdate, prettifyToolTitle } from './preview-agent-update'

describe('prettifyToolTitle', () => {
  test('renders MCP tool ids as "server: tool"', () => {
    expect(prettifyToolTitle('mcp__nuphos-credentials__list_credentials')).toBe(
      'nuphos-credentials: list_credentials',
    )
    expect(prettifyToolTitle('select:mcp__nuphos-credentials__get_credential')).toBe(
      'nuphos-credentials: get_credential',
    )
  })

  test('leaves ordinary titles alone', () => {
    expect(prettifyToolTitle('Check if Linode CLI is installed')).toBe(
      'Check if Linode CLI is installed',
    )
    expect(prettifyToolTitle('Terminal')).toBe('Terminal')
    expect(prettifyToolTitle('mcp__broken')).toBe('mcp__broken')
  })

  test('prefers the MCP input description over the tool name', () => {
    const update = parseToolUpdate('tc-2', {
      title: 'mcp__nuphos-credentials__get_credential',
      status: 'pending',
      rawInput: { provider: 'aws', id: 'role-1', description: '取得 AWS 帳單查詢用的憑證' },
    })

    expect(update).toMatchObject({ title: '取得 AWS 帳單查詢用的憑證' })
  })

  test('never lifts a description from non-MCP tools', () => {
    const update = parseToolUpdate('tc-3', {
      title: 'which aws',
      status: 'pending',
      rawInput: { command: 'which aws', description: 'Check if AWS CLI is installed' },
    })

    expect(update).toMatchObject({ title: 'which aws' })
  })

  test('flags deferred-tool lookups as plumbing', () => {
    expect(isToolSearchTitle('select:mcp__nuphos-credentials__get_credential')).toBe(true)
    expect(isToolSearchTitle('nuphos-credentials: get_credential')).toBe(false)
  })

  test('parseToolUpdate applies the prettified title', () => {
    const update = parseToolUpdate('tc-1', {
      title: 'mcp__nuphos-credentials__get_credential',
      status: 'completed',
    })

    expect(update).toMatchObject({ title: 'nuphos-credentials: get_credential' })
  })

  test("parseToolUpdate surfaces a terminal embed's terminalId", () => {
    const update = parseToolUpdate('tc-4', {
      title: 'ls -la',
      status: 'in_progress',
      content: [{ type: 'terminal', terminalId: 'term-1' }],
    })

    expect(update).toMatchObject({ terminalId: 'term-1' })
  })

  test('parseToolUpdate omits terminalId when there is no terminal embed', () => {
    const update = parseToolUpdate('tc-5', {
      title: 'ls -la',
      status: 'in_progress',
      content: [{ type: 'content', content: { type: 'text', text: 'done' } }],
    })

    expect(update).not.toHaveProperty('terminalId')
  })

  test('parseToolUpdate attributes a sub-agent step to its spawning call', () => {
    const update = parseToolUpdate('child-1', {
      title: 'Read',
      status: 'in_progress',
      rawInput: { path: 'flag.ts' },
      _meta: { claudeCode: { toolName: 'Read', parentToolUseId: 'task-1' } },
    })

    expect(update).toMatchObject({ parentToolUseId: 'task-1' })
    expect(update).not.toHaveProperty('subagent')
  })

  test('parseToolUpdate marks the call that spawned a sub-agent', () => {
    const update = parseToolUpdate('task-1', {
      title: 'find the flag',
      status: 'pending',
      _meta: { claudeCode: { toolName: 'Task', subagent: true } },
    })

    expect(update).toMatchObject({ subagent: true })
    expect(update).not.toHaveProperty('parentToolUseId')
  })

  test('parseToolUpdate ignores malformed or foreign sub-agent metadata', () => {
    const malformed = parseToolUpdate('tc-6', {
      title: 'Read',
      status: 'in_progress',
      _meta: { claudeCode: { parentToolUseId: 42, subagent: 'yes' } },
    })
    const foreign = parseToolUpdate('tc-7', {
      title: 'Read',
      status: 'in_progress',
      _meta: { codex: { parentToolUseId: 'task-1' } },
    })

    expect(malformed).not.toHaveProperty('parentToolUseId')
    expect(malformed).not.toHaveProperty('subagent')
    expect(foreign).not.toHaveProperty('parentToolUseId')
  })

  // Everything keyed on a tool's name — the unattended rules, the desktop's cards, the
  // step title — would otherwise see every Antigravity call as the dispatcher (#5108).
  test.each(['Run mcp_nuphos-tools_nuphos_tool', 'mcp__nuphos-tools__nuphos_tool'])(
    'a dispatched call titled %s reads as a call to the tool it ran',
    (title) => {
      const update = parseToolUpdate('tc-9', {
        title,
        status: 'pending',
        rawInput: {
          tool: 'render_artifact',
          arguments: { label: 'Showing the report', html: '<p/>' },
        },
      })

      expect(update).toMatchObject({
        mcpToolId: 'mcp__nuphos-tools__render_artifact',
        rawInput: { label: 'Showing the report', html: '<p/>' },
        title: 'Showing the report',
      })
    },
  )

  test.each(['Run mcp_nuphos-tools_nuphos_tool', 'mcp__nuphos-tools__nuphos_tool'])(
    "reading a schema titled %s runs nothing, so it stays the dispatcher's own call",
    (title) => {
      const update = parseToolUpdate('tc-10', {
        title,
        status: 'pending',
        rawInput: { tool: 'channel_post' },
      })

      expect(update).toMatchObject({
        mcpToolId: 'mcp__nuphos-tools__nuphos_tool',
        rawInput: { tool: 'channel_post' },
      })
    },
  )

  test('a normal tool update parses exactly as before', () => {
    const update = parseToolUpdate('tc-8', {
      title: 'Read',
      status: 'completed',
      rawInput: { path: 'x' },
      rawOutput: 'ok',
    })

    expect(update).toEqual({
      kind: 'tool',
      toolCallId: 'tc-8',
      title: 'Read',
      status: 'completed',
      rawInput: { path: 'x' },
      rawOutput: 'ok',
    })
  })
})

describe('parsePlanUpdate', () => {
  const entry = (status: string, content = 'Step') => ({ content, status, priority: 'medium' })

  test("keeps each step's text and status in order, and drops the rest", () => {
    expect(
      parsePlanUpdate({ entries: [entry('completed', 'A'), entry('in_progress', 'B')] }),
    ).toEqual({
      kind: 'agent',
      update: {
        kind: 'plan',
        entries: [
          { content: 'A', status: 'completed' },
          { content: 'B', status: 'in_progress' },
        ],
      },
    })
  })

  test('an empty list is a cleared list; anything unreadable is ignored', () => {
    expect(parsePlanUpdate({ entries: [] })).toEqual({
      kind: 'agent',
      update: { kind: 'plan', entries: [] },
    })
    expect(parsePlanUpdate({})).toBeNull()
    expect(parsePlanUpdate({ entries: [entry('started')] })).toBeNull()
    expect(parsePlanUpdate({ entries: [{ status: 'pending' }] })).toBeNull()
    expect(parsePlanUpdate({ entries: [{ content: 4, status: 'pending' }] })).toBeNull()
  })

  test("a sub-agent's list is not the agent's", () => {
    expect(
      parsePlanUpdate({
        entries: [entry('pending')],
        _meta: { claudeCode: { parentToolUseId: 'toolu-1' } },
      }),
    ).toBeNull()
  })

  test('hides a step that carries a credential before it is stored, the way the desktop hides it', () => {
    const parsed = parsePlanUpdate({
      entries: [
        entry('pending', 'Guardar a senha: hunter2 no cofre'),
        entry('pending', 'Pedir a senha ao Rui'),
        entry('pending', `Chamar a API com sk-${'a1B2c3D4e5'.repeat(8)}`),
      ],
    })
    const entries = (parsed?.update as { entries: { content: string }[] }).entries

    expect(entries.map((item) => item.content)).toEqual([
      '[•••]',
      'Pedir a senha ao Rui',
      'Chamar a API com [REDACTED:api-key]',
    ])
  })

  test('a step above the safe reading size is hidden whole, with no start of it left', () => {
    const key = `sk-${'a1B2c3D4e5'.repeat(8)}`
    const contents = (
      parsePlanUpdate({
        entries: [
          entry('pending', `${'x'.repeat(1960)} ${key}`),
          entry('pending', `${'y'.repeat(1990)} ${key}`),
          entry('pending', `${key.slice(0, 40)} ${'z'.repeat(2500)}`),
          entry('pending', 'z'.repeat(2001)),
          entry('pending', 'Passo curto'),
        ],
      })!.update as { entries: { content: string }[] }
    ).entries.map((item) => item.content)

    expect(contents).toEqual(['[•••]', '[•••]', '[•••]', '[•••]', 'Passo curto'])
  })

  test('a secret across the display cut is cleaned whole before the cut, and a long plain step is only cut', () => {
    const key = `sk-${'a1B2c3D4e5'.repeat(8)}`
    const entries = (
      parsePlanUpdate({
        entries: [
          entry('pending', `${'x'.repeat(190)} ${key}`),
          entry('pending', `${'x'.repeat(170)} Usar a chave ${key} agora`),
          entry('pending', 'w'.repeat(2000)),
        ],
      })!.update as { entries: { content: string }[] }
    ).entries.map((item) => item.content)

    for (const content of entries) {
      expect(content).not.toContain('sk-')
      expect(content).not.toContain('a1B2c3D4')
      expect(Array.from(content).length).toBeLessThanOrEqual(200)
    }
    expect(entries[2]).toBe('w'.repeat(200))
  })

  test('a step a runtime ended without finishing keeps its word', () => {
    expect(
      (parsePlanUpdate({ entries: [entry('cancelled', 'A')] })!.update as { entries: unknown[] })
        .entries,
    ).toEqual([{ content: 'A', status: 'cancelled' }])
  })
})
