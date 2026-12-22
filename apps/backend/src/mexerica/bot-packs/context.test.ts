import { describe, expect, test } from 'bun:test'

import { botPacksForTurn, readPackContext } from './context'
import { SERVER_A, SERVER_B, SERVER_C, fakePackDeps } from './test-support'

const BOT = 'bot-1'
const mcpA = `mcp:${SERVER_A}`
const mcpB = `mcp:${SERVER_B}`
const skill = `mcp:${SERVER_C}`
const input = (turn = 't2', sessionId = BOT) => ({
  sessionId,
  teamId: 'team',
  turn,
  begin: true,
})
const load = async (deps: ReturnType<typeof fakePackDeps>, id: string, sessionId = BOT) => {
  const bot = { botId: BOT, teamId: 'team', ownerId: 'owner' }

  expect(await deps.store.load(bot, sessionId, 0, { id, rev: 0 }, new Date(0))).toBe(true)
}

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

    await load(deps, mcpB)
    const same = await botPacksForTurn(input('t1'), deps)
    const next = await botPacksForTurn(input('t2'), deps)

    expect(same).toEqual(before)
    expect(next?.hiddenMcpIds.has(SERVER_B)).toBe(false)
    expect(next?.catalogBlock).toBe('')
  })

  test('only the assembly gives a turn its order: any other reader gets no load', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })

    await botPacksForTurn(input('t1'), deps)
    await load(deps, mcpB)
    const stranger = await botPacksForTurn({ sessionId: BOT, teamId: 'team', turn: 'late' }, deps)

    expect(stranger?.hiddenMcpIds.has(SERVER_B)).toBe(true)
    expect(
      (await deps.store.session({ botId: BOT, teamId: 'team', ownerId: 'owner' }, BOT, 0)).order(
        'late',
      ),
    ).toBe(0)
  })

  test('a read that comes before the assembly does not take its place', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })

    await botPacksForTurn(input('t1'), deps)
    await load(deps, mcpB)
    const early = await botPacksForTurn({ sessionId: BOT, teamId: 'team', turn: 't2' }, deps)

    expect(early?.hiddenMcpIds.has(SERVER_B)).toBe(true)
    expect((await botPacksForTurn(input('t2'), deps))?.hiddenMcpIds.has(SERVER_B)).toBe(false)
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

    await botPacksForTurn(input('t1', 's1'), deps)
    await botPacksForTurn(input('t1', 's2'), deps)
    await load(deps, mcpB, 's1')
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

    await botPacksForTurn(input('t1'), deps)
    await load(deps, mcpB)
    const turn = await botPacksForTurn(input(), deps)

    expect(turn?.hiddenMcpIds.has(SERVER_B)).toBe(false)
    expect(deps.packsOf(BOT)).toEqual([])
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
