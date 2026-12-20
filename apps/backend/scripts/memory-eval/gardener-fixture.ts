import { fingerprint, pack } from '@/mexerica/memory-hybrid/cache'
import { DIMENSIONS } from '@/mexerica/memory-hybrid/rank'

import { runGardener } from './gardener'

import type { FixtureRow, GardenerInput, Snapshot } from './gardener'
import type { ReadPath } from './gardener-evidence'
import type { Owner } from '@/mexerica/memory-control/settings'

const vector = (x: number) =>
  Array.from({ length: DIMENSIONS }, (_, i) => {
    if (i === 0) return x
    if (i === 1) return Math.sqrt(1 - x * x)

    return 0
  })

export function fixture() {
  const owner = { userId: 'demo-member', teamId: 'demo-team' }
  const repo = { fullName: 'demo/garden', branch: 'main' }
  const project = 'demo-project'
  const date = new Date('2020-01-01T00:00:00Z')
  const removed = 'src/old-list.ts'
  const claim = `A lista está no arquivo ${removed}`
  const before = '1'.repeat(40)
  const after = '2'.repeat(40)
  const trees = new Map([
    [before, new Set([removed, 'src/current.ts'])],
    [after, new Set(['src/current.ts'])],
  ])

  const row = (id: string, text: string, x: number, change?: Partial<FixtureRow>): FixtureRow => ({
    id,
    text,
    scope: 'personal',
    ownerUserId: owner.userId,
    teamId: owner.teamId,
    type: 'fact',
    categories: [],
    source: 'save_memory',
    origin: 'saved',
    revision: 1,
    conversationId: id === 'f' ? 'task-f' : 'task-a',
    createdAt: date,
    updatedAt: date,
    hybridVector: pack(fingerprint(text), vector(x)),
    ...change,
  })
  const snapshot: Snapshot = {
    owner,
    enabled: true,
    teamMember: true,
    preferences: {
      revision: 1,
      paused: false,
      reviewEnabled: true,
      ignoredSources: [],
      temporaryTasks: [],
    },
    reviewSeq: 1,
    rows: [
      row('a', 'Prefiro organizar as tarefas por prioridade', 1),
      row('b', 'Costumo pôr as tarefas mais urgentes primeiro', 0.99, { conversationId: 'task-b' }),
      row('e', 'PREFIRO organizar as tarefas por prioridade!', 1),
      row('h', 'A ordem que escolhi começa pelo mais urgente', 1, { origin: 'human' }),
      row('x', 'Ordeno tarefas por urgência', 1, { teamId: 'other-team' }),
      row('f', claim, 0),
    ],
    sources: [
      { ...owner, id: 'task-a', privateTask: true },
      { ...owner, id: 'task-b', privateTask: true },
      { ...owner, id: 'task-f', privateTask: true, projectId: project },
    ],
    projects: [
      {
        _id: project,
        teamId: owner.teamId,
        name: 'Horta de exemplo',
        folder: 'horta',
        instructions: '',
        repos: [repo],
        visibility: 'team',
        memberIds: [],
        createdBy: 'demo-editor',
        revision: 1,
        createdAt: date,
        updatedAt: date,
      },
    ],
    facts: [
      {
        id: 'f',
        memoryRevision: 1,
        textHash: fingerprint(claim),
        repo: repo.fullName,
        branch: repo.branch,
        path: removed,
        lastKnownCommit: before,
      },
    ],
  }
  const readPath: ReadPath = async ({ at, ancestor, ...target }, signal) => {
    signal.throwIfAborted()
    if (
      target.userId !== owner.userId ||
      target.teamId !== owner.teamId ||
      target.projectId !== project ||
      target.repo !== repo.fullName ||
      target.branch !== repo.branch
    )
      return
    const commit = at === 'head' ? after : at
    const tree = trees.get(commit)

    if (tree)
      return {
        ...target,
        commit,
        state: tree.has(target.path) ? 'file' : 'absent',
        ...(commit === after && ancestor === before ? { descendsFrom: before } : {}),
      }
  }

  return { snapshot, readPath }
}

export function fixtureWorkers() {
  const leases = new Map<string, { userId: string; controller: AbortController }>()
  const active = new Map<string, number>()

  const humanStarts = (userId: string) => {
    active.set(userId, (active.get(userId) ?? 0) + 1)
    for (const entry of leases.values()) {
      if (entry.userId === userId) entry.controller.abort()
    }
    let ended = false

    return () => {
      if (ended) return
      ended = true
      const count = active.get(userId) ?? 0

      if (count <= 1) active.delete(userId)
      else active.set(userId, count - 1)
    }
  }

  const cycle = async (owner: Owner, input: Omit<GardenerInput, 'signal'>) => {
    const { userId, teamId } = owner
    const key = JSON.stringify([userId, teamId])

    if (active.has(userId) || leases.has(key)) return []
    const controller = new AbortController()

    leases.set(key, { userId, controller })
    try {
      return await runGardener({
        ...input,
        load: async () => {
          const state = await input.load()

          if (state.owner.userId !== userId || state.owner.teamId !== teamId)
            throw new Error('Fixture lease does not match the requested owner')

          return state
        },
        signal: controller.signal,
      })
    } finally {
      leases.delete(key)
    }
  }

  return { cycle, humanStarts }
}

if (import.meta.main) {
  const { snapshot, readPath } = fixture()
  const { cycle } = fixtureWorkers()

  console.log(JSON.stringify(await cycle(snapshot.owner, { load: async () => snapshot, readPath })))
}
