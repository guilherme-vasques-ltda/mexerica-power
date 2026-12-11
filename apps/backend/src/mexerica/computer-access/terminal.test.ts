import { expect, test } from 'bun:test'

import { terminalAccess, withApprovedInChat } from './terminal'

import type { TerminalAccessDeps } from './terminal'

const turn = { userId: 'owner', teamId: 't1', sessionId: 's1', origin: 'user' as const }
const mac = { deviceId: 'mac', label: 'Mac mini', ownerUserId: 'owner' }

function deps(over: Partial<TerminalAccessDeps>, asked: string[] = []): TerminalAccessDeps {
  return {
    bySwitch: async () => 'off',
    byGrant: async () => false,
    ask: async (_turn, _id, label) => {
      asked.push(label)

      return false
    },
    remember: async () => {},
    ...over,
  }
}

test('inside the switch the terminal runs without a card', async () => {
  const asked: string[] = []

  expect(await terminalAccess(turn, mac, deps({ bySwitch: async () => 'switch' }, asked))).toBe(
    'switch',
  )
  expect(asked).toEqual([])
})

test('outside it the owner is asked in the chat; no answer runs nothing', async () => {
  const asked: string[] = []

  expect(await terminalAccess(turn, mac, deps({}, asked))).toBe('refused')
  expect(asked).toEqual(['Mac mini'])
})

test('a yes is remembered for the conversation and marked for the Mac', async () => {
  const remembered: string[] = []

  expect(
    await terminalAccess(
      turn,
      mac,
      deps({
        ask: async () => true,
        remember: async (_t, id) => {
          remembered.push(id)
        },
      }),
    ),
  ).toBe('chat')
  expect(remembered).toEqual(['mac'])
  expect(await terminalAccess(turn, mac, deps({ byGrant: async () => true }))).toBe('chat')
  expect(JSON.parse(withApprovedInChat('{"action":"open"}'))).toEqual({
    action: 'open',
    approvedInChat: true,
  })
})

test('someone who does not manage the computer gets no card and no terminal', async () => {
  const asked: string[] = []

  expect(
    await terminalAccess(turn, mac, deps({ bySwitch: async () => 'not-manager' }, asked)),
  ).toBe('refused')
  expect(asked).toEqual([])
})
