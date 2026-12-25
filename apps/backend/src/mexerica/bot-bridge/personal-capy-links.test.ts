import { expect, test } from 'bun:test'

import { AgentApiError } from './agent-clients'
import { operation } from './operations'
import { CAPY_LINK_LIMIT, runCapyLinks } from './personal-capy-links'

import type { CapyLinkOp, LinkConnection } from './personal-capy-links'
import type { CapyLink } from './agents'

const revision = 'a'.repeat(64)
const key = 'fictitious-key-not-for-authentication'
const power = '11111111-1111-4111-8111-111111111111'
const other = '22222222-2222-4222-8222-222222222222'
const captain = (id: string, projectId: string | null, extra: object = {}) => ({
  id,
  name: id,
  projectId,
  status: 'idle',
  archived: false,
  ...extra,
})
const captains = [
  captain('jam_one', 'capy_orchard'),
  captain('jam_two', 'capy_orchard'),
  captain('jam_free', null),
]
const byCaptain = (sourceId: string, mexericaProject = power): CapyLink => ({
  source: 'captain',
  sourceId,
  mexericaProject,
})
const byProject = (sourceId: string, mexericaProject = power): CapyLink => ({
  source: 'project',
  sourceId,
  mexericaProject,
})

function setup(links: CapyLink[] = [], objects: Record<string, unknown> = {}) {
  const paths: string[] = []
  const state = { links, visible: new Set([power, other]), revision, gone: false }
  const known: Record<string, unknown> = {
    '/captains?limit=100': { items: captains, cursor: null },
    '/projects': { items: [{ id: 'capy_orchard', name: 'Orchard', repos: [{ secret: 'x' }] }] },
    '/projects/capy_orchard': { id: 'capy_orchard', name: 'Orchard' },
    ...Object.fromEntries(captains.map((row) => [`/captains/${row.id}`, row])),
    ...objects,
  }
  const authorize = async (): Promise<LinkConnection | null> =>
    state.gone
      ? null
      : {
          revision: state.revision,
          open: () => key,
          links: state.links,
          visible: new Set(state.visible),
          save: async ({ source, sourceId, mexericaProject }) => {
            state.links = state.links.filter(
              (item) => item.source !== source || item.sourceId !== sourceId,
            )
            if (mexericaProject) state.links.push({ source, sourceId, mexericaProject })

            return true
          },
        }
  const get = async (path: string, received: string) => {
    expect(received).toBe(key)
    paths.push(path)
    if (!(path in known)) throw new AgentApiError('rejected', 404)
    const value = known[path]

    if (value instanceof Error) throw value

    return value
  }
  const run = (op: CapyLinkOp) => runCapyLinks(op, authorize, get)
  const tree = async () => {
    const read = await run({ kind: 'capy-tree' })

    if (!('links' in read)) throw new Error('not a tree')

    return read.captains.map((row) => [row.id, row.mexericaProject])
  }

  return { paths, state, run, tree, authorize, get }
}

const set = (
  source: CapyLink['source'],
  sourceId: string,
  mexericaProject: string | null,
): CapyLinkOp => ({ kind: 'capy-link', revision, source, sourceId, mexericaProject })

test('nothing linked reads nothing from Capy', async () => {
  const api = setup()

  expect(await api.run({ kind: 'capy-tree' })).toEqual({
    connected: true,
    revision,
    links: [],
    captains: [],
  })
  expect(api.paths).toEqual([])
})

test('a Capy project brings its Captains, and a Captain of its own wins over it', async () => {
  const api = setup([byProject('capy_orchard'), byCaptain('jam_two', other)])

  expect(await api.tree()).toEqual([
    ['jam_one', power],
    ['jam_two', other],
  ])
})

test('two sources in one team project list each Captain once', async () => {
  const api = setup([byCaptain('jam_one'), byProject('capy_orchard'), byCaptain('jam_free')])

  expect(await api.tree()).toEqual([
    ['jam_one', power],
    ['jam_two', power],
    ['jam_free', power],
  ])
})

test('a Captain on a later page is followed through its project', async () => {
  const api = setup([byProject('capy_far')], {
    '/captains?limit=100': { items: captains, cursor: '1:jam_free' },
    '/captains?limit=100&cursor=1%3Ajam_free': {
      items: [captain('jam_far', 'capy_far')],
      cursor: null,
    },
  })

  expect(await api.tree()).toEqual([['jam_far', power]])
})

test('a missing or archived Captain and a team project out of sight show nothing', async () => {
  const api = setup([byCaptain('jam_gone'), byCaptain('jam_old'), byCaptain('jam_one', other)], {
    '/captains/jam_old': captain('jam_old', null, { archived: true }),
  })

  api.state.visible = new Set([power])
  const read = await api.run({ kind: 'capy-tree' })

  expect(read).toMatchObject({ captains: [], links: [{ sourceId: 'jam_gone' }, {}] })
  expect(JSON.stringify(read)).not.toContain(other)
  expect(api.paths).not.toContain('/captains/jam_one')
})

test('losing the team project or the connection while Capy answers drops the answer', async () => {
  const api = setup([byCaptain('jam_one')])
  const during = (change: () => void) =>
    runCapyLinks({ kind: 'capy-tree' }, api.authorize, async (path, value) => {
      change()

      return api.get(path, value)
    })

  expect(await during(() => api.state.visible.delete(power))).toMatchObject({
    links: [],
    captains: [],
  })
  api.state.visible.add(power)
  const replaced = () => {
    api.state.revision = 'b'.repeat(64)
  }

  await expect(during(replaced)).rejects.toMatchObject({
    code: 'agent_unauthorized',
  })
  api.state.revision = revision
  const disconnected = () => {
    api.state.gone = true
  }

  await expect(during(disconnected)).rejects.toMatchObject({
    code: 'agent_unauthorized',
  })
  expect(await api.run({ kind: 'capy-tree' })).toEqual({ connected: false })
})

test('links, changes and unlinks a source, keeping one destination', async () => {
  const api = setup()

  await api.run(set('project', 'capy_orchard', power))
  await api.run(set('captain', 'jam_free', power))
  await api.run(set('project', 'capy_orchard', other))
  expect(api.state.links).toEqual([byCaptain('jam_free'), byProject('capy_orchard', other)])

  api.paths.length = 0
  await api.run(set('project', 'capy_orchard', null))
  expect(api.state.links).toEqual([byCaptain('jam_free')])
  expect(api.paths).toEqual([])
})

test('refuses a team project out of sight, a source out of reach and a link too many', async () => {
  const api = setup()

  api.state.visible = new Set([power])
  await expect(api.run(set('captain', 'jam_one', other))).rejects.toMatchObject({
    code: 'bridge_unavailable',
  })
  expect(api.paths).toEqual([])
  await expect(api.run(set('captain', 'jam_missing', power))).rejects.toMatchObject({
    code: 'agent_unauthorized',
  })
  api.state.links = Array.from({ length: CAPY_LINK_LIMIT }, (_, n) => byCaptain(`jam_${n}`))
  await expect(api.run(set('captain', 'jam_one', power))).rejects.toMatchObject({
    code: 'bridge_conflict',
  })
  expect(api.state.links).toHaveLength(CAPY_LINK_LIMIT)
})

test('offers only ids and names, and an unreachable Capy is not a refusal', async () => {
  const offer = await setup().run({ kind: 'capy-sources', revision })

  expect(offer).toMatchObject({ projects: [{ id: 'capy_orchard', name: 'Orchard' }] })
  expect(JSON.stringify(offer)).not.toContain('secret')

  const down = setup([byCaptain('jam_one')], {
    '/captains/jam_one': new AgentApiError('unavailable', 503),
  })

  await expect(down.run({ kind: 'capy-tree' })).rejects.toBeInstanceOf(AgentApiError)
})

test('the write names one source and a team project id, nothing else', () => {
  const op = set('captain', 'jam_one', power)

  expect(operation.safeParse(op).success).toBe(true)
  expect(operation.safeParse({ ...op, mexericaProject: null }).success).toBe(true)
  for (const bad of [
    { ...op, mexericaProject: 'Orchard' },
    { ...op, source: 'thread' },
    { ...op, sourceId: '../threads' },
    { ...op, name: 'Orchard' },
    { ...op, revision: undefined },
  ])
    expect(operation.safeParse(bad).success).toBe(false)
})
