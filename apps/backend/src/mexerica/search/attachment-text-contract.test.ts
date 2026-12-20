// Original clean-room tests for Mexerica (MEP-898).
import { beforeEach, describe, expect, test } from 'bun:test'

import { recordAttachmentExtractedText } from './attachment-text-contract'
import { indexMessageBatch } from './indexer'
import { MAX_ATTACHMENT_TEXT_CHARS, MAX_PER_ATTACHMENT_CHARS } from './types'

import type { AttachmentTextDoc, MessageSearchDoc } from './types'

let attStore = new Map<string, AttachmentTextDoc>()
let idxStore = new Map<string, MessageSearchDoc>()

function matchesDoc(doc: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  for (const [key, val] of Object.entries(filter)) {
    if (key === 'attachments.groupId') {
      const entries = (doc.attachments as { groupId?: string }[] | undefined) ?? []

      if (!entries.some((e) => e.groupId === val)) return false
      continue
    }
    if (key === 'groupId' && val && typeof val === 'object' && '$in' in val) {
      const list = (val as { $in: string[] }).$in

      if (!list.includes(doc.groupId as string)) return false
      continue
    }
    if (doc[key] !== val) return false
  }

  return true
}

const fakeAttCol = () =>
  ({
    updateOne: async (filter: { _id: string }, update: { $set: AttachmentTextDoc }) => {
      attStore.set(filter._id, update.$set)

      return { acknowledged: true }
    },
    find: (filter: Record<string, unknown>) => ({
      toArray: async () => [...attStore.values()].filter((d) => matchesDoc(d, filter)),
    }),
  }) as never

const fakeIdxCol = () =>
  ({
    find: (filter: Record<string, unknown>) => ({
      toArray: async () => [...idxStore.values()].filter((d) => matchesDoc(d, filter)),
    }),
    updateOne: async (filter: { _id: string }, update: { $set: Partial<MessageSearchDoc> }) => {
      const existing = idxStore.get(filter._id)

      if (existing) idxStore.set(filter._id, { ...existing, ...update.$set })

      return { acknowledged: true }
    },
    bulkWrite: async (
      ops: { updateOne?: { filter: { _id: string }; update: { $set: MessageSearchDoc } } }[],
    ) => {
      for (const op of ops) {
        if (op.updateOne) idxStore.set(op.updateOne.filter._id, op.updateOne.update.$set)
      }

      return { acknowledged: true }
    },
  }) as never

beforeEach(() => {
  attStore = new Map()
  idxStore = new Map()
})

describe('MEP-892 attachment text contract', () => {
  test('redacts secrets and truncates per-attachment text to 64k chars', async () => {
    const oversized = `ghp_${'A'.repeat(36)} ${'b'.repeat(MAX_PER_ATTACHMENT_CHARS + 100)}`

    await recordAttachmentExtractedText(
      {
        teamId: 'team-1',
        groupId: 'grp-secret',
        fileName: 'leaked.txt',
        extractedText: oversized,
      },
      { attachmentTextsCollection: fakeAttCol, messageSearchIndexCollection: fakeIdxCol },
    )

    const saved = [...attStore.values()][0]!

    expect(saved.truncated).toBe(true)
    expect(saved.extractedText.length).toBeLessThanOrEqual(MAX_PER_ATTACHMENT_CHARS)
    expect(saved.extractedText).not.toContain(`ghp_${'A'.repeat(36)}`)
  })

  test('supports extraction before message indexing and extraction after message indexing', async () => {
    await recordAttachmentExtractedText(
      {
        teamId: 'team-1',
        groupId: 'grp-before',
        fileName: 'spec.pdf',
        extractedText: 'Architecture blueprint details',
      },
      { attachmentTextsCollection: fakeAttCol, messageSearchIndexCollection: fakeIdxCol },
    )

    await indexMessageBatch(
      {
        teamId: 'team-1',
        sessionId: 'sess-1',
        ownerUserId: 'user-1',
        messages: [
          {
            messageId: 'm-1',
            index: 0,
            role: 'user',
            parts: [
              { type: 'text', text: 'See attached' },
              { type: 'transfer-upload', groupId: 'grp-before', files: [{ fileName: 'spec.pdf' }] },
              {
                type: 'transfer-upload',
                groupId: 'grp-after',
                files: [{ fileName: 'report.xlsx' }],
              },
            ],
            createdAt: new Date('2026-12-01T00:00:00Z'),
            updatedAt: new Date('2026-12-01T00:00:00Z'),
          },
        ],
      },
      { attachmentTextsCollection: fakeAttCol, messageSearchIndexCollection: fakeIdxCol },
    )

    expect(idxStore.get('sess-1:m-1')?.attachmentText).toBe('Architecture blueprint details')

    const res = await recordAttachmentExtractedText(
      {
        teamId: 'team-1',
        groupId: 'grp-after',
        fileName: 'report.xlsx',
        extractedText: 'Q4 revenue numbers',
      },
      { attachmentTextsCollection: fakeAttCol, messageSearchIndexCollection: fakeIdxCol },
    )

    expect(res.updatedMessages).toBe(1)
    const updated = idxStore.get('sess-1:m-1')!

    expect(updated.attachmentText).toContain('Architecture blueprint details')
    expect(updated.attachmentText).toContain('Q4 revenue numbers')
    expect(updated.attachmentText.length).toBeLessThanOrEqual(MAX_ATTACHMENT_TEXT_CHARS)
  })
})
