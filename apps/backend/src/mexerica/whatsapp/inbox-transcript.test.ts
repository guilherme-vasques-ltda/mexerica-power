import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { parseCursor } from './inbox-docs'
import { fitTranscripts, PAGE_TRANSCRIPT_CHARS } from './inbox-transcript'

import type { MessageView } from './inbox-docs'

const message = (chars: number, at: number): MessageView => ({
  id: new ObjectId().toHexString(),
  fromMe: false,
  kind: 'other',
  text: null,
  senderName: null,
  at: new Date(at).toISOString(),
  media: { type: 'audio', seconds: 600 },
  transcript: { state: 'done', language: 'pt', text: 'a'.repeat(chars) },
})

describe('a page of messages handed to the bot', () => {
  test('long transcripts are cut by size and go on from the last one kept', () => {
    const third = PAGE_TRANSCRIPT_CHARS / 2 - 1
    const messages = [message(third, 3_000), message(third, 2_000), message(third, 1_000)]
    const page = fitTranscripts({ messages, next: 'older' })

    expect(page.messages).toEqual(messages.slice(0, 2))
    expect(parseCursor(page.next ?? undefined)).toEqual({
      at: new Date(2_000),
      id: new ObjectId(messages[1]!.id),
    })
  })

  test('one transcript over the budget still comes, alone; a small page is unchanged', () => {
    const huge = [message(PAGE_TRANSCRIPT_CHARS + 1, 2_000), message(10, 1_000)]

    expect(fitTranscripts({ messages: huge, next: null }).messages).toEqual(huge.slice(0, 1))
    const small = { messages: [message(10, 2_000), message(10, 1_000)], next: null }

    expect(fitTranscripts(small)).toBe(small)
  })
})
