import { describe, expect, test } from 'bun:test'

import { mcpGateAtCall, withoutHiddenMcp } from './call-guard'
import { botPacksForTurn, readPackContext, saveBotStates } from './context'
import { SERVER_A, SERVER_B, SERVER_C, fakePackDeps } from './test-support'

const BOT = 'bot-1'
const mcpA = `mcp:${SERVER_A}`
const mcpB = `mcp:${SERVER_B}`
const botOf = { botId: BOT, teamId: 'team', ownerId: 'owner' }

type Deps = ReturnType<typeof fakePackDeps>

const reaches = async (deps: Deps, turn: string | undefined, server = SERVER_B) =>
  (await mcpGateAtCall(BOT, 'team', turn, deps))(server)
const hidden = async (deps: Deps, turn: string | undefined) => !(await reaches(deps, turn))
const begin = (deps: Deps, turn: string) =>
  botPacksForTurn({ sessionId: BOT, teamId: 'team', turn, begin: true }, deps)

async function load(deps: Deps, rev = 0) {
  const context = (await readPackContext(BOT, 'team', deps))!

  return deps.store.load(context.bot, BOT, context.generation, { id: mcpB, rev }, new Date(0))
}

const catalogB = () => fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })

describe('packs at the moment of a call', () => {
  test('off and unloaded catalog servers are refused, the rest pass', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpA]: 'off', [mcpB]: 'catalog' } } })
    const access = { mcpServerIds: [SERVER_A, SERVER_B, SERVER_C], other: 1 }

    await begin(deps, 'turn-2')
    expect((await withoutHiddenMcp(access, BOT, 'team', 'turn-2', deps)).mcpServerIds).toEqual([
      SERVER_C,
    ])
  })

  test('a load counts only from a turn after its own', async () => {
    const deps = catalogB()

    await begin(deps, 'turn-1')
    await load(deps)
    await begin(deps, 'turn-2')
    expect(await hidden(deps, 'turn-1')).toBe(true)
    expect(await hidden(deps, 'turn-2')).toBe(false)
  })

  test('an older turn still running never gets the load a newer one made', async () => {
    const deps = catalogB()

    await begin(deps, 'older')
    await begin(deps, 'newer')
    await load(deps)
    await begin(deps, 'next')
    expect(await hidden(deps, 'older')).toBe(true)
    expect(await hidden(deps, 'newer')).toBe(true)
    expect(await hidden(deps, 'next')).toBe(false)
    // Assembling the older turn again keeps its place.
    await deps.store.beginTurn(botOf, BOT, 0, { turn: 'older', known: [mcpB], now: new Date(0) })
    expect(await hidden(deps, 'older')).toBe(true)
  })

  test('a turn the server never began, or none, gets no load', async () => {
    const deps = catalogB()

    await begin(deps, 'turn-1')
    await load(deps)
    await begin(deps, 'turn-2')
    expect(await hidden(deps, undefined)).toBe(true)
    expect(await hidden(deps, 'made-up')).toBe(true)
  })

  test('a drop closes the call at once', async () => {
    const deps = catalogB()

    await begin(deps, 'turn-1')
    await load(deps)
    await begin(deps, 'turn-2')
    expect(await hidden(deps, 'turn-2')).toBe(false)
    await deps.store.drop(botOf, BOT, 0, mcpB, new Date(0))
    expect(await hidden(deps, 'turn-2')).toBe(true)
  })

  test('a late load never undoes a drop, whichever of them lands first', async () => {
    const deps = catalogB()

    await begin(deps, 'turn-1')
    // The load read "no entry", then the drop landed before it was written.
    await deps.store.drop(botOf, BOT, 0, mcpB, new Date(0))
    expect(await load(deps, 0)).toBe(false)
    await begin(deps, 'turn-2')
    expect(await hidden(deps, 'turn-2')).toBe(true)
    expect(await load(deps, 1)).toBe(true)
    await deps.store.drop(botOf, BOT, 0, mcpB, new Date(0))
    expect(await load(deps, 2)).toBe(false)
    await begin(deps, 'turn-3')
    expect(await hidden(deps, 'turn-3')).toBe(true)
  })

  test('nothing changes with the feature off, no choices, or where no pack can exist', async () => {
    const states = { [BOT]: { [mcpA]: 'off' as const } }
    const access = { mcpServerIds: [SERVER_A] }

    for (const deps of [
      fakePackDeps({ enabled: false, states }),
      fakePackDeps(),
      fakePackDeps({ states, sources: { [BOT]: null } }),
    ])
      expect(await withoutHiddenMcp(access, BOT, 'team', 't', deps)).toBe(access)
  })

  test('a conversation that is gone or in another team reaches nothing', async () => {
    const states = { [BOT]: { [mcpB]: 'off' as const } }

    expect((await mcpGateAtCall(BOT, 'elsewhere', 't', fakePackDeps({ states })))(SERVER_A)).toBe(
      false,
    )
    expect(
      await reaches(fakePackDeps({ states, sources: { [BOT]: undefined } }), 't', SERVER_A),
    ).toBe(false)
  })

  test('a load made under an older generation never counts, even when it lands late', async () => {
    const deps = catalogB()

    await begin(deps, 'turn-1')
    await load(deps)
    await saveBotStates(botOf, { [mcpB]: 'catalog' }, deps)
    await begin(deps, 'turn-2')
    expect(await hidden(deps, 'turn-2')).toBe(true)
    expect(await deps.store.load(botOf, BOT, 0, { id: mcpB, rev: 1 }, new Date(0))).toBe(false)
    expect(await load(deps)).toBe(true)
    await begin(deps, 'turn-3')
    expect(await hidden(deps, 'turn-3')).toBe(false)
  })
})

describe('one view for a whole turn', () => {
  test('the first read of a turn is kept even if the owner changes the states', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'off' } } })
    const input = { sessionId: BOT, teamId: 'team', turn: 't1', begin: true }
    const first = await botPacksForTurn(input, deps)

    deps.stateMap.set(BOT, { [mcpB]: 'catalog' })
    expect(await botPacksForTurn(input, deps)).toBe(first)
    expect((await botPacksForTurn({ ...input, turn: 't2' }, deps))?.listed.has(mcpB)).toBe(true)
  })

  test('the view and the call follow one rule for loads and drops', async () => {
    const deps = catalogB()
    const viewHides = async (turn: string) => (await begin(deps, turn))?.hiddenMcpIds.has(SERVER_B)

    expect(await viewHides('t1')).toBe(true)
    await load(deps)
    expect(await viewHides('t1')).toBe(true)
    expect(await hidden(deps, 't1')).toBe(true)
    expect(await viewHides('t2')).toBe(false)
    expect(await hidden(deps, 't2')).toBe(false)
    await deps.store.drop(botOf, BOT, 0, mcpB, new Date(0))
    expect(await hidden(deps, 't2')).toBe(true)
    expect(await viewHides('t2')).toBe(false)
    expect(await viewHides('t3')).toBe(true)
  })

  test('with no turn the view lists the pack as not loaded', async () => {
    const deps = catalogB()

    await begin(deps, 't1')
    await load(deps)
    const view = await botPacksForTurn({ sessionId: BOT, teamId: 'team' }, deps)

    expect(view?.hiddenMcpIds.has(SERVER_B)).toBe(true)
  })
})
