import { describe, expect, test } from 'bun:test'

import { botPacksForTurn, readPackContext, saveBotStates } from './context'
import { SERVER_A, SERVER_B, SERVER_C, fakePackDeps } from './test-support'
import { botPacksToolModule } from './tools'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const BOT = 'bot-1'
const mcpA = `mcp:${SERVER_A}`
const mcpB = `mcp:${SERVER_B}`
const skill = `mcp:${SERVER_C}`
const ctx = (turn: string, sessionId = BOT) =>
  ({ sessionId, teamId: 'team', userId: 'owner', callerTurnKey: turn }) as PreviewToolContext

async function call(
  deps: ReturnType<typeof fakePackDeps>,
  tool: string,
  name: string,
  turn: string,
) {
  await botPacksForTurn({ sessionId: BOT, teamId: 'team', turn, begin: true }, deps)
  const module = await botPacksToolModule(ctx(turn), deps)
  const result = await module.handlers(ctx(turn))[tool]!({ name })

  return result as { isError?: boolean; content: { text: string }[] }
}

describe('use_pack and drop_pack', () => {
  test('no tools without a catalog', async () => {
    expect((await botPacksToolModule(ctx('t1'), fakePackDeps())).definitions).toEqual([])
    expect(
      (await botPacksToolModule(ctx('t1'), fakePackDeps({ states: { [BOT]: { [mcpA]: 'off' } } })))
        .definitions,
    ).toEqual([])
    expect(
      (
        await botPacksToolModule(
          ctx('t1'),
          fakePackDeps({ enabled: false, states: { [BOT]: { [mcpA]: 'catalog' } } }),
        )
      ).definitions,
    ).toEqual([])
  })

  test('tools appear with a catalog', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })
    const names = (await botPacksToolModule(ctx('t1'), deps)).definitions.map(
      (d) => (d as { name: string }).name,
    )

    expect(names).toEqual(['use_pack', 'drop_pack'])
  })

  test('use_pack loads a catalog pack, visible from the next turn only', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog', [skill]: 'catalog' } } })
    const out = await call(deps, 'use_pack', 'billing', 't1')

    expect(out.isError).toBeFalsy()
    expect(
      (
        await botPacksForTurn({ sessionId: BOT, teamId: 'team', turn: 't1', begin: true }, deps)
      )?.hiddenMcpIds.has(SERVER_B),
    ).toBe(true)
    expect(
      (
        await botPacksForTurn({ sessionId: BOT, teamId: 'team', turn: 't2', begin: true }, deps)
      )?.hiddenMcpIds.has(SERVER_B),
    ).toBe(false)
  })

  test('refuses an off pack, an unknown name and a pack that is not authorized, with the same answer', async () => {
    const deps = fakePackDeps({
      sources: {
        [BOT]: {
          sessionId: BOT,
          userId: 'owner',
          teamId: 'team',
          mcpServerIds: [SERVER_A, SERVER_C],
        },
      },
      states: { [BOT]: { [mcpA]: 'off', [skill]: 'catalog' } },
    })
    const off = await call(deps, 'use_pack', 'crm', 't1')
    const unknown = await call(deps, 'use_pack', 'nothing', 't1')
    const unauthorized = await call(deps, 'use_pack', 'billing', 't1')

    for (const out of [off, unknown, unauthorized]) {
      expect(out.isError).toBe(true)
      expect(out.content[0]!.text).toContain('pack_not_found')
    }
    expect(deps.packsOf(BOT)).toEqual([])
  })

  test('use_pack on an always pack stores nothing and widens nothing', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [skill]: 'catalog' } } })
    const out = await call(deps, 'use_pack', 'crm', 't1')

    expect(out.content[0]!.text).toContain('already available')
    expect(deps.packsOf(BOT)).toEqual([])
  })

  test('only authorized items can ever be loaded: the loaded set is a subset of the Bot items', async () => {
    const deps = fakePackDeps({
      sources: {
        [BOT]: { sessionId: BOT, userId: 'owner', teamId: 'team', mcpServerIds: [SERVER_A] },
      },
      states: { [BOT]: { [mcpA]: 'catalog' } },
    })

    await call(deps, 'use_pack', `mcp:${SERVER_B}`, 't1')
    await call(deps, 'use_pack', 'crm', 't1')
    expect(deps.packsOf(BOT).map((e) => e.id)).toEqual([mcpA])
  })

  test('drop_pack applies at the end of the turn', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })

    await call(deps, 'use_pack', 'billing', 't1')
    await call(deps, 'drop_pack', 'billing', 't2')
    const sameTurn = await botPacksForTurn(
      { sessionId: BOT, teamId: 'team', turn: 't2', begin: true },
      deps,
    )
    const after = await botPacksForTurn(
      { sessionId: BOT, teamId: 'team', turn: 't3', begin: true },
      deps,
    )

    expect(sameTurn?.hiddenMcpIds.has(SERVER_B)).toBe(false)
    expect(after?.hiddenMcpIds.has(SERVER_B)).toBe(true)
  })

  test('drop_pack of a pack that is not loaded is an error', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })

    expect((await call(deps, 'drop_pack', 'billing', 't1')).isError).toBe(true)
  })

  test('a load in one session does not reach another session of the same Bot', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })

    await call(deps, 'use_pack', 'billing', 't1')
    expect(
      (
        await botPacksForTurn(
          { sessionId: 'task-2', teamId: 'team', turn: 't2', begin: true },
          deps,
        )
      )?.hiddenMcpIds.has(SERVER_B) ?? true,
    ).toBe(true)
  })
})

describe('use_pack grants nothing', () => {
  test('its answer only names the pack: no tool, url, credential or approval field', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })
    const out = await call(deps, 'use_pack', 'billing', 't1')
    const body = JSON.parse(out.content[0]!.text) as Record<string, unknown>

    expect(Object.keys(body).sort((x, y) => x.localeCompare(y))).toEqual(['note', 'ok', 'pack'])
  })

  test('hiding only narrows the selected servers; it never adds one', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpA]: 'catalog', [mcpB]: 'off' } } })
    const turn = await botPacksForTurn(
      { sessionId: BOT, teamId: 'team', turn: 't1', begin: true },
      deps,
    )
    const selected = [SERVER_A, SERVER_B]
    const kept = selected.filter((id) => !turn?.hiddenMcpIds.has(id))

    expect(kept.every((id) => selected.includes(id))).toBe(true)
    expect(kept).toEqual([])
  })

  test('use_pack refuses a pack that was not offered when the turn began', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'off', [skill]: 'catalog' } } })

    await botPacksForTurn({ sessionId: BOT, teamId: 'team', turn: 't1', begin: true }, deps)
    deps.stateMap.set(BOT, { [mcpB]: 'catalog', [skill]: 'catalog' })
    const out = await call(deps, 'use_pack', 'billing', 't1')

    expect(out.isError).toBe(true)
    expect(out.content[0]!.text).toContain('pack_not_found')
  })

  test('two drops at once both land, and a load beside a drop keeps both', async () => {
    const deps = fakePackDeps({
      states: { [BOT]: { [mcpA]: 'catalog', [mcpB]: 'catalog', [skill]: 'catalog' } },
    })

    await call(deps, 'use_pack', 'crm', 't1')
    await call(deps, 'use_pack', 'billing', 't1')
    await Promise.all([
      call(deps, 'drop_pack', 'crm', 't2'),
      call(deps, 'drop_pack', 'billing', 't2'),
      call(deps, 'use_pack', 'deploy-checklist', 't2'),
    ])
    const rows = deps.packsOf(BOT)

    expect(rows.find((r) => r.id === mcpA)?.dropped).toBe(2)
    expect(rows.find((r) => r.id === mcpB)?.dropped).toBe(2)
    expect(rows.find((r) => r.id === skill)?.dropped).toBeUndefined()
  })

  test('a load that races a new choice of states does not survive it', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })
    const context = (await readPackContext(BOT, 'team', deps))!

    await Promise.all([
      call(deps, 'use_pack', 'billing', 't1'),
      saveBotStates(context.bot, { [mcpB]: 'catalog' }, deps),
    ])
    await saveBotStates(context.bot, { [mcpB]: 'catalog' }, deps)
    expect(
      (
        await botPacksForTurn({ sessionId: BOT, teamId: 'team', turn: 't9', begin: true }, deps)
      )?.hiddenMcpIds.has(SERVER_B),
    ).toBe(true)
  })

  test('an older turn still running does not undo what a newer one dropped', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })

    await call(deps, 'use_pack', 'billing', 't1')
    await call(deps, 'drop_pack', 'billing', 't2')
    const late = await call(deps, 'use_pack', 'billing', 't1')

    expect(late.isError).toBe(true)
    expect(late.content[0]!.text).toContain('pack_changed')
    expect((await call(deps, 'use_pack', 'billing', 't2')).isError).toBeFalsy()
  })

  test('a drop that lands while a load is on its way wins', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })
    const write = deps.store.load.bind(deps.store)

    deps.store.load = async (...args) => {
      await call(deps, 'drop_pack', 'billing', 't1')

      return write(...args)
    }
    const out = await call(deps, 'use_pack', 'billing', 't1')

    expect(out.isError).toBe(true)
    expect(deps.packsOf(BOT)[0]?.dropped).toBe(1)
  })

  test('a turn the server never began loads nothing', async () => {
    const deps = fakePackDeps({ states: { [BOT]: { [mcpB]: 'catalog' } } })
    const module = await botPacksToolModule(ctx('stranger'), deps)
    const out = (await module.handlers(ctx('stranger')).use_pack!({ name: 'billing' })) as {
      isError?: boolean
    }

    expect(out.isError).toBe(true)
    expect(deps.packsOf(BOT)).toEqual([])
  })

  test('use_pack accepts only what the catalog block printed, not what the limits cut', async () => {
    const servers = Array.from({ length: 45 }, (_, n) => ({
      id: (n + 100).toString(16).padStart(24, '0'),
      name: `server-${String(n).padStart(2, '0')}`,
    }))
    const deps = fakePackDeps({
      servers,
      sources: {
        [BOT]: {
          sessionId: BOT,
          userId: 'owner',
          teamId: 'team',
          mcpServerIds: servers.map((s) => s.id),
        },
      },
      states: {
        [BOT]: Object.fromEntries(servers.map((s) => [`mcp:${s.id}`, 'catalog' as const])),
      },
    })

    expect((await call(deps, 'use_pack', 'server-00', 't1')).isError).toBeFalsy()
    const cut = await call(deps, 'use_pack', 'server-44', 't1')

    expect(cut.isError).toBe(true)
    expect(cut.content[0]!.text).toContain('pack_not_found')
  })
})
