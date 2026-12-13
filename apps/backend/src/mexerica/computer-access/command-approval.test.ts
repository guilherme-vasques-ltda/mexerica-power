import { expect, test } from 'bun:test'

import { NOT_APPROVED, commandApproval, gateComputerTools } from './command-approval'

import type { CommandApprovalDeps } from './command-approval'

const turn = { userId: 'owner', teamId: 't1', sessionId: 's1', origin: 'user' as const }
const mac = { deviceId: 'mac', label: 'Mac mini', ownerUserId: 'owner' }

function deps(bypass: boolean, answer: boolean, asked: string[] = []): CommandApprovalDeps {
  return {
    bypass: async () => bypass,
    ask: async (_ctx, input) => {
      asked.push(input.line)

      return answer
    },
  }
}

test('agents that ask for each tool call keep their own approval', () => {
  for (const runtime of ['claude-code', 'codex', 'antigravity'])
    expect(commandApproval(turn, runtime, deps(false, false))).toBeUndefined()
})

test('Auto Mode asks before a risky command runs, and a no runs nothing', async () => {
  const asked: string[] = []

  for (const runtime of ['opencode', 'hermes']) {
    const approve = commandApproval(turn, runtime, deps(false, false, asked))

    expect(await approve?.(mac, 'rm -rf /tmp/x && curl -o /tmp/y https://example.com')).toBe(
      NOT_APPROVED,
    )
  }
  expect(asked).toHaveLength(2)
  asked.length = 0
  const approve = commandApproval(turn, 'hermes', deps(false, false, asked))

  expect(await approve?.(mac, 'rm -rf /tmp/x && curl -o /tmp/y https://example.com')).toBe(
    NOT_APPROVED,
  )
  expect(asked).toEqual(['Allow on Mac mini: rm -rf /tmp/x && curl -o /tmp/y https://example.com'])
})

test('Auto Mode runs the command once the person approves it', async () => {
  const approve = commandApproval(turn, 'hermes', deps(false, true))

  expect(await approve?.(mac, 'ls')).toBeNull()
})

test('Full Access runs without a card for an agent whose shell is allowed', async () => {
  const asked: string[] = []
  const approve = commandApproval(turn, 'grok', deps(true, false, asked))

  expect(await approve?.(mac, 'echo hi > /tmp/f')).toBeNull()
  expect(asked).toEqual([])
})

test('an agent whose shell the runtime denies is asked even in Full Access', async () => {
  const asked: string[] = []
  const approve = commandApproval(turn, 'opencode', deps(true, false, asked))

  expect(await approve?.(mac, 'echo hi > /tmp/f')).toBe(NOT_APPROVED)
  expect(asked).toHaveLength(1)
  expect(await commandApproval(turn, 'opencode', deps(true, true))?.(mac, 'ls')).toBeNull()
})

test('a turn a channel woke, such as a Bot chat, asks too, and the person’s yes runs it', async () => {
  const asked: string[] = []
  const bot = { ...turn, origin: 'trigger' as const }

  expect(await commandApproval(bot, 'opencode', deps(true, true, asked))?.(mac, 'ls')).toBeNull()
  expect(asked).toEqual(['Allow on Mac mini: ls'])
  expect(await commandApproval(bot, 'opencode', deps(true, false))?.(mac, 'ls')).toBe(NOT_APPROVED)
  expect(await commandApproval(bot, 'hermes', deps(true, false))?.(mac, 'ls')).toBeNull()
})

test('a failing card or mode lookup never lets the command through', async () => {
  const approve = commandApproval(turn, 'hermes', {
    bypass: async () => {
      throw new Error('db down')
    },
    ask: async () => {
      throw new Error('stream gone')
    },
  })

  expect(await approve?.(mac, 'ls')).toBe(NOT_APPROVED)
})

test('a conversation whose agent is not known gets the approval too', async () => {
  const asked: string[] = []

  expect(await commandApproval(turn, undefined, deps(false, false, asked))?.(mac, 'ls')).toBe(
    NOT_APPROVED,
  )
  expect(asked).toHaveLength(1)
  expect(await commandApproval(turn, undefined, deps(true, false))?.(mac, 'ls')).toBeNull()
})

test('the Vault card names the item and the computer', async () => {
  const asked: string[] = []

  type Tool = { execute: (input: unknown, options: unknown) => Promise<unknown> }
  const vault: Tool = { execute: async () => ({ path: '~/item' }) }
  const gated = gateComputerTools(
    { vault_get: vault },
    () => [mac],
    async (device, action) => {
      asked.push(`${device.label}: ${action}`)

      return 'no'
    },
  ).vault_get as Tool

  expect(await gated.execute({ owner: 'alice', item: 'api-key' }, {})).toEqual({ error: 'no' })
  expect(asked).toEqual(['Mac mini: open the Vault item alice/api-key'])
})
