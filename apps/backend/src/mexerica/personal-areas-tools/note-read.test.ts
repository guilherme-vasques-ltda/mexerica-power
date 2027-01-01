import { expect, test } from 'bun:test'

import { gone } from '../personal-notes/model'

import { personalAreasToolModule } from '.'
import { NOTES_RUN } from './run-notes'

import type { Services } from './run-shared'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const owner = { userId: 'owner', teamId: 'team', server: 'server' }
const id = '6f1c1f52-2f4e-4d5a-9a43-0b0f6a1f9c11'
const row = {
  id,
  rev: 1,
  title: 'Marca: Aurora',
  body: 'Voz: direta.',
  category: '',
  color: '' as const,
  pinned: false,
  archived: false,
  createdAt: '2026-12-30',
  updatedAt: '2026-12-30',
}
const read = (note: Partial<typeof row> = {}) =>
  NOTES_RUN.personal_notes_find(owner, { id }, {
    notes: { read: () => Promise.resolve({ ...row, ...note }) },
  } as unknown as Services)

test('an id returns the whole note, far past the search excerpt', async () => {
  const body = `${'a'.repeat(19_000)} fim`

  expect(await read({ body, category: 'Redes' })).toEqual({
    note: expect.any(String),
    notes: [{ id, title: row.title, category: 'Redes', body, updatedAt: row.updatedAt }],
    more: false,
  })
})

test('a note over the limit is cut between characters and says so', async () => {
  const result = (await read({ body: `a${'🟠'.repeat(20_000)}` })) as {
    notes: { body: string; clipped?: boolean }[]
  }
  const [note] = result.notes

  expect(note?.clipped).toBe(true)
  expect(note?.body.isWellFormed()).toBe(true)
  expect(Array.from(note?.body ?? '')).toHaveLength(20_000)
})

test('a secret anywhere in the note withholds it, even past the cut', async () => {
  for (const change of [
    { title: 'senha: ficticia' },
    { category: 'senha: ficticia' },
    { body: `${'a'.repeat(25_000)}\nsenha: ficticia` },
  ]) {
    const result = await read(change)

    expect(result).toMatchObject({ notes: [], incomplete: true })
    expect(JSON.stringify(result)).not.toContain('ficticia')
  }
})

test('an archived note answers like one that does not exist', async () => {
  const missing = await NOTES_RUN.personal_notes_find(owner, { id }, {
    notes: { read: async () => gone() },
  } as unknown as Services).catch((error: Error) => error.message)

  expect(await read({ archived: true }).catch((error: Error) => error.message)).toBe(missing)
})

test('id together with query is refused before anything is read', async () => {
  const seen: unknown[] = []
  const ctx = { ...owner, sessionId: 'chat', turnKey: 'read' } as unknown as PreviewToolContext
  const module = await personalAreasToolModule(ctx, {
    turn: () => Promise.resolve(true),
    hidden: async () => [],
    area: () => true,
    run: {
      personal_notes_find: async (_, data) => {
        seen.push(data)

        return {}
      },
    },
  })
  const find = module.handlers(ctx).personal_notes_find!

  expect((await find({ id, query: 'Marca' })).isError).toBe(true)
  expect(seen).toEqual([])
  expect((await find({ id })).isError).toBeUndefined()
  expect(seen).toEqual([{ id }])
})
