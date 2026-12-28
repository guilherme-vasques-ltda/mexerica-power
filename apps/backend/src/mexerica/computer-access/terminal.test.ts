import { expect, test } from 'bun:test'

import { COMPUTER_PAUSED } from './standing'
import { terminalAccess, withTerminalDecision } from './terminal'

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
    stopMark: async () => undefined,
    ...over,
  }
}

test('inside the switch the terminal runs without a card', async () => {
  const asked: string[] = []

  expect(await terminalAccess(turn, mac, deps({ bySwitch: async () => 'switch' }, asked))).toEqual({
    access: 'switch',
  })
  expect(asked).toEqual([])
})

test('outside it the owner is asked in the chat; no answer runs nothing', async () => {
  const asked: string[] = []

  expect(await terminalAccess(turn, mac, deps({}, asked))).toEqual({ access: 'refused' })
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
  ).toEqual({ access: 'chat' })
  expect(remembered).toEqual(['mac'])
  expect(await terminalAccess(turn, mac, deps({ byGrant: async () => true }))).toEqual({
    access: 'chat',
  })
  expect(JSON.parse(withTerminalDecision('{"action":"open"}', { access: 'chat' }))).toEqual({
    action: 'open',
    approvedInChat: true,
  })
})

test('someone who does not manage the computer gets no card and no terminal', async () => {
  const asked: string[] = []

  expect(
    await terminalAccess(turn, mac, deps({ bySwitch: async () => 'not-manager' }, asked)),
  ).toEqual({ access: 'refused' })
  expect(asked).toEqual([])
})

test('the cut mark is read before the card and kept with the yes and the request (MEP-1077)', async () => {
  const seen: unknown[] = []
  const decision = await terminalAccess(
    turn,
    mac,
    deps({
      stopMark: async () => {
        seen.push('read')

        return 'mark-1'
      },
      byGrant: async (_t, _id, stopMark) => {
        seen.push(['grant?', stopMark])

        return false
      },
      ask: async () => {
        seen.push('card')

        return true
      },
      remember: async (_t, _id, stopMark) => {
        seen.push(['remember', stopMark])
      },
    }),
  )

  expect(seen).toEqual(['read', ['grant?', 'mark-1'], 'card', ['remember', 'mark-1']])
  expect(decision).toEqual({ access: 'chat', stopMark: 'mark-1' })
  expect(JSON.parse(withTerminalDecision('{"action":"open"}', decision))).toEqual({
    action: 'open',
    approvedInChat: true,
    stopMark: 'mark-1',
  })
  expect(
    JSON.parse(withTerminalDecision('{"action":"open"}', { access: 'switch', stopMark: 'm' })),
  ).toEqual({ action: 'open', stopMark: 'm' })
  expect(withTerminalDecision('{"action":"open"}', { access: 'switch' })).toBe('{"action":"open"}')
})

test('a mark that cannot be confirmed asks nothing and runs nothing; an older app keeps working (MEP-1077)', async () => {
  const asked: string[] = []

  for (const failing of [
    async () => null,
    async () => {
      throw new Error('down')
    },
  ])
    expect(
      await terminalAccess(
        turn,
        mac,
        deps({ stopMark: failing, bySwitch: async () => 'switch' }, asked),
      ),
    ).toEqual({ access: 'unconfirmed' })
  expect(asked).toEqual([])
  expect(
    await terminalAccess(
      turn,
      mac,
      deps({ stopMark: async () => undefined, bySwitch: async () => 'switch' }),
    ),
  ).toEqual({ access: 'switch' })
})

test('a paused computer gets no card and no terminal (MEP-1077)', async () => {
  const asked: string[] = []

  expect(
    await terminalAccess(
      turn,
      mac,
      deps({ stopMark: async () => COMPUTER_PAUSED, bySwitch: async () => 'switch' }, asked),
    ),
  ).toEqual({ access: 'paused' })
  expect(asked).toEqual([])
})
