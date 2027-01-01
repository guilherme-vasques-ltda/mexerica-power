import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'

import type * as dbActual from '@/lib/db'

useRedis({ redisEnabled: () => false, withRedis: async () => null })

type Doc = Record<string, unknown>

const teamId = new ObjectId()
const groups = new Map<string, Doc>()
const items = new Map<string, Doc[]>()
const updates: Doc[][] = []
const self = { userId: 'u1', sessionId: 'conv-1', teamId: teamId.toHexString() }
let stored: Doc = self

useDb({
  db: (() => ({
    collection: (name: string) => ({
      updateOne: async (...args: Doc[]) => {
        updates.push(args)

        return { matchedCount: 1 }
      },
      findOne: async (filter: { _id?: ObjectId; 'inputRequests.id'?: string }) => {
        if (name === 'file_transfer_groups') return groups.get(filter._id!.toHexString()) ?? null

        return stored
      },
      find: (query: { groupId: ObjectId }) => ({
        toArray: async () =>
          name === 'file_transfer_items' ? (items.get(query.groupId.toHexString()) ?? []) : [],
      }),
    }),
  })) as unknown as typeof dbActual.db,
})
useIdentity({ getTeamMembership: async () => ({ role: 'member' }) as never })

const { decisionToolModule } = await import('@/lib/claude-code-preview/preview-tools/decisions')

const ctx = {
  userId: 'u1',
  teamId: teamId.toHexString(),
  sessionId: 'conv-1',
  locale: 'en-US',
  localTools: true,
}

function group(files: [string, string][], patch: Doc = {}) {
  const id = new ObjectId()
  const fileIds = files.map(() => new ObjectId())

  groups.set(id.toHexString(), {
    _id: id,
    teamId,
    userId: 'u1',
    sessionId: 'conv-1',
    direction: 'download',
    status: 'ready',
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 60_000),
    ...patch,
  })
  items.set(
    id.toHexString(),
    files.map(([relPath, contentType], index) => ({
      _id: fileIds[index]!,
      groupId: id,
      fileName: relPath.split('/').at(-1),
      relPath,
      contentType,
      status: 'ready',
    })),
  )

  return { groupId: id.toHexString(), fileIds: fileIds.map((file) => file.toHexString()) }
}

const frames: Doc[] = []
const handlers = () =>
  decisionToolModule({
    publish: async (_ctx, frame) => {
      frames.push(frame)
    },
  }).handlers(ctx)

const ask = (patch: Doc) =>
  handlers().request_user_decision!({
    label: 'Cover',
    category: 'preference',
    question: 'Which cover?',
    body: 'Two directions.',
    options: ['Blue', 'Green'],
    ...patch,
  })

const saved = () =>
  (updates.at(-1)?.[1] as { $push: { inputRequests: { $each: Doc[] } } }).$push.inputRequests
    .$each[0]!

beforeEach(() => {
  groups.clear()
  items.clear()
  updates.length = 0
  frames.length = 0
  stored = self
})

describe('asking with a picture per option', () => {
  test('keeps resolved ids and type, and sends no reference back through the call', async () => {
    const sheet = group([['covers/sheet.png', 'image/png']])
    const pair = group([
      ['a.png', 'image/png'],
      ['b.jpg', 'image/jpeg'],
    ])
    const crop = { x: 0, y: 0, width: 0.5, height: 1 }
    const result = await ask({
      optionDetails: [
        { option: 'Blue', effect: 'Calmer.', image: { groupId: sheet.groupId, alt: 'Left', crop } },
        { option: 'Green', image: { groupId: pair.groupId, fileName: 'b.jpg', alt: 'Green' } },
      ],
    })

    expect(result.isError).toBeUndefined()
    expect(saved().options).toEqual(['Blue', 'Green'])
    expect(saved().body).toBe('Two directions.')
    expect(saved().optionDetails).toEqual([
      {
        option: 'Blue',
        effect: 'Calmer.',
        image: {
          groupId: sheet.groupId,
          fileId: sheet.fileIds[0],
          contentType: 'image/png',
          alt: 'Left',
          crop,
        },
      },
      {
        option: 'Green',
        image: {
          groupId: pair.groupId,
          fileId: pair.fileIds[1],
          contentType: 'image/jpeg',
          alt: 'Green',
        },
      },
    ])
    const out = JSON.stringify([frames, result])

    expect(out).not.toContain(sheet.groupId)
    expect(out).not.toContain(pair.groupId)
  })

  test('works per question, and the written body stays text only', async () => {
    const one = group([['a.png', 'image/png']])
    const result = await ask({
      options: undefined,
      questions: [
        {
          question: 'Cover?',
          options: ['Blue', 'Green'],
          optionDetails: [{ option: 'Blue', image: { groupId: one.groupId, alt: 'Blue' } }],
        },
        { question: 'When?', options: ['Now', 'Later'] },
      ],
    })

    expect(result.isError).toBeUndefined()
    expect(saved().body).toBe(
      'Two directions.\n\n---\n\n**1. Cover?**\n- Blue\n- Green\n\n**2. When?**\n- Now\n- Later',
    )
    expect(saved().questions).toMatchObject([
      { optionDetails: [{ option: 'Blue', image: { fileId: one.fileIds[0] } }] },
      { question: 'When?' },
    ])
    expect(JSON.stringify([frames, result])).not.toContain(one.groupId)
  })

  test.each([
    ['multiSelect', { multiSelect: true }, [{ option: 'Blue' }]],
    ['no options', { options: undefined }, [{ option: 'Blue' }]],
    ['unknown option', {}, [{ option: 'Red' }]],
    ['repeated option', {}, [{ option: 'Blue' }, { option: 'Blue' }]],
    ['category', { category: 'integration' }, [{ option: 'Blue' }]],
  ])('refuses %s', async (_name, patch, optionDetails) => {
    const result = await ask({ ...patch, optionDetails })

    expect(result.isError).toBe(true)
    expect(JSON.stringify(result)).toContain('optionDetails')
    expect(updates).toEqual([])
    expect(frames).toEqual([])
  })

  test.each([
    { x: 0, y: 0, width: 0, height: 1 },
    { x: 0.6, y: 0, width: 0.5, height: 1 },
    { x: -0.1, y: 0, width: 0.5, height: 1 },
    { x: 0, y: 0.5, width: 1, height: 0.6 },
  ])('refuses the crop %o', async (crop) => {
    const one = group([['a.png', 'image/png']])
    const result = await ask({
      optionDetails: [{ option: 'Blue', image: { groupId: one.groupId, alt: 'a', crop } }],
    })

    expect(result.isError).toBe(true)
    expect(updates).toEqual([])
  })

  test.each([
    ["another conversation's file", { sessionId: 'conv-2' }, 'image/png'],
    ["another member's file", { userId: 'u2' }, 'image/png'],
    ['an upload', { direction: 'upload' }, 'image/png'],
    ['an unfinished push', { status: 'pending' }, 'image/png'],
    ['a delivered file', { deliveredAt: new Date() }, 'image/png'],
    ['an expired file', { expiresAt: new Date(0) }, 'image/png'],
    ['a file that is not a picture', {}, 'application/pdf'],
    ['an svg', {}, 'image/svg+xml'],
  ])('refuses %s', async (_name, patch, contentType) => {
    const one = group([['a.png', contentType]], patch)
    const result = await ask({
      optionDetails: [{ option: 'Blue', image: { groupId: one.groupId, alt: 'a' } }],
    })

    expect(result.isError).toBe(true)
    expect(updates).toEqual([])
  })

  test('a group with several files needs the file named', async () => {
    const pair = group([
      ['a.png', 'image/png'],
      ['b.png', 'image/png'],
    ])

    for (const fileName of [undefined, 'c.png']) {
      const result = await ask({
        optionDetails: [{ option: 'Blue', image: { groupId: pair.groupId, fileName, alt: 'a' } }],
      })

      expect(result.isError).toBe(true)
    }
  })

  test('pictures on options do not need question files to be on', async () => {
    const one = group([['a.png', 'image/png']])
    const before = process.env.MEXERICA_DECISION_FILES
    const { config } = await import('@/config')
    const on = config.mexericaDecisionFiles.enabled

    Object.assign(config.mexericaDecisionFiles, { enabled: false })
    try {
      const result = await ask({
        optionDetails: [{ option: 'Blue', image: { groupId: one.groupId, alt: 'a' } }],
      })

      expect(result.isError).toBeUndefined()
      expect(saved().optionDetails).toBeDefined()
      expect(saved().files).toBeUndefined()
    } finally {
      Object.assign(config.mexericaDecisionFiles, { enabled: on })
      process.env.MEXERICA_DECISION_FILES = before
    }
  })
})

describe('correcting the question', () => {
  const image = { groupId: 'g', fileId: 'f', contentType: 'image/png', alt: 'a' }
  const open = (patch: Doc = {}) => ({
    id: 'q',
    status: 'open',
    category: 'preference',
    question: 'Which cover?',
    options: ['Blue', 'Green'],
    optionDetails: [
      { option: 'Blue', image },
      { option: 'Green', effect: 'Fresher.' },
    ],
    askedAt: new Date(),
    ...patch,
  })
  const update = async (patch: Doc) => {
    const result = await handlers().update_user_decision!({
      label: 'x',
      requestId: 'q',
      ...patch,
    })
    const write = updates.at(-1)?.[1] as { $set: Doc; $unset: Doc; $inc: Doc } | undefined

    return { result, write }
  }

  test('new options drop the details that no longer match, and bump the revision', async () => {
    stored = { ...self, inputRequests: [open()] }
    const { write } = await update({ options: ['Green', 'Red'] })

    expect(write?.$set['inputRequests.$.optionDetails']).toEqual([
      { option: 'Green', effect: 'Fresher.' },
    ])
    expect(write?.$inc).toEqual({ 'inputRequests.$.revision': 1 })
  })

  test.each([{ options: ['Red', 'Black'] }, { multiSelect: true }])(
    'removes them all for %o',
    async (patch) => {
      stored = { ...self, inputRequests: [open()] }
      const { write } = await update(patch)

      expect(write?.$unset).toHaveProperty(['inputRequests.$.optionDetails'])
      expect(write?.$set).not.toHaveProperty(['inputRequests.$.optionDetails'])
    },
  )

  test('a change that leaves the options alone leaves the details alone', async () => {
    stored = { ...self, inputRequests: [open()] }
    const { write } = await update({ question: 'Which one?' })

    expect(Object.keys({ ...write?.$set, ...write?.$unset }).join()).not.toContain('optionDetails')
  })

  test('new details are checked against the stored question', async () => {
    const one = group([['a.png', 'image/png']])

    stored = { ...self, inputRequests: [open()] }
    const bad = await update({ optionDetails: [{ option: 'Red' }] })

    expect(bad.result.isError).toBe(true)
    expect(bad.write).toBeUndefined()
    const good = await update({
      optionDetails: [{ option: 'Blue', image: { groupId: one.groupId, alt: 'a' } }],
    })

    expect(good.write?.$set['inputRequests.$.optionDetails']).toMatchObject([
      { option: 'Blue', image: { fileId: one.fileIds[0] } },
    ])
  })

  test('replaced questions keep the details that still match', async () => {
    const questions = [
      {
        question: 'Cover?',
        options: ['Blue', 'Green'],
        optionDetails: [{ option: 'Blue', image }],
      },
      { question: 'When?', options: ['Now', 'Later'] },
    ]

    stored = {
      ...self,
      inputRequests: [open({ options: undefined, optionDetails: undefined, questions })],
    }
    const { write } = await update({
      questions: [
        { question: 'Cover?', options: ['Blue', 'Red'] },
        { question: 'When?', options: ['Now', 'Later'] },
      ],
    })

    expect(write?.$set['inputRequests.$.questions']).toMatchObject([
      { optionDetails: [{ option: 'Blue', image }] },
      { question: 'When?' },
    ])
  })
})
