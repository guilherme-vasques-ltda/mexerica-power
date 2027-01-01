import { expect, test } from 'bun:test'

import { readPersonalCapy } from './personal-capy'

const revision = 'a'.repeat(64)
const key = 'fictitious-key-not-for-authentication'
const captain = {
  id: 'jam_captain',
  name: 'Caju',
  projectId: 'project_fiction',
  status: 'waiting',
  archived: false,
}
const front = {
  id: 'jam_front',
  title: 'Estoque',
  projectId: captain.projectId,
  status: 'waiting',
  archived: false,
}
const target = { revision, captain: captain.id, projectId: captain.projectId }
const secretLike = `capy_${'x'.repeat(43)}`

function reading(extra: object) {
  const paths: string[] = []
  const objects: Record<string, unknown> = {
    '/captains?limit=100': { items: [{ ...captain, ...extra }], cursor: null },
    '/captains/jam_captain': { ...captain, ...extra },
    '/threads/jam_captain': captain,
    '/captains/jam_captain/crew': { items: [{ ...front, ...extra }] },
    '/threads/jam_captain/messages?limit=40&before=7ZZZZZZZZZZZZZZZZZZZZZZZZZ': {
      items: [],
      cursor: null,
      beforeCursor: null,
    },
  }
  const run = async (op: Parameters<typeof readPersonalCapy>[0]) => {
    paths.length = 0

    return readPersonalCapy(
      op,
      async () => ({ open: () => key, revision }),
      async (path: string) => objects[path],
    ) as Promise<any>
  }
  const all = async () => ({
    catalog: (await run({ kind: 'capy-captains', revision })).items[0],
    history: (await run({ kind: 'capy-history', ...target })).captain,
    crew: (await run({ kind: 'capy-crew', ...target })).items[0],
  })

  return { run, all, paths }
}

test('who has to act reaches the app, without the provider keys and with the reason filtered', async () => {
  const rows = await reading({
    needsYou: true,
    crewNeedsYou: 2,
    ask: {
      key: 'ask_private',
      causeKey: 'cause_private',
      requestKind: 'access',
      kind: 'credits',
      text: `Aprovar  ${key} e ${secretLike}\n${'y'.repeat(300)}`,
    },
  }).all()

  for (const row of Object.values(rows)) {
    expect(row).toMatchObject({ needsYou: true, crewNeedsYou: 2, ask: { kind: 'credits' } })
    expect(Object.keys(row.ask)).toEqual(['kind', 'text'])
    expect(row.ask.text).toHaveLength(200)
    expect(JSON.stringify(row)).not.toContain('private')
    expect(JSON.stringify(row)).not.toContain(key)
    expect(JSON.stringify(row)).not.toContain(secretLike)
  }
})

test('a missing reason keeps only the kind', async () => {
  const { catalog } = await reading({
    needsYou: true,
    ask: { key: 'ask_private', kind: 'conversation', text: null, causeKey: null },
  }).all()

  expect(catalog.ask).toEqual({ kind: 'conversation' })
})

test('a provider without the fields, or with another shape, changes nothing and never fails', async () => {
  for (const extra of [
    {},
    { needsYou: 'yes', crewNeedsYou: -1, ask: { kind: 'unheard_of' } },
    { needsYou: null, crewNeedsYou: null, ask: null },
  ]) {
    for (const row of Object.values(await reading(extra).all())) {
      expect(row).not.toHaveProperty('needsYou')
      expect(row).not.toHaveProperty('crewNeedsYou')
      expect(row).not.toHaveProperty('ask')
    }
  }
})

test('the new fields cost no extra provider call', async () => {
  const bare = reading({})
  const full = reading({ needsYou: true, crewNeedsYou: 1 })

  for (const op of [
    { kind: 'capy-captains', revision },
    { kind: 'capy-history', ...target },
  ] as const) {
    await bare.run(op)
    await full.run(op)
    expect(full.paths).toEqual(bare.paths)
  }
})

test('an unknown kind of request drops only the kind', async () => {
  const { catalog } = await reading({ ask: { kind: 'unheard_of', text: 'Pick one' } }).all()

  expect(catalog.ask).toEqual({ text: 'Pick one' })
})

test('a long reason is cut between characters, never inside an emoji', async () => {
  const { catalog } = await reading({
    ask: { kind: 'conversation', text: `${'y'.repeat(199)}🍊🍊` },
  }).all()

  expect(catalog.ask.text).toBe(`${'y'.repeat(199)}🍊`)
})
