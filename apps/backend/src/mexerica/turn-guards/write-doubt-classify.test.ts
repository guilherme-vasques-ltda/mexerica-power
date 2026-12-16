import { describe, expect, test } from 'bun:test'

import {
  classifyPermissionTool,
  classifyToolUpdate,
  fingerprintToolInput,
  isIndeterminateConnectorOutput,
  isReadOnlyTool,
  summarizeRedactedArgs,
} from './write-doubt-classify'

describe('write-doubt classification', () => {
  test('classifies read-only native and nuphos tools accurately', () => {
    for (const tool of ['Read', 'Glob', 'Grep', 'LS', 'TodoRead', 'WebSearch', 'ToolSearch']) {
      expect(isReadOnlyTool({ canonicalTool: tool })).toBe(true)
    }
    for (const tool of ['channel_read', 'berga_overview', 'berga_directory', 'list_credentials']) {
      expect(isReadOnlyTool({ canonicalTool: tool })).toBe(true)
    }
    expect(isReadOnlyTool({ canonicalTool: 'select:mcp__x__y', title: 'select:mcp__x__y' })).toBe(
      true,
    )
    expect(isReadOnlyTool({ canonicalTool: 'nuphos_tool', rawInput: {} })).toBe(true)
    expect(isReadOnlyTool({ canonicalTool: 'custom_reader', toolKind: 'read' })).toBe(true)
    expect(isReadOnlyTool({ canonicalTool: 'composio_get', tags: ['readOnlyHint'] })).toBe(true)
  })

  test('fails closed to write for mutators, unknown MCP tools, and fetch/other kinds', () => {
    for (const tool of [
      'Bash',
      'Edit',
      'Write',
      'WebFetch',
      'local_exec',
      'local_terminal',
      'local_cua',
      'local_browser',
      'channel_post',
      'plugin_propose',
      'plugin_local_finish',
      'mcp__unknown__action',
    ]) {
      expect(isReadOnlyTool({ canonicalTool: tool })).toBe(false)
    }
    expect(isReadOnlyTool({ canonicalTool: 'Bash', toolKind: 'read' })).toBe(false)
    expect(isReadOnlyTool({ canonicalTool: 'custom', toolKind: 'other' })).toBe(false)
    expect(isReadOnlyTool({ canonicalTool: 'composio_act', tags: ['updateHint'] })).toBe(false)
  })

  test('normalizes ACP tool updates and permission requests identically', () => {
    const fromUpdate = classifyToolUpdate({
      title: 'mcp__nuphos-tools__channel_post',
      mcpToolId: 'mcp__nuphos-tools__channel_post',
      toolKind: 'other',
      rawInput: { channelId: 'c1', text: 'hello' },
    })
    const fromPermission = classifyPermissionTool({
      toolCallId: 'call-1',
      title: 'mcp__nuphos-tools__channel_post',
      toolKind: 'other',
      rawInput: { channelId: 'c1', text: 'hello' },
    })

    expect(fromUpdate.canonicalTool).toBe('channel_post')
    expect(fromPermission.canonicalTool).toBe('channel_post')
    expect(fromUpdate.isReadOnly).toBe(false)
    expect(fromPermission.isReadOnly).toBe(false)
    expect(fromUpdate.inputHash).toBe(fromPermission.inputHash)
  })

  test('redacts sensitive keys, strips controls, bounds depth and length', () => {
    const summary = summarizeRedactedArgs({
      command: 'curl https://api.test',
      apiKey: 'dummy-value-1',
      authorization: 'Bearer dummy-auth-value',
      nested: { password: 'pw', safe: 'ok\n\tline' },
    })

    expect(summary).toContain('[redacted]')
    expect(summary).not.toContain('dummy-value-1')
    expect(summary).not.toContain('dummy-auth-value')
    expect(summary).not.toContain('"pw"')
    expect(summary.length).toBeLessThanOrEqual(400)

    let deep: Record<string, unknown> = { leaf: 'x' }

    for (let i = 0; i < 40; i++) deep = { child: deep }
    expect(fingerprintToolInput(deep)).toHaveLength(16)
    expect(summarizeRedactedArgs(deep)).toContain('[truncated]')
  })

  test('detects indeterminate connector outputs', () => {
    expect(
      isIndeterminateConnectorOutput({
        structuredContent: {
          connectorDiagnostic: { category: 'outcome_unknown', appName: 'Slack' },
        },
      }),
    ).toBe(true)
    expect(isIndeterminateConnectorOutput({ code: 'composio_outcome_unknown' })).toBe(true)
    expect(
      isIndeterminateConnectorOutput({
        content: [{ type: 'text', text: '{"connectorDiagnostic":{"category":"outcome_unknown"}}' }],
      }),
    ).toBe(true)
    expect(isIndeterminateConnectorOutput({ ok: true })).toBe(false)
  })
})
