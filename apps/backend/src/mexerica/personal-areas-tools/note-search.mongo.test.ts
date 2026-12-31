import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { createPersonalNotesService, ownerKey } from '../personal-notes/store'

import { NOTES_RUN } from './run-notes'

import type { Services } from './run-shared'

const enabled = process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri
const owner = {
  server: 'https://synthetic.invalid',
  userId: crypto.randomUUID(),
  teamId: crypto.randomUUID(),
}
const another = { ...owner, userId: crypto.randomUUID() }
const collection = () => db().collection('mexerica_personal_notes_v1')
const notes = createPersonalNotesService('synthetic')
const find = (query?: string) =>
  NOTES_RUN.personal_notes_find(owner, { query }, { notes } as unknown as Services) as Promise<{
    notes: { id: string; preview?: string }[]
    more: boolean
  }>

describe.skipIf(!enabled)('private Notes search in a tool turn', () => {
  beforeAll(async () => {
    if (!/test/i.test(config.mongoDb)) throw new Error('Use a test database')
    await connectDb()
    const row = (title: string, body: string, at = 0) => ({
      _id: new ObjectId(),
      owner: ownerKey(owner),
      noteId: crypto.randomUUID(),
      title,
      body,
      rev: 1,
      category: '',
      createdAt: new Date(0),
      updatedAt: new Date(at),
    })

    await collection().insertMany([
      ...Array.from({ length: 53 }, (_, i) => row('Folha', 'Material privado', i)),
      row('Aurora Norte', `${'🟠'.repeat(1200)} O prazo é terça-feira.`, 100),
      row('Aurora Sul', 'Prazo diferente.', 101),
      row('Reunião', 'Projeto irmão.', 102),
      row('Acordo', 'Condição do Ipê em 1 mês.', 103),
      { ...row('Arquivada', 'Prazo Aurora Norte', 200), archived: true },
      { ...row('Indevida', 'Prazo Aurora Norte', 300), owner: ownerKey(another) },
    ])
  })

  afterAll(async () => {
    await collection().deleteMany({ owner: { $in: [ownerKey(owner), ownerKey(another)] } })
    await closeDb()
  })

  test('keeps the UI literal and includes only active owner matches in chat', async () => {
    const response = await find('Qual é o prazo da Aurora Norte?')

    expect(response.notes).toHaveLength(1)
    expect(response.notes[0]?.preview).toContain('terça-feira')
    expect(response.more).toBe(false)
    expect((await find('Qual o prazo do Ipe?')).notes[0]?.preview).toContain('1 mês')
    expect((await find('reuniao')).notes).toHaveLength(1)
    expect(await notes.search(owner, 'reuniao')).toEqual([])
    expect(await notes.search(owner, 'Arquivada')).toMatchObject([{ archived: true }])
    expect(await notes.search(owner, 'Folha')).toHaveLength(50)
  })

  test('counts the extra result, without exposing bodies in a list', async () => {
    const found = await find('Folha')

    expect(found.notes).toHaveLength(5)
    expect(found.more).toBe(true)
    const recent = await find()

    expect(recent.notes).toHaveLength(5)
    expect(recent.more).toBe(true)
    expect(JSON.stringify(recent)).not.toMatch(
      /Indevida|Arquivada|Material privado|preview|terça-feira/u,
    )
  })
})
