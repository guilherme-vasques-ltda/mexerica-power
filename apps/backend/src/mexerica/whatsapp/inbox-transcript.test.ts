import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { PAGE_TRANSCRIPT_CHARS, transcriptContext, transcriptPage } from './inbox-transcript'
import { sealSessionValue, sessionSealKeys } from './session-crypto'

import type { MessageDoc } from './inbox-docs'
import type { MessageView } from './inbox-views'

const keys = sessionSealKeys(randomBytes(32).toString('hex'))
const contactId = new ObjectId()

function audio(chars: number, at: number): MessageDoc {
  const waId = `W${at}`

  return {
    _id: new ObjectId(),
    inboxId: new ObjectId(),
    botId: 'bot_1',
    contactId,
    waId,
    fromMe: false,
    kind: 'other',
    sealed: null,
    at: new Date(at),
    receivedAt: new Date(at),
    media: { type: 'audio', seconds: 60 },
    transcript: {
      state: 'done',
      at: new Date(at),
      sealed: sealSessionValue(
        keys,
        transcriptContext('bot_1', contactId, waId),
        JSON.stringify({ text: 'a'.repeat(chars) }),
      ),
    },
  }
}

const base = (doc: MessageDoc): MessageView => ({
  id: doc._id.toHexString(),
  fromMe: doc.fromMe,
  by: 'contact',
  kind: doc.kind,
  text: null,
  senderName: null,
  at: doc.at.toISOString(),
})

describe('a page of messages with transcripts', () => {
  test('a long first transcript fills the page without reading the rest of the chat', async () => {
    const docs = [audio(PAGE_TRANSCRIPT_CHARS * 3, 9_000), ...[8, 7, 6].map((s) => audio(10, s))]
    let pulled = 0
    let closed = false
    const found = {
      async *[Symbol.asyncIterator]() {
        try {
          for (const doc of docs) {
            pulled++
            yield doc
          }
        } finally {
          closed = true
        }
      },
    }
    const page = await transcriptPage(keys, 'bot_1', contactId, found, undefined, base)

    expect(pulled).toBe(1)
    expect(closed).toBe(true)
    expect(page.messages).toHaveLength(1)
    expect(page.messages[0]!.transcript).toMatchObject({ more: true })
    expect(page.messages[0]!.transcript!.text).toHaveLength(PAGE_TRANSCRIPT_CHARS)
  })
})
