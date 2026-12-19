import { expect, test } from 'bun:test'

import { createPersonalPeopleService } from '../personal-people/store'

import { personalAreasToolModule, RUN } from '.'
import { secretIn } from './secrets'

import type { Services } from '.'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const owner = { server: 'synthetic-server', teamId: 'team', userId: 'owner' }
const ctx = {
  userId: 'owner',
  teamId: 'team',
  sessionId: 'chat-1',
  turnKey: 'save-turn',
  turnOrigin: 'user',
  locale: 'pt-BR',
} as PreviewToolContext

function memoryPeople() {
  let state: unknown = null

  return createPersonalPeopleService(
    {
      read: () => Promise.resolve(state as never),
      commit: (_o, _k, _r, next) => {
        state = next

        return Promise.resolve(true)
      },
    },
    'synthetic-key',
  )
}

function memoryNotes() {
  const rows = new Map<string, { id: string; rev: number; [k: string]: unknown }>()

  return {
    list: () => Promise.resolve([]),
    search: () => Promise.resolve([]),
    read: (_: unknown, id: string) => {
      const row = rows.get(id)

      if (!row) throw new Error('gone')

      return Promise.resolve({ createdAt: '', updatedAt: '', ...row } as never)
    },
    apply: (_: unknown, command: { kind: string; id: string; fields?: object }) => {
      const rev = (rows.get(command.id)?.rev ?? 0) + 1

      rows.set(command.id, {
        color: '',
        pinned: false,
        archived: false,
        ...command.fields,
        id: command.id,
        rev,
      })

      return Promise.resolve({ id: command.id, rev })
    },
  }
}

const store = (): Services => ({
  tasks: {} as never,
  people: memoryPeople(),
  notes: memoryNotes() as never,
})

type Created = { created: { id: string; undo: { id: string; rev: number } } }
type Updated = {
  updated: { id: string; title: string; undo: { rev: number; fields: Record<string, unknown> } }
}

test('the same person is found by phone or e-mail however typed, and never added twice', async () => {
  const s = store()
  const ana = (await RUN.personal_person_create(
    owner,
    {
      name: 'Ana Souza',
      relation: 'cliente',
      contact: 'ana.souza@exemplo.com.br · +55 (11) 91234-5678',
      addNote: 'Conheci na feira de março',
    },
    s,
    { sessionId: 'chat-1' },
  )) as Created

  expect(ana.created.undo).toEqual({ id: ana.created.id, rev: 1 })
  expect(await RUN.personal_people_find(owner, { query: '11 91234 5678' }, s)).toMatchObject({
    people: [{ id: ana.created.id, name: 'Ana Souza', relation: 'cliente' }],
  })
  expect(await RUN.personal_people_find(owner, { query: 'feira' }, s)).toMatchObject({
    people: [{ history: [{ text: 'Conheci na feira de março' }] }],
  })

  for (const twin of [
    { name: 'A. Souza', contact: '912345678' },
    { name: 'Outra', contact: 'ANA.SOUZA@exemplo.com.br' },
    { name: 'ana' },
    { name: 'Ana Souza' },
  ])
    expect(await RUN.personal_person_create(owner, twin, s)).toMatchObject({
      refused: expect.stringContaining('personal_person_update'),
      existing: [{ id: ana.created.id }],
    })
  expect(
    await RUN.personal_person_create(
      owner,
      { name: 'Ana', contact: '912345678', distinct: true },
      s,
    ),
  ).toMatchObject({ existing: [{ id: ana.created.id }] })
  expect(
    await RUN.personal_person_create(owner, { name: 'Ana Lima', distinct: true }, s),
  ).toMatchObject({ created: { title: 'Ana Lima' } })
  expect((await s.people.snapshot(owner)).people).toHaveLength(2)
})

test('an update keeps what was there, adds a dated line from this chat and can be undone', async () => {
  const s = store()
  const { created } = (await RUN.personal_person_create(
    owner,
    { name: 'Bruno Lima', relation: 'fornecedor', notes: 'Prefere WhatsApp' },
    s,
  )) as Created
  const result = (await RUN.personal_person_update(
    owner,
    { id: created.id, contact: 'bruno@exemplo.com', addNote: 'Fechou desconto de 10% até março' },
    s,
    { sessionId: 'chat-1' },
  )) as Updated
  const [bruno] = (await s.people.snapshot(owner)).people

  expect(bruno).toMatchObject({
    name: 'Bruno Lima',
    relation: 'fornecedor',
    notes: 'Prefere WhatsApp',
    contact: 'bruno@exemplo.com',
    log: [{ text: 'Fechou desconto de 10% até março', sessionId: 'chat-1' }],
  })
  expect(result.updated.title).toBe('Bruno Lima')
  expect(result.updated.undo.rev).toBe(bruno!.rev)
  expect(result.updated.undo.fields).toMatchObject({ notes: 'Prefere WhatsApp' })
  expect(result.updated.undo.fields).not.toHaveProperty('contact')
  expect(result.updated.undo.fields).not.toHaveProperty('log')
  await expect(
    RUN.personal_person_update(owner, { id: crypto.randomUUID(), addNote: 'x' }, s),
  ).rejects.toThrow('No contact')
})

test('the history keeps the latest lines only', async () => {
  const s = store()
  const { created } = (await RUN.personal_person_create(owner, { name: 'Carla' }, s)) as Created

  for (let i = 0; i < 32; i += 1)
    await RUN.personal_person_update(owner, { id: created.id, addNote: `fato ${i}` }, s)
  const log = (await s.people.snapshot(owner)).people[0]!.log!

  expect(log).toHaveLength(30)
  expect(log[0]!.text).toBe('fato 2')
  expect(log.at(-1)!.text).toBe('fato 31')
})

test('a note gets text appended and returns what undo needs', async () => {
  const s = store()
  const { created } = (await RUN.personal_note_create(
    owner,
    { title: 'Reunião com fornecedores', body: 'Decidimos pelo fornecedor B.' },
    s,
  )) as Created
  const result = (await RUN.personal_note_update(
    owner,
    { id: created.id, append: 'Entrega a partir de 10/01.' },
    s,
  )) as Updated
  const note = await s.notes.read(owner, created.id)

  expect(note.body).toBe('Decidimos pelo fornecedor B.\n\nEntrega a partir de 10/01.')
  expect(result.updated.undo).toMatchObject({
    rev: 2,
    fields: { title: 'Reunião com fornecedores', body: 'Decidimos pelo fornecedor B.' },
  })
})

test('passwords, codes and keys are refused; e-mails and phones are not', async () => {
  for (const text of [
    'senha do wifi: Laranja2024',
    'a senha é Laranja2024',
    'Password: hunter2xx',
    'código de verificação: 482913',
    'PIN = 4421',
    'chave sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD',
    'token ghp_abcdefghijklmnopqrstuvwxyz0123456789',
  ])
    expect(await secretIn([text])).toContain('Vault')
  for (const text of [
    'Ana Souza, ana.souza@exemplo.com.br, +55 11 91234-5678',
    'Decidimos usar o fornecedor B a partir de março',
    'Trocar a senha do banco amanhã',
    'Pedido 2024-118 entregue',
  ])
    expect(await secretIn([text])).toBeNull()
})

async function module(autosave: boolean, turnKey: string, run = {}) {
  const turn = { ...ctx, turnKey }

  return {
    turn,
    handlers: (
      await personalAreasToolModule(turn, {
        turn: () => Promise.resolve(true),
        area: () => true,
        autosave: () => Promise.resolve(autosave),
        run,
      })
    ).handlers(turn),
  }
}

test('with automatic saving off, only saves the person asked for go through', async () => {
  const seen: unknown[] = []
  const run = {
    personal_note_create: (_o: unknown, data: unknown, _s: unknown, from: unknown) => {
      seen.push([data, from])

      return Promise.resolve({ created: {} })
    },
  }
  const off = await module(false, 'off-turn', run)

  expect(
    (await off.handlers.personal_note_create?.({ body: 'Decisão', auto: true }))?.isError,
  ).toBe(true)
  expect((await off.handlers.personal_note_create?.({ body: 'Decisão' }))?.isError).toBeUndefined()
  const on = await module(true, 'on-turn', run)

  expect(
    (await on.handlers.personal_note_create?.({ body: 'Resumo', auto: true }))?.isError,
  ).toBeUndefined()
  expect(seen).toEqual([
    [{ body: 'Decisão' }, { sessionId: 'chat-1' }],
    [{ body: 'Resumo', auto: true }, { sessionId: 'chat-1' }],
  ])
})

test('a secret never reaches the area, and updates count toward the per-message limit', async () => {
  let writes = 0
  const run = {
    personal_person_update: () => {
      writes += 1

      return Promise.resolve({ updated: {} })
    },
  }
  const { handlers } = await module(true, 'secret-turn', run)
  const id = crypto.randomUUID()
  const refused = await handlers.personal_person_update?.({ id, addNote: 'senha: Laranja2024' })

  expect(refused?.isError).toBe(true)
  expect(writes).toBe(0)
  for (let i = 0; i < 5; i += 1)
    expect(
      (await handlers.personal_person_update?.({ id, addNote: `fato ${i}` }))?.isError,
    ).toBeUndefined()
  expect((await handlers.personal_person_update?.({ id, addNote: 'mais um' }))?.isError).toBe(true)
  expect(writes).toBe(5)
  expect((await handlers.personal_person_update?.({ id }))?.isError).toBe(true)
})
