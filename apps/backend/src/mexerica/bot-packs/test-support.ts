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
  const loaded = new Map<string, LoadedPack[]>()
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
      saveStates: ({ botId }, next) => {
        states.set(botId, next)

        return Promise.resolve()
      },
      loaded: ({ botId }, sessionId) => Promise.resolve(loaded.get(`${botId}:${sessionId}`) ?? []),
      clearLoaded: ({ botId }) => {
        for (const key of [...loaded.keys()]) if (key.startsWith(`${botId}:`)) loaded.delete(key)

        return Promise.resolve()
      },
      saveLoaded: ({ botId }, sessionId, next) => {
        loaded.set(`${botId}:${sessionId}`, next)

        return Promise.resolve()
      },
    },
    now: () => new Date(0),
  }

  return deps
}
