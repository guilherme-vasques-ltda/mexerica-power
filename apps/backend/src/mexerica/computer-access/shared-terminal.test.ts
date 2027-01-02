import { expect, test } from 'bun:test'

import { closedTerminal, refuseSharedTerminal } from './shared-terminal'

import type { AgentDevice } from '@/lib/agent/devices/store'

const TEAM = 'team-1'
const device = (over: Record<string, unknown> = {}, provider = 'stock') =>
  ({
    userId: 'ana',
    deviceId: 'pc-1',
    box: { provider, teamId: TEAM, createdBy: 'ana' },
    access: [{ teamId: TEAM, everyone: false, userIds: [], managerIds: [], ...over }],
  }) as unknown as AgentDevice

test('on a bought computer the terminal is for the Agents of whoever manages it', () => {
  expect(closedTerminal(device(), 'ana', TEAM)).toBe(false)
  const shared = device({ userIds: ['bia', 'caio'], managerIds: ['caio'] })

  expect(closedTerminal(shared, 'ana', TEAM)).toBe(false)
  expect(closedTerminal(shared, 'caio', TEAM)).toBe(false)
  expect(closedTerminal(shared, 'bia', TEAM)).toBe(true)
  expect(closedTerminal(device({ everyone: true }), 'bia', TEAM)).toBe(true)
})

test('a computer the person lost runs none of their commands', () => {
  expect(closedTerminal(device(), 'bia', TEAM)).toBe(true)
  expect(closedTerminal(device(), 'ana', 'team-2')).toBe(true)
})

test('other computers keep their rule', () => {
  expect(closedTerminal(null, 'bia', TEAM)).toBe(false)
  expect(closedTerminal(device({ everyone: true }, 'instabox'), 'bia', TEAM)).toBe(false)
})

const shell = { name: null, input: { command: 'ls' } }

test('only a command in the own terminal is refused, and each one asks again', async () => {
  let closed = false
  const ask = (call: { name: string | null; input: unknown }, kind: string) =>
    refuseSharedTerminal('chat-1', call, { kind }, async () => closed)

  expect(await ask(shell, 'execute')).toBe(false)
  closed = true
  expect(await ask(shell, 'execute')).toBe(true)
  expect(await ask({ name: null, input: { filePath: 'a.txt' } }, 'read')).toBe(false)
  expect(await ask({ name: 'channel_post', input: { text: 'oi' } }, 'other')).toBe(false)
})

test('access that cannot be read keeps the terminal closed', async () => {
  const unread = () => Promise.reject(new Error('down'))

  expect(await refuseSharedTerminal('chat-1', shell, { kind: 'execute' }, unread)).toBe(true)
})
