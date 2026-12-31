import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'

import { ATLAS_ERROR_SENTINEL } from '../../../electron/atlas/error.ts'

import { downloadConversation } from './downloadConversation.ts'

const row = (index: number) => ({
  id: `m${index}`,
  role: 'assistant',
  parts: [{ type: 'text', text: `message ${index}` }],
  createdAt: new Date(Date.UTC(2026, 11, 31, 10, index % 60)).toISOString(),
})

function serve(pages: (before: number) => Promise<unknown>, over: Record<string, unknown> = {}) {
  const saved: { name: string; content: string }[] = []

  Object.assign(globalThis, {
    window: {
      api: {
        agentGetConversation: async () => ({
          sessionId: 's',
          title: 'Q4: plan/launch',
          messages: [row(200), row(201)],
          messagesFirstIndex: 200,
        }),
        agentGetConversationMessages: (_id: string, args: { before: number }) => pages(args.before),
        fileTransferListDownloads: async () => ({ groups: [] }),
        saveTextFile: async (name: string, content: string) => {
          saved.push({ name, content })

          return { saved: true }
        },
        ...over,
      },
    },
  })

  return saved
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window')
})

test('a long conversation is read whole, in order', async () => {
  const saved = serve(async (before) => ({
    messages: [row(before - 100), row(before - 1)],
    firstIndex: before - 100,
  }))

  assert.equal(await downloadConversation('t', 's'), true)
  assert.equal(saved[0]!.name, 'Q4- plan-launch.txt')
  assert.deepEqual(
    saved[0]!.content.match(/message \d+/g),
    [0, 99, 100, 199, 200, 201].map((index) => `message ${index}`),
  )
})

test('a page that fails writes no file', async () => {
  const saved = serve(async () => {
    throw new Error('offline')
  })

  await assert.rejects(downloadConversation('t', 's'))
  assert.equal(saved.length, 0)
})

test('a chat names the files an Agent posted, and one that expired does not stop it', async () => {
  const post = (id: string, groupId: string) => ({
    id,
    role: 'assistant',
    parts: [
      { type: 'text', text: id },
      { type: 'transfer-download', groupId },
    ],
    metadata: {
      version: 1,
      source: 'agent.thread',
      sentAt: '2026-12-31T10:00:00Z',
      sender: { type: 'agent', id: 'b', displayName: 'Mex' },
    },
  })
  const saved = serve(async () => ({}), {
    agentGetConversation: async () => ({
      kind: 'channel',
      sessionId: 's',
      title: 'Team',
      messages: [post('first', 'kept'), post('second', 'expired')],
    }),
    fileTransferResolve: async ({ groupId }: { groupId: string }) => {
      if (groupId === 'expired')
        throw new Error(
          `${ATLAS_ERROR_SENTINEL}{"code":"transfer_expired","message":"The files expired"}`,
        )

      return { files: [{ fileName: 'budget.xlsx' }] }
    },
  })

  await downloadConversation('t', 's')
  assert.match(saved[0]!.content, /first\nAttachments: budget\.xlsx/)
  assert.match(saved[0]!.content, /second\n$/)
})
