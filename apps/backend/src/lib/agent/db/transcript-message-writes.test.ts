import { expect, test } from 'bun:test'

import { messageWrites } from './transcript-message-writes'

import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { createPreviewAssistantPartAccumulator } from '@/lib/claude-code-preview/preview-transcript'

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

test('redaction shifts later Bot mentions and discards a mention that contains the redacted text', async () => {
  const title = 'ghp_abcdefghijklmnopqrstuvwxyz0123'
  const text = `See @${title}, then @Pesquisa`
  const writes = await messageWrites(
    {
      sessionId: 'conv-1',
      userId: 'u1',
      firstMessage: '',
      title: '',
      messages: [
        {
          id: 'm1',
          role: 'user',
          parts: [{ type: 'text', text }],
          metadata: {
            version: 1,
            sender: { type: 'user', id: 'u1', displayName: 'Ana' },
            source: 'nuphos',
            sentAt: new Date(0).toISOString(),
            channelWakeAgentIds: [],
            botMentions: [
              {
                id: 'first',
                displayName: title,
                start: 4,
                end: 5 + title.length,
                mode: 'reference',
              },
              {
                id: 'pesquisa',
                displayName: 'Pesquisa',
                start: text.length - 9,
                end: text.length,
                mode: 'reference',
              },
            ],
          },
        },
      ],
    },
    { attribution: new Map(), runtimeToolParts: [], storedAt: new Map(), now: new Date(0) },
  )
  const stored = writes[0]?.updateOne.update.$set
  const redacted = 'See @[REDACTED:github-token], then @Pesquisa'

  expect(stored?.parts).toEqual([{ type: 'text', text: redacted }])
  expect(stored?.metadata).toMatchObject({
    channelWakeAgentIds: [],
    botMentions: [
      {
        id: 'pesquisa',
        displayName: 'Pesquisa',
        start: redacted.length - 9,
        end: redacted.length,
        mode: 'reference',
      },
    ],
  })
  expect(JSON.stringify(stored)).not.toContain(title)
})
