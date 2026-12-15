import { expect, test } from 'bun:test'

import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import {
  mintTriggerReadOnlyToken,
  verifyTriggerReadOnlyToken,
} from '@/lib/claude-code-preview/trigger-read-only-token'

import {
  READ_ONLY_TURN_MARK,
  readOnlyPermission,
  readOnlyRuntimeSupported,
} from './trigger-read-only'

const capabilities = (adapter: string) => ({
  agentCapabilities: {
    _meta: { 'dev.openab/adapterVersion': adapter, 'dev.openab/permissionRelay': true },
    mcpCapabilities: { http: true },
  },
})

test('only the isolated Claude Code profile qualifies', () => {
  const init = capabilities(`claude-agent-acp@1+${READ_ONLY_TURN_MARK}`)

  expect(readOnlyRuntimeSupported('claude-code', init)).toBe(true)
  expect(readOnlyRuntimeSupported('claude-code', capabilities('claude-agent-acp@1'))).toBe(false)
  for (const provider of [
    'codex',
    'opencode',
    'grok-build',
    'antigravity',
    'mexerica-engine',
    undefined,
  ])
    expect(readOnlyRuntimeSupported(provider, init)).toBe(false)
})

test('an approved read can receive permission once and other operations are refused', async () => {
  const options = [
    { kind: 'allow_always', optionId: 'permanent', name: 'Always allow' },
    { kind: 'allow_once', optionId: 'read', name: 'Allow once' },
    { kind: 'reject_once', optionId: 'deny', name: 'Deny' },
  ]
  const ask = (name?: string) =>
    readOnlyPermission({
      sessionId: 'isolated',
      options,
      toolCall: { name, toolCallId: 'tool', title: 'Read information' },
    })

  expect(await ask('mcp__mexerica-trigger-read-only__read_conversation')).toMatchObject({
    outcome: { optionId: 'read' },
  })
  for (const name of [
    undefined,
    'Bash',
    'mcp__mexerica-trigger-read-only__update_task',
    'mcp__external__read_conversation',
  ])
    expect(await ask(name)).toMatchObject({ outcome: { optionId: 'deny' } })
})

test('the restricted token is rejected by ordinary REST, vending, refresh and exchange verifiers', async () => {
  const token = await mintTriggerReadOnlyToken({
    sessionId: 'task',
    teamId: 'team',
    userId: 'owner',
    turnKey: 'turn',
  })
  const base = '/agent-sessions/task/teams/team'

  expect(verifyTriggerReadOnlyToken(token, `${base}/trigger-read-only-mcp`)?.readOnlyTurn).toBe(
    'turn',
  )
  expect(verifyPreviewMcpToken(token)).toBeNull()
  expect(verifyPreviewMcpToken(token, `${base}/mcp`)).toBeNull()
  expect(verifyPreviewMcpToken(token, `${base}/mcp-tools`)).toBeNull()
  expect(
    verifyTriggerReadOnlyToken(token, '/agent-sessions/other/teams/team/trigger-read-only-mcp'),
  ).toBeNull()
})
