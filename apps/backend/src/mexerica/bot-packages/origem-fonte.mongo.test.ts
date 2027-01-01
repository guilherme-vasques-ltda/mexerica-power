import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { contarComOrigem, originDeps, originOf, OWN_MESSAGES } from './origem-fonte'

import type { OriginDeps } from './origem-fonte'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const sessionId = `bot-${new ObjectId().toHexString()}`
const ctx = { teamId, userId, sessionId, turnOrigin: 'user' } as PreviewToolContext
const SEWING = 'A costura nova abre do lado.'
const SISTER = 'Quem estranhou foi minha irmã.'

type Note = { id: string; title: string; body: string; archived?: boolean; owner?: string }

/** Notes that answer only their owner, as the real service does. */
function notesOf(notes: Note[]): OriginDeps['notes'] {
  const mine = (user: string) => notes.filter(({ owner = userId }) => owner === user)

  return () =>
    ({
      list: ({ userId: user }: { userId: string }) => Promise.resolve(mine(user)),
      read: ({ userId: user }: { userId: string }, id: string) =>
        Promise.resolve({ category: '', ...mine(user).find((note) => note.id === id)! }),
    }) as unknown as ReturnType<OriginDeps['notes']>
}

const deps = (notes: Note[] = [], changes: Partial<OriginDeps> = {}): OriginDeps => ({
  ...originDeps,
  turn: () => Promise.resolve(true),
  notesOn: () => Promise.resolve(true),
  notes: notesOf(notes),
  ...changes,
})

let index = 0

function message(text: string, sender: { type: string; id: string }, session = sessionId) {
  return agentMessages().insertOne({
    sessionId: session,
    userId,
    index: index++,
    messageId: new ObjectId().toHexString(),
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1,
      sender: { ...sender, displayName: 'P' },
      source: 'nuphos',
      sentAt: new Date().toISOString(),
    },
  } as never)
}

const me = { type: 'user', id: userId }

beforeAll(async () => {
  await connectDb()
  await agentConversations().insertOne({
    sessionId,
    teamId,
    userId,
    title: 'bot',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
  } as never)
  await message('A alça soltou faz tempo.', me)
  for (let n = 0; n < OWN_MESSAGES - 1; n++) await message(`recado ${String(n)}`, me)
  await message(SISTER, me)
  await message(SEWING, { type: 'user', id: new ObjectId().toHexString() })
  await message(SEWING, { type: 'agent', id: sessionId })
  await message(SEWING, me, 'another-conversation')
})

afterAll(async () => {
  await closeDb()
})

describe('where a post’s sentences came from', () => {
  test('only the person’s own messages of this conversation count, the last ones', async () => {
    expect(await originOf(ctx, [SISTER, SEWING, 'A alça soltou faz tempo.'], deps())).toEqual({
      confirmar: [SEWING, 'A alça soltou faz tempo.'],
    })
  })

  test('their brand and idea notes count; other notes, archived and secret ones do not', async () => {
    const source = async (note: Partial<Note>) =>
      originOf(ctx, [SEWING], deps([{ id: 'n', title: 'Marca: Ponto', body: SEWING, ...note }]))

    expect(await source({})).toEqual({ confirmar: [] })
    expect(await source({ title: 'Ideia: costura' })).toEqual({ confirmar: [] })
    for (const note of [
      { title: 'Lista de compras' },
      { archived: true },
      { body: `${SEWING}\nsenha: abc123xyz` },
      { owner: new ObjectId().toHexString() },
    ])
      expect(await source(note)).toEqual({ confirmar: [SEWING] })
    expect(
      await originOf(
        ctx,
        [SEWING],
        deps([{ id: 'n', title: 'Marca: Ponto', body: SEWING }], {
          notesOn: () => Promise.resolve(false),
        }),
      ),
    ).toEqual({ confirmar: [SEWING] })
  })

  test('outside their own turn nothing is read', async () => {
    const never = () => {
      throw new Error('read')
    }
    const result = await originOf(
      ctx,
      [SEWING],
      deps([], { turn: () => Promise.resolve(false), notesOn: never, notes: never }),
    )

    expect(result).toEqual({ origem: 'nao_conferida' })
  })

  test('a failed read still counts, and says it was not checked', async () => {
    const result = await contarComOrigem(
      { rede: 'x', posts: [SEWING] },
      ctx,
      deps([], { notesOn: () => Promise.reject(new Error(SEWING)) }),
    )

    expect(result.structuredContent).toMatchObject({
      posts: [{ tamanho: SEWING.length }],
      origem: 'nao_conferida',
    })
  })

  test('the answer carries the post’s own sentences and nothing of the source', async () => {
    const result = await contarComOrigem({ rede: 'x', posts: [SEWING] }, ctx, deps())

    expect(result.structuredContent).toMatchObject({ confirmar: [SEWING] })
    expect(JSON.stringify(result)).not.toContain('estranhou')
  })
})
