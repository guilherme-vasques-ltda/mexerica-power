import { expect, mock, test } from 'bun:test'

import { personalAreasToolModule } from '.'

import type { Services } from '.'
import type { Owner } from './gate'
import type { Person } from '../personal-people/model'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const owner = { teamId: 'example-team', userId: 'example-user' }
const ctx = {
  ...owner,
  sessionId: 'private-chat',
  turnKey: 'active-turn',
  turnOrigin: 'user',
  turnHuman: true,
  locale: 'pt-BR',
} as PreviewToolContext

const id = '0872b468-8771-4ef1-a435-e0f568a2f692'
const anotherId = '43b31a20-f444-4a33-9ec9-7962bed822f8'
const notes = `${'Outra pauta. '.repeat(85)} A exceção vale só para o pedido 104.`
const entries: NonNullable<Person['log']> = [
  { id: 'old', at: '2026-12-17T15:00:00Z', text: 'Prazo do pedido 104 combinado para janeiro.' },
  { id: 'new', at: '2026-12-21T17:00:00Z', text: 'Prazo do pedido 104 mudou para fevereiro.' },
  ...['Cobrou a nota', 'Pediu referência', 'Confirmou a cor'].map((text, i) => ({
    id: String(i),
    at: `2026-12-2${String(i + 2)}T17:00:00Z`,
    text,
  })),
]
const person: Person = {
  id,
  name: 'Ana Souza',
  contact: 'ana@example.test',
  rev: 2,
  relation: 'cliente',
  notes,
  dates: [],
  routines: [],
  log: entries,
}

async function world(people = [person]) {
  let allowed = true
  let inPrivateChat = true
  let recallEnabled = true
  const snapshot = mock(({ userId, teamId }: Owner) =>
    Promise.resolve({
      revision: 2,
      people: userId === owner.userId && teamId === owner.teamId ? people : [],
    }),
  )
  const apply = mock(() => Promise.reject(new Error('Reading must never write')))
  const services = {
    tasks: {} as Services['tasks'],
    people: { snapshot, apply },
    notes: {} as Services['notes'],
  }
  const module = await personalAreasToolModule(ctx, {
    turn: () => Promise.resolve(inPrivateChat),
    area: (_owner, area) => area === 'people' && allowed,
    hidden: async () => (recallEnabled ? [] : ['people']),
    services: () => services,
  })

  return {
    find: module.handlers(ctx).personal_people_find!,
    module,
    snapshot,
    apply,
    close: () => {
      inPrivateChat = false
    },
    turnOff: () => {
      allowed = false
    },
    revoke: () => {
      recallEnabled = false
    },
  }
}

test('after identifying a contact, recover an older agreement with the latest revision first', async () => {
  const { find, apply } = await world()
  // A tool used in the task revealed this address. The initial lookup reveals no history.
  const initial = await find({ query: 'ana@example.test' })

  expect(initial.structuredContent).toMatchObject({ people: [{ id }] })
  expect(JSON.stringify(initial)).not.toContain('Prazo do pedido')
  const recalled = await find({ id, topic: 'Prazo do pedido' })

  expect(recalled.structuredContent).toMatchObject({
    person: { id, name: 'Ana Souza' },
    source: { area: 'people', open: '/teams/example-team/people' },
    history: [
      { text: 'Prazo do pedido 104 mudou para fevereiro.', at: '2026-12-21T17:00:00Z' },
      { text: 'Prazo do pedido 104 combinado para janeiro.', at: '2026-12-17T15:00:00Z' },
    ],
    incomplete: false,
  })
  expect(recalled.structuredContent).not.toHaveProperty('hint')
  expect(JSON.stringify(recalled)).not.toContain('Pediu referência')
  expect(JSON.stringify(recalled)).not.toContain('ana@example.test')
  expect(apply).not.toHaveBeenCalled()
})

test('returns the relevant part of a long undated note and says it is clipped', async () => {
  const { find } = await world()
  const recalled = await find({ id, topic: 'EXCEÇÃO'.normalize('NFD') })

  expect(recalled.structuredContent).toMatchObject({
    notes: { text: expect.stringContaining('A exceção vale só para o pedido 104.'), clipped: true },
    history: [],
    hint: expect.stringContaining('distinct project code'),
    incomplete: true,
  })
  expect(JSON.stringify(recalled)).not.toContain('Outra pauta. '.repeat(60))
})

test('homonyms show only the details needed to distinguish them and use only the confirmed id', async () => {
  const { find } = await world([
    person,
    {
      ...person,
      id: anotherId,
      contact: 'other@example.test',
      notes: 'Prazo distinto.',
      log: [],
    },
  ])
  const matches = await find({ query: 'Ana Souza' })

  expect(matches.structuredContent).toMatchObject({
    ambiguous: expect.stringContaining('Do not reveal addresses or phone numbers'),
    people: [
      { id, name: 'Ana Souza' },
      { id: anotherId, name: 'Ana Souza' },
    ],
  })
  expect(JSON.stringify(matches)).not.toContain('@example.test')
  expect(JSON.stringify(matches)).not.toContain('Outra pauta')
  const identified = await find({ query: 'other@example.test' })

  expect(identified.structuredContent).toMatchObject({
    people: [{ id: anotherId, contact: 'other@example.test' }],
  })
  const chosen = await find({ id: anotherId, topic: 'Prazo' })

  expect(chosen.structuredContent).toMatchObject({
    person: { id: anotherId },
    notes: { text: 'Prazo distinto.' },
    history: [],
  })
  expect((await find({ topic: 'Prazo' })).isError).toBe(true)
  expect((await find({ query: 'Ana', id, topic: 'Prazo' })).isError).toBe(true)
  expect((await find({ id: '35f382bf-74ce-42ff-9596-a9a4e00ba428', topic: 'Prazo' })).isError).toBe(
    true,
  )
})

test('checks access again before reading even if the tool was already listed', async () => {
  const privateWorld = await world()

  expect(privateWorld.module.handlers({ ...ctx, teamId: 'other' })).toEqual({})
  expect(privateWorld.module.handlers({ ...ctx, userId: 'other' })).toEqual({})
  expect(privateWorld.module.handlers({ ...ctx, turnKey: 'next' })).toEqual({})
  privateWorld.close()
  expect((await privateWorld.find({ id, topic: 'Prazo' })).isError).toBe(true)
  expect(privateWorld.snapshot).not.toHaveBeenCalled()
  const hiddenWorld = await world()

  hiddenWorld.revoke()
  expect((await hiddenWorld.find({ id, topic: 'Prazo' })).isError).toBe(true)
  expect(hiddenWorld.snapshot).not.toHaveBeenCalled()
  const disabledWorld = await world()

  disabledWorld.turnOff()
  expect((await disabledWorld.find({ id, topic: 'Prazo' })).isError).toBe(true)
  expect(disabledWorld.snapshot).not.toHaveBeenCalled()
})

test('omits a sensitive entry and marks the result as incomplete', async () => {
  const { find } = await world([
    {
      ...person,
      log: [
        ...entries,
        { id: 'special', at: '2026-12-26T10:00:00Z', text: 'Prazo anotado. Senha: xYZ1-example.' },
      ],
    },
  ])
  const recalled = await find({ id, topic: 'Prazo' })

  expect(recalled.structuredContent).toMatchObject({ incomplete: true })
  expect(JSON.stringify(recalled)).not.toContain('xYZ1-example')
})

test('a list, a single name, an exact contact and a match in history never return private notes or history', async () => {
  const { find } = await world([{ ...person, name: 'José Luís', relation: 'irmã' }])
  const list = await find({})

  expect(list.structuredContent).toMatchObject({
    people: [{ name: 'José Luís', relation: 'irmã' }],
  })
  expect(JSON.stringify(list)).not.toContain('ana@example.test')
  for (const query of ['jose luis', 'irma', 'ANA@example.test', 'referencia']) {
    const result = await find({ query })

    expect(result.structuredContent).toMatchObject({ people: [{ id }] })
    expect(JSON.stringify(result)).not.toContain('Outra pauta')
    expect(JSON.stringify(result)).not.toContain('Pediu referência')
    expect(JSON.stringify(result)).not.toContain('Confirmou a cor')
  }
})

test('topic words share a passage, fold accents, and keep the exact number', async () => {
  const { find } = await world()

  expect((await find({ id, topic: 'prazo 104' })).structuredContent).toMatchObject({
    history: [{ text: entries[1]!.text }, { text: entries[0]!.text }],
  })
  expect((await find({ id, topic: 'excecao 104' })).structuredContent).toMatchObject({
    notes: { text: expect.stringContaining('A exceção vale só para o pedido 104.') },
    history: [],
  })
  for (const topic of ['prazo 10', 'prazo 105', 'pauta 104', 'nota cor', 'prazo .*', '...']) {
    const result = (await find({ id, topic })).structuredContent

    expect(result).toMatchObject({ history: [] })
    expect(result).not.toHaveProperty('notes')
  }
})

test('a literal topic in a language without spaces keeps matching', async () => {
  const { find } = await world([{ ...person, notes: '明天开会讨论合同。' }])

  expect((await find({ id, topic: '合同' })).structuredContent).toMatchObject({
    notes: { text: '明天开会讨论合同。' },
  })
})

test('a mention in unrelated notes cannot manufacture a namesake', async () => {
  const mentioned = { ...person, id: anotherId, name: 'Cristina Melo', notes: 'Sócia de Ana Souza' }
  const { find } = await world([person, mentioned])

  expect((await find({ query: 'Ana Souza' })).structuredContent).toMatchObject({ people: [{ id }] })
  const similar = await world([person, { ...mentioned, name: 'Ana Souza Lima' }])
  const match = await similar.find({ query: 'Ana Souza' })

  expect(match.structuredContent).toMatchObject({ people: [{ id }, { id: anotherId }] })
  expect(JSON.stringify(match)).not.toContain('ana@example.test')
})

test('full words of a longer name outrank an incidental note without exposing contact', async () => {
  const { find } = await world([
    { ...person, name: 'Ana Souza Silva' },
    { ...person, id: anotherId, name: 'Cristina Melo', notes: 'Sócia de Ana Souza' },
  ])
  const r = await find({ query: 'Ana Souza' })

  expect(r.structuredContent).toMatchObject({ people: [{ id }] })
  expect(JSON.stringify(r)).not.toContain('ana@example.test')
})

test('listing without a query exposes neither contact nor history', async () => {
  const { find } = await world()
  const r = await find({})

  expect(JSON.stringify(r)).not.toContain('ana@example.test')
  expect(JSON.stringify(r)).not.toContain('janeiro')
})
