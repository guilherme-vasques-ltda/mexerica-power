import type { PackDeps, PackSource } from './context'
import type { LoadedPack, PackStates } from './model'

const HEX = (n: number) => n.toString(16).padStart(24, '0')

export const SERVER_A = HEX(1)
export const SERVER_B = HEX(2)

/** In-memory dependencies: the same rules as the live ones, with no database. */
export function fakePackDeps(
  input: {
    enabled?: boolean
    sources?: Record<string, PackSource>
    servers?: { id: string; name: string }[]
    skills?: { name: string; description: string }[]
    states?: Record<string, PackStates>
  } = {},
) {
  const states = new Map(Object.entries(input.states ?? {}))
  const loaded = new Map<string, (LoadedPack & { generation?: number })[]>()
  const generations = new Map<string, number>()
  const turns = new Map<string, string>()
  const servers = input.servers ?? [
    { id: SERVER_A, name: 'crm' },
    { id: SERVER_B, name: 'billing' },
  ]
  const deps: PackDeps & {
    loadedMap: Map<string, LoadedPack[]>
    stateMap: Map<string, PackStates>
  } = {
    loadedMap: loaded,
    stateMap: states,
    enabled: () => input.enabled ?? true,
    source: (sessionId) =>
      Promise.resolve(
        input.sources?.[sessionId] ?? {
          sessionId,
          userId: 'owner',
          teamId: 'team',
          mcpServerIds: [SERVER_A, SERVER_B],
        },
      ),
    servers: (_team, ids) => Promise.resolve(servers.filter((s) => ids.includes(s.id))),
    skills: () =>
      Promise.resolve(
        input.skills ?? [{ name: 'deploy-checklist', description: 'Steps to ship a release' }],
      ),
    store: {
      states: ({ botId }) => Promise.resolve(states.get(botId) ?? {}),
      generation: ({ botId }) => Promise.resolve(generations.get(botId) ?? 0),
      saveStates: ({ botId }, next) => {
        states.set(botId, next)
        generations.set(botId, (generations.get(botId) ?? 0) + 1)

        return Promise.resolve()
      },
      loaded: ({ botId }, sessionId, generation) =>
        Promise.resolve(
          (loaded.get(`${botId}:${sessionId}`) ?? [])
            .filter((entry) => (entry.generation ?? generation) === generation)
            .map(({ generation: _generation, ...entry }) => entry),
        ),
      load: ({ botId }, sessionId, generation, pack) => {
        const key = `${botId}:${sessionId}`
        const list = loaded.get(key) ?? []
        const entry = list.find((candidate) => candidate.id === pack.id)

        loaded.set(
          key,
          entry
            ? list.map((c) => (c === entry ? { id: c.id, since: c.since, generation } : c))
            : [...list, { id: pack.id, since: pack.since, generation }],
        )

        return Promise.resolve()
      },
      drop: ({ botId }, sessionId, generation, id, turn) => {
        const key = `${botId}:${sessionId}`

        loaded.set(
          key,
          (loaded.get(key) ?? []).map((c) =>
            c.id === id && (c.generation ?? generation) === generation
              ? { ...c, dropTurn: turn }
              : c,
          ),
        )

        return Promise.resolve()
      },
      forget: ({ botId }, sessionId, entries) => {
        const key = `${botId}:${sessionId}`

        loaded.set(
          key,
          (loaded.get(key) ?? []).filter(
            (c) =>
              !entries.some(
                (e) => e.id === c.id && e.since === c.since && e.dropTurn === c.dropTurn,
              ),
          ),
        )

        return Promise.resolve()
      },
      turn: ({ botId }, sessionId) => Promise.resolve(turns.get(`${botId}:${sessionId}`)),
      markTurn: ({ botId }, sessionId, turn) => {
        turns.set(`${botId}:${sessionId}`, turn)

        return Promise.resolve()
      },
    },
    now: () => new Date(0),
  }

  return deps
}
