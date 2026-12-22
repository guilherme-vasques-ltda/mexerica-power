import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { ResponsesAttachmentHost } from './responses-attachment-host.ts'
import { setup } from './test-host.ts'

const connection = {
  protocol: 'openai-chat',
  baseUrl: 'https://example.invalid/v1',
  model: 'fixture',
} as const

test('a text-only channel send keeps an authorized video under the posted message ID', async (t) => {
  const original = Buffer.from('1a45dfa3874282847765626d', 'hex')
  const range = {
    kind: 'video',
    mime: 'video/webm',
    size: original.length,
    durationMs: 3000,
  } as const
  const selection = { id: randomUUID(), version: randomUUID(), range }
  const saved: unknown[] = []
  const removed: unknown[] = []

  t.mock.module('../../../mexerica/video-attachments/decode-window.ts', {
    namedExports: {
      decodeSelectedVideo: async (_source: unknown, mode: string) => {
        assert.equal(mode, 'omitted')

        return { durationMs: range.durationMs, frames: [] }
      },
    },
  })
  t.mock.module('../../../mexerica/video-attachments/archive-electron.ts', {
    namedExports: {
      selectedVideoArchive: () => ({
        save: async (scope: unknown, clip: { bytes: Buffer }, check: () => void, ref: string) => {
          check()
          saved.push([scope, Buffer.from(clip.bytes), ref])
        },
        remove: async (scope: unknown, ref: string, check: () => void) => {
          check()
          removed.push([scope, ref])
        },
      }),
    },
  })

  const transport = new ResponsesAttachmentHost()
  const { host, id } = setup(t, { responsesAttachments: transport })

  await host.connect(id, connection, 'fixture-key')
  const context = {
    instanceId: id,
    team: 'team',
    chat: 'bot-task',
    conversation: 'local-session',
    sessionEpoch: 'fixture-epoch',
  }
  const request = {
    teamId: context.team,
    conversationId: 'chat',
    turnId: randomUUID(),
    model: connection.model,
    prompt: 'A local video question',
    selections: [selection],
    videoVersion: 1 as const,
    channelBot: context.chat,
  }
  const authorize = async () => async () => ({
    name: 'fixture.webm',
    size: original.length,
    version: selection.version,
    range,
    check: () => {},
    open: () =>
      new ReadableStream<Uint8Array>({
        start(stream) {
          stream.enqueue(original)
          stream.close()
        },
      }),
  })
  const { receipt } = await host.attachmentIngress.stage(id, request, authorize, context)
  const intent = { version: 1 as const, receipt, turnId: request.turnId }
  const guard = { check: () => {}, signal: new AbortController().signal }
  let posted = 0
  const post = async () => {
    assert.ok(saved.length > 0)
    posted++
  }
  const keep = (prompt: string) =>
    host.attachmentIngress.keepChannelVideo(
      context,
      request.conversationId,
      request.model,
      intent,
      prompt,
      guard,
      post,
    )

  await assert.rejects(keep('Different question'), { code: 'consent_required' })
  assert.deepEqual(saved, [])
  const fresh = await host.attachmentIngress.stage(id, request, authorize, context)

  await assert.rejects(
    host.attachmentIngress.keepChannelVideo(
      context,
      'different-chat',
      request.model,
      { ...intent, receipt: fresh.receipt },
      request.prompt,
      guard,
      post,
    ),
    { code: 'consent_required' },
  )
  assert.deepEqual(saved, [])
  await host.attachmentIngress.keepChannelVideo(
    context,
    request.conversationId,
    request.model,
    { ...intent, receipt: fresh.receipt },
    request.prompt,
    guard,
    post,
  )
  assert.equal(saved.length, 1)
  assert.equal(posted, 1)
  assert.deepEqual(removed, [])
  assert.deepEqual((saved[0] as unknown[]).slice(1), [original, request.turnId])
  await assert.rejects(
    host.attachmentIngress.keepChannelVideo(
      context,
      request.conversationId,
      request.model,
      { ...intent, receipt: fresh.receipt },
      request.prompt,
      guard,
      post,
    ),
    { code: 'consent_required' },
  )
  const failed = { ...request, turnId: randomUUID() }
  const failedStage = await host.attachmentIngress.stage(id, failed, authorize, context)
  const refused = new Error('the server refused the text')

  await assert.rejects(
    host.attachmentIngress.keepChannelVideo(
      context,
      failed.conversationId,
      failed.model,
      { version: 1, receipt: failedStage.receipt, turnId: failed.turnId },
      failed.prompt,
      guard,
      async () => {
        assert.deepEqual(saved[1], [(saved[0] as unknown[])[0], original, failed.turnId])
        throw refused
      },
    ),
    refused,
  )
  assert.deepEqual(removed, [[(saved[0] as unknown[])[0], failed.turnId]])
  assert.equal(posted, 1)
})
