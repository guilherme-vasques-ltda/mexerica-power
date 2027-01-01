import { describe, expect, test } from 'bun:test'

import { assertPackOpen } from '../composio-action-parts'

import { assertConnectorAllowed, packGateAtCall } from './call-guard'
import { botPacksForTurn, readPackContext } from './context'
import { MAX_STATES, PACK_KINDS, parsePackStates } from './model'
import { mergedStates, packView } from './routes'
import { CONNECTOR, OTHER_PACKS, PLUGIN, SERVER_A, SERVER_B, fakePackDeps } from './test-support'
import { botPacksToolModule } from './tools'

import type { PackKind, PackStates } from './model'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const BOT = 'bot-1'
const plugin = `plugin:${PLUGIN}`
const connector = `connector:${CONNECTOR}`
const skill = 'skill:release-notes'
const withStates = (states: PackStates) =>
  fakePackDeps({ others: OTHER_PACKS, states: { [BOT]: states } })
const begin = (deps: ReturnType<typeof fakePackDeps>, turn: string, guest = false) =>
  botPacksForTurn({ sessionId: BOT, teamId: 'team', turn, begin: true, guest }, deps)
const ctx = (turn: string, userId = 'owner') =>
  ({
    sessionId: BOT,
    teamId: 'team',
    userId,
    conversationOwnerUserId: 'owner',
    callerTurnKey: turn,
  }) as PreviewToolContext

async function call(
  deps: ReturnType<typeof fakePackDeps>,
  tool: string,
  name: string,
  context: PreviewToolContext,
) {
  const module = await botPacksToolModule(context, deps)

  return (await module.handlers(context)[tool]!({ name })) as {
    isError?: boolean
    content: { text: string }[]
  }
}

describe('connections, connectors and team skills as packs', () => {
  test('each kind is hidden under its own key, and only what is on request is listed', async () => {
    const turn = await begin(
      withStates({ [plugin]: 'off', [connector]: 'catalog', [skill]: 'catalog' }),
      't1',
    )

    expect([...turn!.hiddenPluginIds]).toEqual([PLUGIN])
    expect([...turn!.hiddenConnectorIds]).toEqual([CONNECTOR])
    expect([...turn!.hiddenSkills]).toEqual(['release-notes'])
    expect(turn!.hiddenMcpIds.size).toBe(0)
    expect(turn!.catalogBlock).toContain('connector:mexerica-titanos')
    expect(turn!.catalogBlock).toContain('skill:release-notes')
    expect(turn!.catalogBlock).not.toContain('notion')
  })

  test('a turn reads only the kinds the owner chose something for', async () => {
    const asked: PackKind[][] = []
    const deps = withStates({ [skill]: 'off' })
    const { others } = deps

    deps.others = (source, kinds) => {
      asked.push([...kinds])

      return others(source, kinds)
    }
    deps.servers = () => Promise.reject(new Error('servers were read'))
    await begin(deps, 't1')
    expect(asked).toEqual([['skill']])
    deps.stateMap.set(BOT, {})
    expect(await begin(deps, 't2')).toBeNull()
    expect(asked[1]).toEqual([])
  })

  test('a loaded connection opens for calls from the next turn and closes at once on drop', async () => {
    const deps = withStates({ [plugin]: 'catalog' })
    const open = async (turn: string) =>
      (await packGateAtCall(BOT, 'team', turn, deps))('plugin', PLUGIN)

    await begin(deps, 't1')
    expect((await call(deps, 'use_pack', 'plugin:notion-000004', ctx('t1'))).isError).toBeFalsy()
    expect(await open('t1')).toBe(false)
    expect((await begin(deps, 't2'))?.hiddenPluginIds.size).toBe(0)
    expect(await open('t2')).toBe(true)
    await call(deps, 'drop_pack', 'notion-000004', ctx('t2'))
    expect(await open('t2')).toBe(false)
  })

  test('a dropped skill is said to leave from the next message, never at once', async () => {
    const deps = withStates({ [skill]: 'catalog' })

    await begin(deps, 't1')
    await call(deps, 'use_pack', 'release-notes', ctx('t1'))
    expect((await begin(deps, 't2'))?.hiddenSkills.size).toBe(0)
    const out = await call(deps, 'drop_pack', 'release-notes', ctx('t2'))

    expect(out.content[0]!.text).toContain('from your next message')
    expect(out.content[0]!.text).not.toContain('stops working now')
    expect((await begin(deps, 't3'))?.hiddenSkills.has('release-notes')).toBe(true)
  })

  test("someone else's turn is not told of the owner's connections and cannot load one", async () => {
    const deps = withStates({ [plugin]: 'catalog', [connector]: 'catalog', [skill]: 'catalog' })
    const turn = await begin(deps, 't1', true)

    expect(turn!.catalogBlock).not.toContain('notion')
    expect(turn!.catalogBlock).not.toContain('titanos')
    expect(turn!.catalogBlock).toContain('skill:release-notes')
    expect(turn!.hiddenPluginIds.has(PLUGIN)).toBe(true)
    expect((await call(deps, 'use_pack', 'notion-000004', ctx('t1', 'guest'))).isError).toBe(true)
  })

  test("a guest's turn does not forget what the owner loaded", async () => {
    const deps = withStates({ [plugin]: 'catalog', [skill]: 'catalog' })

    await begin(deps, 't1')
    await call(deps, 'use_pack', 'notion-000004', ctx('t1'))
    await begin(deps, 't2', true)
    expect((await begin(deps, 't3'))?.hiddenPluginIds.size).toBe(0)
  })

  test('a connector account that is off is refused at the call, the others pass', async () => {
    const deps = withStates({ [connector]: 'off' })
    const agent = { sessionId: BOT, turnKey: 't1' }

    await expect(assertConnectorAllowed(agent, 'team', CONNECTOR, deps)).rejects.toMatchObject({
      status: 403,
    })
    await assertConnectorAllowed(agent, 'team', SERVER_A, deps)
  })

  test('a connection with no gate, or an open one, passes; a closed one is refused', async () => {
    const row = { _id: { toHexString: () => PLUGIN } } as never
    const bot = (packGate?: () => Promise<(id: string) => boolean>) => ({ packGate }) as never

    await assertPackOpen(bot(), row)
    await assertPackOpen(
      bot(() => Promise.resolve(() => true)),
      row,
    )
    await expect(
      assertPackOpen(
        bot(() => Promise.resolve((id) => id !== PLUGIN)),
        row,
      ),
    ).rejects.toMatchObject({ status: 403, code: 'connection_policy_denied' })
  })
})

describe('contract with an app from before the other kinds', () => {
  const states: PackStates = { [`mcp:${SERVER_A}`]: 'off', [plugin]: 'off' }

  test('it reads servers only under `packs`; the rest comes apart, named for the owner', async () => {
    const view = packView((await readPackContext(BOT, 'team', withStates(states)))!)

    expect(new Set(view.packs.map(({ kind }) => kind))).toEqual(new Set(['mcp']))
    expect(view.otherPacks.map(({ name, state }) => [name, state])).toEqual([
      ['Notion da equipe', 'off'],
      ['Titanos', 'always'],
      ['release-notes', 'always'],
    ])
  })

  test('its save keeps the choices it does not show, and a new app replaces them all', () => {
    const sent: PackStates = { [`mcp:${SERVER_B}`]: 'catalog' }

    const listed = new Set([...Object.keys(states), ...Object.keys(sent)])

    expect(mergedStates(states, sent, ['mcp'], listed)).toEqual({ ...sent, [plugin]: 'off' })
    expect(mergedStates(states, sent, PACK_KINDS, listed)).toEqual(sent)
    expect(mergedStates(states, { [skill]: 'off' }, ['mcp'], listed)).toBeNull()
  })

  test('a save keeps the choice of a pack the list does not show now, while there is room', () => {
    const sent: PackStates = { [`mcp:${SERVER_B}`]: 'catalog' }
    const full = Object.fromEntries(
      Array.from({ length: MAX_STATES }, (_, n) => [`skill:s${String(n)}`, 'off' as const]),
    )

    expect(
      mergedStates({ [connector]: 'off', [plugin]: 'off' }, sent, PACK_KINDS, new Set([plugin])),
    ).toEqual({ ...sent, [connector]: 'off' })
    const packed = mergedStates(full, sent, PACK_KINDS, new Set())!

    expect(Object.keys(packed)).toHaveLength(MAX_STATES)
    expect(packed).toMatchObject(sent)
  })

  test('ids of every kind are accepted, and nothing that could not be one', () => {
    expect(
      Object.keys(parsePackStates({ [plugin]: 'off', [connector]: 'off', [skill]: 'off' })!),
    ).toHaveLength(3)
    for (const id of ['plugin:x', 'skill:a,b', 'skill:../x', 'skill:', `other:${PLUGIN}`])
      expect(parsePackStates({ [id]: 'off' })).toBeNull()
  })
})

test('only a missing on-request skill signals the owner, without exposing saved names', () => {
  const states = {
    'skill:private': 'catalog',
    'skill:hidden': 'off',
    'plugin:abc': 'catalog',
  } as const
  const view = packView({ states, items: [] })

  expect(view).toEqual({ packs: [], otherPacks: [], missingRequestedSkill: true })
  expect(JSON.stringify(view)).not.toContain('private')
  const skill = { id: 'skill:private', name: 'private', kind: 'skill', description: '' } as const

  expect(packView({ states, items: [skill] }).missingRequestedSkill).toBeUndefined()
  expect(
    packView({ states: { 'skill:hidden': 'off' }, items: [] }).missingRequestedSkill,
  ).toBeUndefined()
})
