import { describe, expect, test } from 'bun:test'

import { botPacksForTurn, readPackContext } from './context'
import { SERVER_A, SERVER_B, SERVER_C, fakePackDeps } from './test-support'

const BOT = 'bot-1'
const mcpA = `mcp:${SERVER_A}`
const mcpB = `mcp:${SERVER_B}`
const skill = `mcp:${SERVER_C}`
const input = (turn = 't2', sessionId = BOT) => ({ sessionId, teamId: 'team', turn })

describe('botPacksForTurn', () => {
  test('default: no stored states changes nothing', async () => {
    expect(await botPacksForTurn(input(), fakePackDeps())).toBeNull()
  })

  test('feature off: nothing read, nothing changed even with stored states', async () => {
    const deps = fakePackDeps({ enabled: false, states: { [BOT]: { [mcpA]: 'off' } } })

    expect(await botPacksForTurn(input(), deps)).toBeNull()
  })

  test('matrix: off and unloaded catalog are hidden, only catalog is listed', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpA]: 'off', [skill]: 'catalog' } } })
    const turn = await botPacksForTurn(input(), deps)

    expect([...(turn?.hiddenMcpIds ?? [])].toSorted((x, y) => x.localeCompare(y))).toEqual([
      SERVER_A,
      SERVER_C,
    ])
    expect(turn?.catalogBlock).toContain('mcp:deploy-checklist')
    expect(turn?.catalogBlock).not.toContain('crm')
    expect(turn?.catalogBlock).not.toContain('billing')
  })

  test('all off, no catalog: block is empty', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpA]: 'off', [mcpB]: 'off' } } })

    expect((await botPacksForTurn(input(), deps))?.catalogBlock).toBe('')
  })

  test('the catalog is frozen within a turn: a load made now shows only next turn', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })
    const before = await botPacksForTurn(input('t1'), deps)

    deps.loadedMap.set(`${BOT}:${BOT}`, [{ id: mcpB, since: 't1' }])
    const same = await botPacksForTurn(input('t1'), deps)
    const next = await botPacksForTurn(input('t2'), deps)

    expect(same).toEqual(before)
    expect(next?.hiddenMcpIds.has(SERVER_B)).toBe(false)
    expect(next?.catalogBlock).toBe('')
  })

  test('another session does not inherit a load', async () => {
    const under = (sessionId: string) =>
      [
        sessionId,
        { sessionId: BOT, userId: 'owner', teamId: 'team', mcpServerIds: [SERVER_A, SERVER_B] },
      ] as const
    const deps = fakePackDeps({
      sources: Object.fromEntries([under('s1'), under('s2')]),
      states: { [BOT]: { [mcpB]: 'catalog' } },
    })

    deps.loadedMap.set(`${BOT}:s1`, [{ id: mcpB, since: 't1' }])
    expect((await botPacksForTurn(input('t2', 's1'), deps))?.hiddenMcpIds.has(SERVER_B)).toBe(false)
    expect((await botPacksForTurn(input('t2', 's2'), deps))?.hiddenMcpIds.has(SERVER_B)).toBe(true)
  })

  test('another Bot does not inherit states or loads', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'off' } } })

    expect(await botPacksForTurn(input('t2', 'other-bot'), deps)).toBeNull()
  })

  test('revocation: a loaded pack the Bot no longer may use is pruned on the next read', async () => {
    const deps = fakePackDeps({
      sources: {
        [BOT]: { sessionId: BOT, userId: 'owner', teamId: 'team', mcpServerIds: [SERVER_A] },
      },
      states: { [BOT]: { [mcpB]: 'catalog', [mcpA]: 'off' } },
    })

    deps.loadedMap.set(`${BOT}:${BOT}`, [{ id: mcpB, since: 't1' }])
    const turn = await botPacksForTurn(input(), deps)

    expect(turn?.hiddenMcpIds.has(SERVER_B)).toBe(false)
    expect(deps.loadedMap.get(`${BOT}:${BOT}`)).toEqual([])
  })

  test('a Task under the Bot uses the Bot state, not its own', async () => {
    const deps = fakePackDeps({
      sources: {
        task: {
          sessionId: BOT,
          userId: 'owner',
          teamId: 'team',
          mcpServerIds: [SERVER_A, SERVER_B],
        },
      },
      states: { [BOT]: { [mcpA]: 'off' } },
    })

    expect((await botPacksForTurn(input('t2', 'task'), deps))?.hiddenMcpIds.has(SERVER_A)).toBe(
      true,
    )
  })

  test('a different team gets nothing', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpA]: 'off' } } })

    expect(await botPacksForTurn({ sessionId: BOT, teamId: 'elsewhere' }, deps)).toBeNull()
    expect(await readPackContext(BOT, 'elsewhere', deps)).toBeNull()
  })

  test('items never exceed what the Bot already selected', async () => {
    const deps = fakePackDeps({
      sources: {
        [BOT]: { sessionId: BOT, userId: 'owner', teamId: 'team', mcpServerIds: [SERVER_A] },
      },
    })
    const context = await readPackContext(BOT, 'team', deps)

    expect(context?.items.filter((i) => i.kind === 'mcp').map((i) => i.id)).toEqual([mcpA])
  })
})
