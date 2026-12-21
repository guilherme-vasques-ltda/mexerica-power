import { describe, expect, test } from 'bun:test'

import { botPacksForTurn, readPackContext, saveBotStates } from './context'
import { hiddenMcpAtCall, offSkillNames, withoutHiddenMcp } from './call-guard'
import { SERVER_A, SERVER_B, fakePackDeps } from './test-support'

const BOT = 'bot-1'
const mcpA = `mcp:${SERVER_A}`
const mcpB = `mcp:${SERVER_B}`
const skill = 'skill:deploy-checklist'

describe('packs at the moment of a call', () => {
  test('off and unloaded catalog servers are refused, the rest pass', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpA]: 'off', [mcpB]: 'catalog' } } })
    const access = { mcpServerIds: [SERVER_A, SERVER_B], other: 1 }

    expect(await hiddenMcpAtCall(BOT, 'team', deps)).toEqual(new Set([SERVER_A, SERVER_B]))
    expect((await withoutHiddenMcp(access, BOT, 'team', deps)).mcpServerIds).toEqual([])
  })

  test('a loaded catalog server passes, and a drop closes it at once', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })

    deps.loadedMap.set(`${BOT}:${BOT}`, [{ id: mcpB, since: 't1' }])
    expect((await hiddenMcpAtCall(BOT, 'team', deps)).has(SERVER_B)).toBe(false)
    deps.loadedMap.set(`${BOT}:${BOT}`, [{ id: mcpB, since: 't1', dropTurn: 't2' }])
    expect((await hiddenMcpAtCall(BOT, 'team', deps)).has(SERVER_B)).toBe(true)
  })

  test('nothing changes with the feature off, a Bot with no choices or another team', async () => {
    const states = { [BOT]: { [mcpA]: 'off' as const } }
    const access = { mcpServerIds: [SERVER_A] }

    expect(
      await withoutHiddenMcp(access, BOT, 'team', fakePackDeps({ enabled: false, states })),
    ).toBe(access)
    expect(await withoutHiddenMcp(access, BOT, 'team', fakePackDeps())).toBe(access)
    expect((await hiddenMcpAtCall(BOT, 'elsewhere', fakePackDeps({ states }))).size).toBe(0)
  })

  test('off skills are named, catalog and always skills are not', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [skill]: 'off', [mcpA]: 'off' } } })

    expect(await offSkillNames(BOT, 'team', deps)).toEqual(new Set(['deploy-checklist']))
    expect(
      (
        await offSkillNames(
          BOT,
          'team',
          fakePackDeps({ states: { [BOT]: { [skill]: 'catalog' } } }),
        )
      ).size,
    ).toBe(0)
  })
})

describe('one view for a whole turn', () => {
  test('the first read of a turn is kept even if the owner changes the states', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'off' } } })
    const input = { sessionId: BOT, teamId: 'team', turn: 't1' }
    const first = await botPacksForTurn(input, deps)

    deps.stateMap.set(BOT, { [mcpB]: 'catalog' })
    expect(await botPacksForTurn(input, deps)).toBe(first)
    expect((await botPacksForTurn({ ...input, turn: 't2' }, deps))?.listed.has(mcpB)).toBe(true)
  })

  test('a new choice of states voids the loads so an old one never comes back', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })
    const context = await readPackContext(BOT, 'team', deps)

    await deps.store.load(
      context!.bot,
      BOT,
      context!.generation,
      { id: mcpB, since: 't1' },
      new Date(0),
    )
    await saveBotStates(context!.bot, { [mcpB]: 'off' }, deps)
    await saveBotStates(context!.bot, { [mcpB]: 'catalog' }, deps)
    const turn = await botPacksForTurn({ sessionId: BOT, teamId: 'team', turn: 't9' }, deps)

    expect(turn?.hiddenMcpIds.has(SERVER_B)).toBe(true)
    expect((await hiddenMcpAtCall(BOT, 'team', deps)).has(SERVER_B)).toBe(true)
  })
})

describe('one rule for loads and drops, in the view and at the call', () => {
  const load = async (deps: ReturnType<typeof fakePackDeps>, turn: string) => {
    const context = (await readPackContext(BOT, 'team', deps))!

    await deps.store.load(
      context.bot,
      BOT,
      context.generation,
      { id: mcpB, since: turn },
      new Date(0),
    )

    return context
  }

  test('a load counts from the next turn, in the view and at the call', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })

    await botPacksForTurn({ sessionId: BOT, teamId: 'team', turn: 't1' }, deps)
    await load(deps, 't1')
    expect((await hiddenMcpAtCall(BOT, 'team', deps)).has(SERVER_B)).toBe(true)
    expect(
      (
        await botPacksForTurn({ sessionId: BOT, teamId: 'team', turn: 't1' }, deps)
      )?.hiddenMcpIds.has(SERVER_B),
    ).toBe(true)
    await botPacksForTurn({ sessionId: BOT, teamId: 'team', turn: 't2' }, deps)
    expect((await hiddenMcpAtCall(BOT, 'team', deps)).has(SERVER_B)).toBe(false)
  })

  test('a drop blocks the call at once, while the view keeps it until the turn ends', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })
    const context = await load(deps, 't1')

    await botPacksForTurn({ sessionId: BOT, teamId: 'team', turn: 't2' }, deps)
    expect((await hiddenMcpAtCall(BOT, 'team', deps)).has(SERVER_B)).toBe(false)
    await deps.store.drop(context.bot, BOT, context.generation, mcpB, 't2', new Date(0))
    expect((await hiddenMcpAtCall(BOT, 'team', deps)).has(SERVER_B)).toBe(true)
  })
})
