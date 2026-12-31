// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { createPreviewAssistantPartAccumulator } from '@/lib/claude-code-preview/preview-transcript'

import { messageWrites, redacted } from './transcript-message-writes'

test('a token streamed across chunks is redacted once the message is assembled', async () => {
  const token = await mintPreviewMcpToken({
    userId: 'u1',
    sessionId: 'conv-1',
    teamId: 't1',
    apiOrigin: 'https://backend.test',
  })
  const parts = createPreviewAssistantPartAccumulator()
  const cut = Math.floor(token.length / 2)

  parts.appendText('token: ')
  parts.appendText(token.slice(0, cut))
  parts.appendText(`${token.slice(cut)} done`)

  const writes = await messageWrites(
    {
      sessionId: 'conv-1',
      userId: 'u1',
      teamId: 't1',
      firstMessage: '',
      messages: [{ id: 'm1', role: 'assistant', parts: parts.materialize([]) }],
    } as Parameters<typeof messageWrites>[0],
    { attribution: new Map(), runtimeToolParts: [], storedAt: new Map(), now: new Date(0) },
  )
  const stored = JSON.stringify(writes)

  expect(stored).not.toContain(token.slice(0, cut))
  expect(stored).toContain('token: [redacted] done')
})

test('a well-known key an agent printed is redacted inside its own string', async () => {
  const key = 'ghp_abcdefghijklmnopqrstuvwxyz0123'
  const writes = await messageWrites(
    {
      sessionId: 'conv-1',
      userId: 'u1',
      teamId: 't1',
      firstMessage: '',
      messages: [
        {
          id: 'm1',
          role: 'assistant',
          parts: [
            { type: 'text', text: `-----BEGIN PRIVATE KEY-----` },
            { type: 'text', text: `the key is ${key} -----END PRIVATE KEY-----` },
          ],
        },
      ],
    } as Parameters<typeof messageWrites>[0],
    { attribution: new Map(), runtimeToolParts: [], storedAt: new Map(), now: new Date(0) },
  )
  const stored = JSON.stringify(writes)

  expect(stored).not.toContain(key)
  expect(stored).toContain('the key is [REDACTED:github-token]')
  // A PEM shape split across two parts is not one match that swallows both.
  expect(stored).toContain('-----BEGIN PRIVATE KEY-----')
})

test('a long conversation syncs in linear time', async () => {
  // Counts reads of the stored runtime parts instead of timing the sync: the
  // same sync took anywhere from 0.4s to 1.6s on CI runners.
  let reads = 0
  const runtimeToolParts = Array.from({ length: 4000 }, (_, i) => ({
    type: 'tool-exec',
    toolCallId: `t${String(i)}`,
    state: 'output-available',
    get runtimeResult() {
      reads += 1

      return true
    },
  }))
  const readsToSync = async (length: number) => {
    const messages = Array.from({ length }, (_, i) => ({
      id: `m${String(i)}`,
      role: 'assistant' as const,
      parts: [{ type: 'tool-exec', toolCallId: `t${String(i)}`, state: 'input-available' }],
    }))

    reads = 0
    await messageWrites(
      { sessionId: 'conv-1', userId: 'u1', teamId: 't1', firstMessage: '', messages } as Parameters<
        typeof messageWrites
      >[0],
      { attribution: new Map(), runtimeToolParts, storedAt: new Map(), now: new Date(0) },
    )

    return reads
  }

  const reads1000 = await readsToSync(1000)

  // Rebuilding the tool-result map per message read every stored part again for each message.
  expect(reads1000).toBeGreaterThan(0)
  expect(await readsToSync(2000)).toBe(reads1000)
})

test('a secret known only by its field name is redacted in a stored tool input', async () => {
  const secret = 'MadeUpValue0123456789abcdefghijklmnopqrs'
  const token = 'AnotherMadeUpValue0123456789abcdefghijkl'
  const writes = await messageWrites(
    {
      sessionId: 'conv-1',
      userId: 'u1',
      teamId: 't1',
      firstMessage: '',
      messages: [
        {
          id: 'm1',
          role: 'assistant',
          parts: [
            { type: 'tool-exec', toolCallId: 't1', input: { SecretAccessKey: secret } },
            {
              type: 'dynamic-tool',
              toolCallId: 't2',
              input: { Credentials: [{ SessionToken: token }] },
            },
          ],
        },
      ],
    } as Parameters<typeof messageWrites>[0],
    { attribution: new Map(), runtimeToolParts: [], storedAt: new Map(), now: new Date(0) },
  )
  const stored = JSON.stringify(writes)

  expect(stored).not.toContain(secret)
  expect(stored).not.toContain(token)
})

test('the text a message carries about itself is masked as it is stored', async () => {
  const key = 'ghp_abcdefghijklmnopqrstuvwxyz0123'
  const metadata = {
    version: 1,
    source: 'nuphos',
    sentAt: '2026-01-01T00:00:00.000Z',
    sender: { type: 'user', id: 'u1', displayName: `Sender ${key}` },
    replyTo: { authorName: 'Someone', text: `quoted ${key}` },
  }
  const writes = await messageWrites(
    {
      sessionId: 'conv-1',
      userId: 'u1',
      teamId: 't1',
      firstMessage: '',
      messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'ok' }], metadata }],
    } as Parameters<typeof messageWrites>[0],
    { attribution: new Map(), runtimeToolParts: [], storedAt: new Map(), now: new Date(0) },
  )

  expect(writes[0]!.updateOne.update.$set).toMatchObject({
    metadata: {
      sender: { id: 'u1', displayName: 'Sender [REDACTED:github-token]' },
      replyTo: { text: 'quoted [REDACTED:github-token]' },
    },
  })
})

test('a key shape is redacted when only a property name carries it', async () => {
  const key = 'ghp_abcdefghijklmnopqrstuvwxyz0123'
  const writes = await messageWrites(
    {
      sessionId: 'conv-1',
      userId: 'u1',
      teamId: 't1',
      firstMessage: '',
      messages: [
        { id: 'm1', role: 'assistant', parts: [{ type: 'tool-x', input: { [key]: 'ok' } }] },
      ],
    } as Parameters<typeof messageWrites>[0],
    { attribution: new Map(), runtimeToolParts: [], storedAt: new Map(), now: new Date(0) },
  )
  const stored = JSON.stringify(writes)

  expect(stored).not.toContain(key)
  expect(stored).toContain('[REDACTED:github-token]')
})

test('different property names with the same mask keep both values', async () => {
  const first = `ghp_${'a1'.repeat(18)}`
  const second = `ghp_${'b2'.repeat(18)}`
  const input = { [first]: 'one', [second]: 'two' }
  const clean = await redacted(input)

  expect(Object.values(clean)).toEqual(['one', 'two'])
  expect(JSON.stringify(clean)).not.toContain(first)
  expect(JSON.stringify(clean)).not.toContain(second)
})
