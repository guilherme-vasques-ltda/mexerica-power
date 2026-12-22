import { expect, test } from 'bun:test'

import { fingerprint, pack, unpack } from '@/mexerica/memory-hybrid/cache'
import { semanticQuery } from '@/mexerica/memory-hybrid/rank'

import { runGardener } from './gardener'
import { fixture, fixtureWorkers } from './gardener-fixture'

import type { FixtureRow } from './gardener'

async function pairOf(left: string, right: string) {
  const { snapshot, readPath } = fixture()
  const [a, b] = snapshot.rows as [FixtureRow, FixtureRow]
  const vector = unpack(fingerprint(a.text), a.hybridVector)!

  snapshot.rows = [a, b]
  a.text = left
  b.text = right
  for (const row of snapshot.rows) row.hybridVector = pack(fingerprint(row.text), vector)

  return runGardener({
    load: async () => snapshot,
    readPath,
    signal: new AbortController().signal,
  })
}

test('pre-groups only the strongest non-exact pair and verifies the removed path, without writing', async () => {
  const { snapshot, readPath } = fixture()
  const before = structuredClone(snapshot)

  const proposals = await runGardener({
    load: async () => snapshot,
    readPath,
    signal: new AbortController().signal,
  })

  expect(proposals).toEqual([
    { kind: 'similar', ids: ['a', 'b'] },
    { kind: 'missing-file', id: 'f', before: '1'.repeat(40), after: '2'.repeat(40) },
  ])
  expect(snapshot).toEqual(before)
})

test('identical vectors do not pair sentences where only one negates or restricts', async () => {
  const pair = [{ kind: 'similar', ids: ['a', 'b'] }]

  expect(await pairOf('Prefiro café', 'Eu prefiro café')).toEqual(pair)
  expect(await pairOf('Não use envio automático', 'Nao utilize envio automático')).toEqual(pair)
  expect(await pairOf('Use envio automático', 'Não use envio automático')).toEqual([])
  expect(await pairOf('Send reports by email', 'Don’t send reports by email')).toEqual([])
  expect(await pairOf('Envie o resumo', 'Envie o resumo, a menos que eu avise')).toEqual([])
})

// sameMeaning does not compare numbers: semanticQuery is the only guard for them.
test('texts with numbers never reach the comparison', async () => {
  for (const text of ['teto R$ 500', 'teto R$ 5000']) expect(semanticQuery(text)).toBe(false)
  expect(await pairOf('teto R$ 500', 'teto R$ 5000')).toEqual([])
  expect(await pairOf('teto de gastos', 'limite de gastos')).toHaveLength(1)
})

test('missing or changed proof is not evidence that the file was removed', async () => {
  const { snapshot, readPath } = fixture()

  for (const breakEvidence of [
    'before',
    'after',
    'repo',
    'commit',
    'ambiguous',
    'lineage',
  ] as const) {
    const result = await runGardener({
      load: async () => snapshot,
      signal: new AbortController().signal,
      readPath: async (ref, signal) => {
        const proof = await readPath(ref, signal)

        if (!proof) return
        if (breakEvidence === 'before' && ref.at !== 'head') return
        if (breakEvidence === 'after' && ref.at === 'head') return
        if (breakEvidence === 'repo') return { ...proof, repo: 'demo/other' }
        if (breakEvidence === 'commit') return { ...proof, commit: '3'.repeat(40) }
        if (breakEvidence === 'ambiguous') return { ...proof, state: 'unknown' }
        if (breakEvidence === 'lineage') return { ...proof, descendsFrom: undefined }

        return proof
      },
    })

    expect(result).toEqual([{ kind: 'similar', ids: ['a', 'b'] }])
  }
})

test('a path fact from an older version of a memory cannot trigger a new proposal', async () => {
  for (const change of ['text', 'revision', 'literal'] as const) {
    const { snapshot, readPath } = fixture()
    const row = snapshot.rows.find((r) => r.id === 'f')!

    if (change === 'text') row.text = 'O caminho foi substituído'
    if (change === 'revision') row.revision = 2
    if (change === 'literal') {
      const fact = snapshot.facts[0]!

      row.text = `Um arquivo próximo é ${fact.path}.example`
      fact.textHash = fingerprint(row.text)
    }
    const result = await runGardener({
      load: async () => snapshot,
      readPath,
      signal: new AbortController().signal,
    })

    expect(result).toEqual([{ kind: 'similar', ids: ['a', 'b'] }])
  }
})

test('does not ask the reader for unlinked, disabled, private or invalid path evidence', async () => {
  for (const denied of [
    'source',
    'shared',
    'visibility',
    'repository',
    'branch',
    'path',
  ] as const) {
    const { snapshot } = fixture()
    const task = snapshot.sources[2]!
    const fact = snapshot.facts[0]!
    const project = snapshot.projects[0]!

    if (denied === 'source') task.projectId = undefined
    if (denied === 'shared') task.privateTask = false
    if (denied === 'visibility') project.visibility = 'private'
    if (denied === 'repository') project.repos[0]!.useWithBots = false
    if (denied === 'branch') fact.branch = 'other'
    if (denied === 'path') fact.path = 'src/../hidden.txt'
    const result = await runGardener({
      load: async () => snapshot,
      signal: new AbortController().signal,
      readPath: async () => {
        throw new Error('A denied reference must not reach the reader')
      },
    })

    expect(result).toEqual([{ kind: 'similar', ids: ['a', 'b'] }])
  }
})

test('off, paused or no team membership skips selection and evidence', async () => {
  for (const setting of ['enabled', 'paused', 'teamMember'] as const) {
    const { snapshot } = fixture()

    if (setting === 'enabled') delete snapshot.enabled
    if (setting === 'paused') snapshot.preferences.paused = true
    if (setting === 'teamMember') snapshot.teamMember = false
    expect(
      await runGardener({
        load: async () => snapshot,
        signal: new AbortController().signal,
        readPath: async () => {
          throw new Error('An ineligible owner must not reach the reader')
        },
      }),
    ).toEqual([])
  }
})

test('ignores excluded, temporary, foreign and owner-edited rows at selection', async () => {
  const { snapshot, readPath } = fixture()

  snapshot.preferences.ignoredSources.push('task-b')
  snapshot.preferences.temporaryTasks.push('task-f')
  expect(
    await runGardener({
      load: async () => snapshot,
      readPath,
      signal: new AbortController().signal,
    }),
  ).toEqual([])
})

test('discards the whole result if either fence changes while looking up evidence', async () => {
  for (const fence of ['revision', 'reviewSeq'] as const) {
    const { snapshot, readPath } = fixture()
    const result = await runGardener({
      load: async () => snapshot,
      signal: new AbortController().signal,
      readPath: async (ref, signal) => {
        if (fence === 'revision') snapshot.preferences.revision++
        else snapshot.reviewSeq++

        return readPath(ref, signal)
      },
    })

    expect(result).toEqual([])
  }
})

test('a fence change during the second evidence read also invalidates the result', async () => {
  const { snapshot, readPath } = fixture()
  let heads = 0
  const result = await runGardener({
    load: async () => snapshot,
    signal: new AbortController().signal,
    readPath: async (ref, signal) => {
      if (ref.at === 'head' && ++heads === 2) snapshot.reviewSeq++

      return readPath(ref, signal)
    },
  })

  expect(heads).toBe(2)
  expect(result).toEqual([])
})

test('does not encode or rank a memory whose cached vector belongs to previous text', async () => {
  const { snapshot, readPath } = fixture()

  snapshot.rows[1]!.text = 'Outro texto com um vetor antigo'
  expect(
    await runGardener({
      load: async () => snapshot,
      readPath,
      signal: new AbortController().signal,
    }),
  ).toEqual([{ kind: 'missing-file', id: 'f', before: '1'.repeat(40), after: '2'.repeat(40) }])
})

test('drops obsolete drafts after either row is edited or the authorized head moves', async () => {
  for (const change of ['left', 'right', 'approved', 'head', 'fact', 'project'] as const) {
    const { snapshot, readPath } = fixture()
    let reads = 0
    const result = await runGardener({
      load: async () => {
        if (++reads === 2) {
          if (change === 'left') snapshot.rows[0]!.origin = 'human'
          if (change === 'right') snapshot.rows[1]!.revision = 2
          if (change === 'approved') snapshot.rows[1]!.origin = 'review'
          if (change === 'fact') snapshot.facts[0]!.path = 'src/other.ts'
          if (change === 'project') snapshot.projects[0]!.revision++
        }

        return snapshot
      },
      readPath: async (ref, signal) => {
        const proof = await readPath(ref, signal)

        if (change === 'head' && reads > 1 && ref.at === 'head' && proof)
          return { ...proof, commit: '3'.repeat(40) }

        return proof
      },
      signal: new AbortController().signal,
    })

    if (change === 'head' || change === 'fact' || change === 'project') {
      expect(result).toEqual([{ kind: 'similar', ids: ['a', 'b'] }])
    } else {
      expect(result).toEqual([
        { kind: 'missing-file', id: 'f', before: '1'.repeat(40), after: '2'.repeat(40) },
      ])
    }
  }
})

test('human, pinned, preference and rule memories are never eligible', async () => {
  const protections: Partial<FixtureRow>[] = [
    { origin: 'human' },
    { profileSlot: 0 },
    { categories: ['regra'] },
    { categories: ['Preferências'] },
  ]

  for (const id of ['a', 'f']) {
    for (const protection of protections) {
      const { snapshot, readPath } = fixture()

      Object.assign(
        snapshot.rows.find((row) => row.id === id)!,
        protection,
      )
      // 'e' repeats 'a' word for word and would take its place in the pair.
      snapshot.rows = snapshot.rows.filter((row) => row.id !== 'e')
      const result = await runGardener({
        load: async () => snapshot,
        readPath,
        signal: new AbortController().signal,
      })

      expect(result.map(({ kind }) => kind)).toEqual([id === 'a' ? 'missing-file' : 'similar'])
    }
  }
})

test('an edit, a new review pass or a human turn at any later load leaves no pair', async () => {
  for (const change of ['none', 'text', 'revision', 'human', 'reviewSeq', 'abort'] as const) {
    for (const at of [2, 3]) {
      const { snapshot, readPath } = fixture()
      const controller = new AbortController()
      let loads = 0

      snapshot.rows = snapshot.rows.filter(({ id }) => id === 'a' || id === 'b')
      const result = await runGardener({
        load: async () => {
          if (++loads === at) {
            const row = snapshot.rows[0]!

            if (change === 'text') row.text = 'Prefiro organizar as tarefas por data'
            if (change === 'revision') row.revision = 2
            if (change === 'human') row.origin = 'human'
            if (change === 'reviewSeq') snapshot.reviewSeq++
            if (change === 'abort') controller.abort()
          }

          return snapshot
        },
        readPath,
        signal: controller.signal,
      })

      expect(loads).toBeGreaterThanOrEqual(at)
      expect({ change, at, pairs: result.length }).toEqual({
        change,
        at,
        pairs: change === 'none' ? 1 : 0,
      })
    }
  }
})

test('two fixture workers share a single lease; a human turn in another session aborts the read', async () => {
  const { snapshot, readPath } = fixture()
  const { cycle, humanStarts } = fixtureWorkers()
  const entered = Promise.withResolvers<undefined>()
  const interrupted = Promise.withResolvers<undefined>()
  const first = cycle(snapshot.owner, {
    load: async () => snapshot,
    readPath: (_ref, signal) => {
      entered.resolve(undefined)

      return new Promise((_, reject) =>
        signal.addEventListener(
          'abort',
          () => {
            interrupted.resolve(undefined)
            reject(signal.reason)
          },
          { once: true },
        ),
      )
    },
  })

  await entered.promise
  const otherWorker = () => cycle(snapshot.owner, { load: async () => snapshot, readPath })

  expect(await otherWorker()).toEqual([])
  const finishHuman = humanStarts(snapshot.owner.userId)
  const finishSecond = humanStarts(snapshot.owner.userId)

  await interrupted.promise
  expect(await first).toEqual([])
  expect(await otherWorker()).toEqual([])
  finishHuman()
  expect(await otherWorker()).toEqual([])
  finishSecond()
  expect(await otherWorker()).toHaveLength(2)
})
