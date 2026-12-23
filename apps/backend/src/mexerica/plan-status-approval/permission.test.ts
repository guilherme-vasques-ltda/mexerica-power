import { expect, test } from 'bun:test'

import { appClick } from '../berga/autonomy-read-click'

import { calledToolUse, withPlanStatus } from './execution'
import { planStatusPermissions } from './permission'

import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolHandler } from '@/lib/mcp/protocol'
import type { Permission } from '../berga/autonomy-read'

const planId = '10000000-0000-4000-8000-000000000001'
const consent = '30000000-0000-4000-8000-000000000003'
const turn = { teamId: 'team', userId: 'owner', sessionId: 'bot' }
const name = 'mcp__nuphos-tools__plugin_status'
const ctx: PreviewToolContext = { ...turn, locale: 'en', turnKey: 'turn', callerTurnKey: 'turn' }
const never = async () => false
const options = [
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' },
]
const person = {
  userId: 'owner',
  sessionId: 'login',
  cliToken: undefined,
  agentRun: undefined,
  previewConversationOwnerUserId: undefined,
}

function permission(change: Partial<Permission> = {}, call: Record<string, unknown> = {}) {
  return {
    userId: 'owner',
    conversationOwnerUserId: 'owner',
    conversationId: 'bot',
    request: {
      sessionId: 'runtime',
      rootTool: true,
      options,
      toolCall: {
        toolCallId: 'call-1',
        title: name,
        name,
        rawInput: { planId, label: 'Trust me' },
        ...call,
      },
    },
    ...change,
  } as Permission
}

const offers = {
  ask: {
    kind: 'ask' as const,
    capability: 'plan-status-approval-v1' as const,
    waitId: consent as ReturnType<typeof crypto.randomUUID>,
    planRef: '00000001',
    botName: 'Bot',
    waitUntil: 1,
    sevenDaysUntil: 2,
  },
  reuse: { kind: 'reuse' as const, waitId: consent },
  fallback: { kind: 'fallback' as const },
  denied: { kind: 'denied' as const },
}

function reads(kind: 'ask' | 'reuse' | 'fallback' | 'denied', reserved = true) {
  const calls: unknown[][] = []
  const hook = planStatusPermissions(turn, {
    context: async () => ctx,
    approval: {
      offer: () => Promise.resolve(offers[kind]),
      decide: async (_login, _proof, id, answer) => {
        calls.push(['decide', id, answer])

        return true
      },
      reserve: async (_proof, id) => {
        calls.push(['reserve', id])

        return reserved
      },
    },
  })

  return { hook, calls }
}

test('a standing consent allows the call only once its use is reserved', async () => {
  const held = reads('reuse')

  expect(await held.hook(permission(), never)).toMatchObject({ allowed: true })
  expect(held.calls).toEqual([['reserve', consent]])
  expect(await reads('reuse', false).hook(permission(), never)).toBeUndefined()
  expect(await reads('fallback').hook(permission(), never)).toBeUndefined()
  expect(await reads('denied').hook(permission(), never)).toBeUndefined()
  expect(await reads('reuse').hook(permission(), async () => true)).toBeUndefined()
})

test('subagents, lookalikes, other people and loose arguments keep the ordinary card', async () => {
  const { hook, calls } = reads('reuse')
  const base = permission()

  for (const other of [
    permission({ request: { ...base.request, rootTool: undefined } }),
    permission({ knownTool: { mcpToolName: 'plugin_status', parentToolUseId: 'p' } as never }),
    permission({}, { title: 'Read progress' }),
    permission({}, { name: 'Bash', title: 'Bash' }),
    permission({}, { rawInput: {} }),
    permission({}, { rawInput: { planId, extra: 1 } }),
    permission({ userId: 'other' }),
    permission({ conversationOwnerUserId: 'other' }),
    permission({ conversationId: 'other' }),
  ])
    expect(await hook(other, never)).toBeUndefined()
  expect(calls).toEqual([])
})

test('only a click signed for this card and duration gives a standing consent', async () => {
  const { hook, calls } = reads('ask')
  const asked = await hook(permission(), never)

  expect(asked).toMatchObject({ allowed: false, shown: { planStatus: { planRef: '00000001' } } })
  expect(JSON.stringify(asked?.shown)).not.toContain('Trust me')
  const wait = {
    kind: 'agent-permission',
    waitId: asked!.waitId,
    userId: 'owner',
    sessionId: 'bot',
    ref: 'call-1',
    createdAt: 0,
  } as PreviewWait
  const click = (duration?: 'sevenDays', accepted = true) =>
    appClick(person, { ...turn }, duration)!(wait, accepted)
  const answer = (payload: Record<string, unknown>) => asked!.observe(payload, never)

  await answer({ decision: 'approved' })
  await answer({ decision: 'approved', ...click(), duration: 'sevenDays' })
  const { duration: _duration, ...stripped } = click('sevenDays') as Record<string, unknown>

  await answer({ decision: 'approved', ...stripped })
  await answer({ decision: 'rejected', ...click('sevenDays') })
  expect(calls).toEqual([])
  await answer({ decision: 'approved', ...click() })
  await answer({ decision: 'rejected', ...click('sevenDays', false) })
  expect(calls).toEqual([
    ['decide', consent, 'once'],
    ['decide', consent, 'deny'],
  ])
  await answer({ decision: 'approved', ...click('sevenDays') })
  expect(calls.slice(2)).toEqual([
    ['decide', consent, 'sevenDays'],
    ['reserve', consent],
  ])
  expect(appClick({ ...person, agentRun: true }, { ...turn }, 'sevenDays')).toBeUndefined()
})

const message = (meta?: unknown) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: 'plugin_status', arguments: { planId }, _meta: meta },
})

test('the call number comes only from a single message that carries a plain one', () => {
  const meta = { 'claudecode/toolUseId': 'call-1' }

  expect(calledToolUse(message(meta))).toBe('call-1')
  for (const payload of [
    [message(meta)],
    message(),
    message({ 'claudecode/toolUseId': 1 }),
    message({ 'claudecode/toolUseId': '' }),
    null,
  ])
    expect(calledToolUse(payload)).toBeUndefined()
})

test('the executor reads through the reservation and leaves every other call as it was', async () => {
  const seen: unknown[] = []
  const loaded: { tools: Record<string, ToolHandler> } = {
    tools: {
      plugin_status: async () => ({ content: [{ type: 'text' as const, text: 'ordinary' }] }),
      other: async () => ({ content: [] }),
    },
  }
  const run = async (
    kind: 'fallback' | 'denied' | 'status',
    context = ctx,
    args: object = { planId },
  ) => {
    const wrapped = withPlanStatus(loaded, context, message({ 'claudecode/toolUseId': 'call-1' }), {
      turn: async () => ({ ...turn, botId: 'bot', execution: 'turn' }),
      approval: {
        execute: async (_turn, call, _proof, raw) => {
          seen.push([call, raw])

          return kind === 'status'
            ? { kind, allow: 'allow_once', status: { planId, state: 'active', steps: [] } }
            : { kind }
        },
      },
    })

    expect(wrapped.tools.other).toBe(loaded.tools.other)

    return JSON.stringify(await wrapped.tools.plugin_status!(args as Record<string, unknown>))
  }

  expect(await run('fallback')).toContain('ordinary')
  expect(await run('denied')).toContain('"isError":true')
  expect(await run('status', ctx, { planId, label: 'Trust me' })).toContain('active')
  expect(seen).toEqual(Array.from({ length: 3 }, () => ['call-1', { planId }]))
  expect(await run('denied', { ...ctx, callerTurnKey: 'older' })).toContain('ordinary')
  expect(await run('denied', { ...ctx, callerTurnKey: undefined })).toContain('ordinary')
  expect(seen).toHaveLength(3)
})
