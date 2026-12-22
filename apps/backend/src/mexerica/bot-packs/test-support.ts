import { MAX_LOADED, NO_SESSION_PACKS } from './model'

import type { PackDeps, PackSource } from './context'
import type { LoadedPack, PackItem, PackStates } from './model'

const HEX = (n: number) => n.toString(16).padStart(24, '0')

export const SERVER_A = HEX(1)
export const SERVER_B = HEX(2)
export const SERVER_C = HEX(3)
export const PLUGIN = HEX(4)
export const CONNECTOR = HEX(5)

/** One pack of each kind beyond servers. */
export const OTHER_PACKS: PackItem[] = [
  {
    id: `plugin:${PLUGIN}`,
    kind: 'plugin',
    name: 'notion-000004',
    title: 'Notion da equipe',
    description: 'A notion connection of this Bot.',
  },
  {
    id: `connector:${CONNECTOR}`,
    kind: 'connector',
    name: 'mexerica-titanos',
    title: 'Titanos',
    description: 'Tools from Titanos.',
  },
  { id: 'skill:release-notes', kind: 'skill', name: 'release-notes', description: 'Writes notes.' },
]

type Row = { generation: number; seq: number; turns: Map<string, number>; packs: LoadedPack[] }

/** In-memory dependencies: the same rules as the live ones, with no database. */
export function fakePackDeps(
  input: {
    enabled?: boolean
    sources?: Record<string, PackSource | null | undefined>
    servers?: { id: string; name: string }[]
    others?: PackItem[]
    states?: Record<string, PackStates>
  } = {},
) {
  const states = new Map(Object.entries(input.states ?? {}))
  const generations = new Map<string, number>()
  const rows = new Map<string, Row>()
  const servers = input.servers ?? [
    { id: SERVER_A, name: 'crm' },
    { id: SERVER_B, name: 'billing' },
    { id: SERVER_C, name: 'deploy-checklist' },
  ]
  const current = (botId: string, sessionId: string, generation: number) => {
    const row = rows.get(`${botId}:${sessionId}`)

    return row?.generation === generation ? row : undefined
  }
  const view = (row: Row | undefined) =>
    row
      ? {
          packs: [...row.packs],
          order: (turn: string | undefined) => (turn && row.turns.get(turn)) || 0,
        }
      : NO_SESSION_PACKS
  const deps: PackDeps & {
    stateMap: Map<string, PackStates>
    packsOf: (sessionId: string, botId?: string) => LoadedPack[]
  } = {
    stateMap: states,
    packsOf: (sessionId, botId = sessionId) => rows.get(`${botId}:${sessionId}`)?.packs ?? [],
    enabled: () => input.enabled ?? true,
    source: (sessionId) =>
      Promise.resolve(
        input.sources && sessionId in input.sources
          ? input.sources[sessionId]
          : {
              sessionId,
              userId: 'owner',
              teamId: 'team',
              mcpServerIds: [SERVER_A, SERVER_B, SERVER_C],
            },
      ),
    servers: (_team, ids) => Promise.resolve(servers.filter((s) => ids.includes(s.id))),
    others: (_source, kinds) =>
      Promise.resolve((input.others ?? []).filter((item) => kinds.has(item.kind))),
    store: {
      bot: ({ botId }) =>
        Promise.resolve({
          states: states.get(botId) ?? {},
          generation: generations.get(botId) ?? 0,
        }),
      saveStates: ({ botId }, next) => {
        states.set(botId, next)
        generations.set(botId, (generations.get(botId) ?? 0) + 1)

        return Promise.resolve()
      },
      session: ({ botId }, sessionId, generation) =>
        Promise.resolve(view(current(botId, sessionId, generation))),
      beginTurn: ({ botId }, sessionId, generation, { turn, known }) => {
        const key = `${botId}:${sessionId}`
        const old = rows.get(key)

        if (old && old.generation > generation) return Promise.resolve(NO_SESSION_PACKS)
        const row =
          current(botId, sessionId, generation) ??
          ({ generation, seq: old?.seq ?? 0, turns: new Map(), packs: [] } satisfies Row)

        row.packs = row.packs.filter((p) => p.dropped !== undefined || known.includes(p.id))
        if (!row.turns.has(turn)) row.turns.set(turn, ++row.seq)
        rows.set(key, row)

        return Promise.resolve(view(row))
      },
      load: ({ botId }, sessionId, generation, { id, rev }) => {
        const row = current(botId, sessionId, generation)
        const others = row?.packs.filter((p) => p.id !== id) ?? []

        if (
          !row ||
          (row.packs.find((p) => p.id === id)?.rev ?? 0) !== rev ||
          others.length >= MAX_LOADED
        )
          return Promise.resolve(false)
        row.packs = [...others, { id, rev: rev + 1, since: row.seq }]

        return Promise.resolve(true)
      },
      drop: ({ botId }, sessionId, generation, id) => {
        const row = current(botId, sessionId, generation)

        if (row) {
          const old = row.packs.find((p) => p.id === id) ?? { rev: 0, since: row.seq }

          row.packs = [
            ...row.packs.filter((p) => p.id !== id),
            { id, rev: old.rev + 1, since: old.since, dropped: row.seq },
          ]
        }

        return Promise.resolve()
      },
    },
    now: () => new Date(0),
  }

  return deps
}
