import { describe, expect, test } from 'bun:test'

import { hiddenMcpAtCall, withoutHiddenMcp } from './call-guard'
import { botPacksForTurn, readPackContext, saveBotStates } from './context'
import { SERVER_A, SERVER_B, fakePackDeps } from './test-support'

const BOT = 'bot-1'
const mcpA = `mcp:${SERVER_A}`
const mcpB = `mcp:${SERVER_B}`
const hidden = async (deps: ReturnType<typeof fakePackDeps>, turn: string | undefined) =>
  (await hiddenMcpAtCall(BOT, 'team', turn, deps)).has(SERVER_B)

async function load(deps: ReturnType<typeof fakePackDeps>, since: string) {
  const context = (await readPackContext(BOT, 'team', deps))!

  await deps.store.load(context.bot, BOT, context.generation, { id: mcpB, since }, new Date(0))

  return context
}

describe('packs at the moment of a call', () => {
  test('off and unloaded catalog servers are refused, the rest pass', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpA]: 'off', [mcpB]: 'catalog' } } })
    const access = { mcpServerIds: [SERVER_A, SERVER_B], other: 1 }

    expect(await hiddenMcpAtCall(BOT, 'team', 'turn-2', deps)).toEqual(
      new Set([SERVER_A, SERVER_B]),
    )
    expect((await withoutHiddenMcp(access, BOT, 'team', 'turn-2', deps)).mcpServerIds).toEqual([])
  })

  test('a load counts only from a turn after its own', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })

    await load(deps, 'turn-1')
    expect(await hidden(deps, 'turn-1')).toBe(true)
    expect(await hidden(deps, 'turn-2')).toBe(false)
  })

  test('with no turn known a load counts for nothing, and so does one made with no turn', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })

    await load(deps, 'turn-1')
    expect(await hidden(deps, undefined)).toBe(true)
    await load(deps, '')
    expect(await hidden(deps, 'turn-2')).toBe(true)
  })

  test('a drop closes the call at once', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })
    const context = await load(deps, 'turn-1')

    expect(await hidden(deps, 'turn-2')).toBe(false)
    await deps.store.drop(context.bot, BOT, context.generation, mcpB, 'turn-2', new Date(0))
    expect(await hidden(deps, 'turn-2')).toBe(true)
  })

  test('nothing changes with the feature off, a Bot with no choices or another team', async () => {
    const states = { [BOT]: { [mcpA]: 'off' as const } }
    const access = { mcpServerIds: [SERVER_A] }

    expect(
      await withoutHiddenMcp(access, BOT, 'team', 't', fakePackDeps({ enabled: false, states })),
    ).toBe(access)
    expect(await withoutHiddenMcp(access, BOT, 'team', 't', fakePackDeps())).toBe(access)
    expect((await hiddenMcpAtCall(BOT, 'elsewhere', 't', fakePackDeps({ states }))).size).toBe(0)
  })

  test('a load made under an older generation never counts, even when it lands late', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })
    const context = await load(deps, 'turn-1')

    await saveBotStates(context.bot, { [mcpB]: 'catalog' }, deps)
    expect(await hidden(deps, 'turn-2')).toBe(true)
    await deps.store.load(
      context.bot,
      BOT,
      context.generation,
      { id: mcpB, since: 'turn-1' },
      new Date(0),
    )
    expect(await hidden(deps, 'turn-2')).toBe(true)
    await load(deps, 'turn-1')
    expect(await hidden(deps, 'turn-2')).toBe(false)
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

  test('the view and the call follow one rule for loads and drops', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })
    const viewHides = async (turn: string) =>
      (await botPacksForTurn({ sessionId: BOT, teamId: 'team', turn }, deps))?.hiddenMcpIds.has(
        SERVER_B,
      )
    const context = await load(deps, 't1')

    expect(await viewHides('t1')).toBe(true)
    expect(await hidden(deps, 't1')).toBe(true)
    expect(await viewHides('t2')).toBe(false)
    expect(await hidden(deps, 't2')).toBe(false)
    await deps.store.drop(context.bot, BOT, context.generation, mcpB, 't2', new Date(0))
    expect(await hidden(deps, 't2')).toBe(true)
    expect(await viewHides('t2')).toBe(false)
    expect(await viewHides('t3')).toBe(true)
  })

  test('with no turn the view lists the pack as not loaded', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })

    await load(deps, 't1')
    const view = await botPacksForTurn({ sessionId: BOT, teamId: 'team' }, deps)

    expect(view?.hiddenMcpIds.has(SERVER_B)).toBe(true)
  })
})
