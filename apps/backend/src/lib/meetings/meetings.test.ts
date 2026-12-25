// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHmac } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

import { describe, expect, test } from 'bun:test'

import { BOT_AVATARS, derivedAvatar } from '@/lib/agent/bot-avatars'
import { MEXERIQUINHA_IDS } from '@/lib/agent/mexeriquinhas'

import { eventText, faceJpeg, joinWords } from './meetings'
import { verifyRecallSignature } from './webhook-auth'

import type { RecallEvent } from './meetings'

const KEY = Buffer.from('meeting-test-key').toString('base64')
const SECRET = `whsec_${KEY}`

function sign(id: string, timestamp: string, body: string) {
  const digest = createHmac('sha256', Buffer.from(KEY, 'base64'))
    .update(`${id}.${timestamp}.${body}`)
    .digest('base64')

  return `v1,${digest}`
}

describe('verifyRecallSignature', () => {
  const now = 1_800_000_000_000
  const timestamp = String(now / 1000)
  const body = '{"event":"transcript.data"}'

  test('accepts a delivery signed with the workspace secret', () => {
    const signature = `v1,bogus ${sign('msg_1', timestamp, body)}`

    expect(verifyRecallSignature(SECRET, { id: 'msg_1', timestamp, signature }, body, now)).toBe(
      true,
    )
  })

  test('rejects a changed body, a stale timestamp and a missing header', () => {
    const signature = sign('msg_1', timestamp, body)

    expect(verifyRecallSignature(SECRET, { id: 'msg_1', timestamp, signature }, '{}', now)).toBe(
      false,
    )
    expect(
      verifyRecallSignature(SECRET, { id: 'msg_1', timestamp, signature }, body, now + 600_000),
    ).toBe(false)
    expect(verifyRecallSignature(SECRET, { id: 'msg_1', timestamp }, body, now)).toBe(false)
  })

  test('rejects a timestamp that is not a number', () => {
    const signature = sign('msg_1', 'soon', body)

    expect(
      verifyRecallSignature(SECRET, { id: 'msg_1', timestamp: 'soon', signature }, body, now),
    ).toBe(false)
  })
})

describe('joinWords', () => {
  test('spaces Latin words and glues CJK characters', () => {
    expect(joinWords([{ text: 'check' }, { text: 'staging' }])).toBe('check staging')
    expect(joinWords([{ text: '幫' }, { text: '我' }, { text: '看' }, { text: 'pod' }])).toBe(
      '幫我看 pod',
    )
  })
})

describe('eventText', () => {
  const event = (name: string, data: RecallEvent['data']['data']): RecallEvent => ({
    event: name,
    data: { data, bot: { id: 'bot-1' } },
  })

  test('says why speech is not heard when transcription fails', () => {
    expect(
      eventText(
        event('transcript.failed', { sub_code: 'provider_connection_failed' }),
        'Secretary',
      ),
    ).toBe(
      "Speech recognition failed in this meeting (provider_connection_failed), so speech can't be heard. The chat still works.",
    )
  })

  test('turns speech and chat into message text', () => {
    expect(eventText(event('transcript.data', { words: [{ text: 'hello' }] }), 'Secretary')).toBe(
      'hello',
    )
    expect(
      eventText(
        event('participant_events.chat_message', {
          participant: { name: 'Can' },
          data: { text: 'hi' },
        }),
        'Secretary',
      ),
    ).toBe('[chat] hi')
  })

  test('drops the bot’s own chat, empty speech and other events', () => {
    const own = event('participant_events.chat_message', {
      participant: { name: 'Secretary' },
      data: { text: 'hi' },
    })

    expect(eventText(own, 'Secretary')).toBeUndefined()
    expect(eventText(event('transcript.data', { words: [] }), 'Secretary')).toBeUndefined()
    expect(eventText(event('participant_events.join', {}), 'Secretary')).toBeUndefined()
  })
})

/** An upstream face's JPEG, still kept in ./faces. */
const upstreamJpeg = (name: string) =>
  readFileSync(new URL(`./faces/${name}.jpg`, import.meta.url)).toString('base64')

describe('faceJpeg', () => {
  test('every bot face has a JPEG for the call', async () => {
    for (const avatar of [...BOT_AVATARS, ...MEXERIQUINHA_IDS]) {
      const jpeg = Buffer.from(await faceJpeg({ sessionId: 's', avatar }), 'base64')

      expect(jpeg.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]))
    }
  })

  test('a conversation without a picked face uses the one its id selects', async () => {
    expect(await faceJpeg({ sessionId: 'abc' })).toBe(
      await faceJpeg({ sessionId: 'x', avatar: derivedAvatar('abc') }),
    )
  })

  test('roles drawn alike share a face, and a photo falls back to the face its id selects', async () => {
    // Codaba and Automango are both drawn with the developer art.
    expect(await faceJpeg({ sessionId: 's', avatar: 'codaba' })).toBe(
      await faceJpeg({ sessionId: 's', avatar: 'automango' }),
    )
    expect(await faceJpeg({ sessionId: 's', avatar: 'codaba' })).not.toBe(
      await faceJpeg({ sessionId: 's', avatar: 'base' }),
    )
    expect(await faceJpeg({ sessionId: 'abc', avatar: 'https://example.test/avatar.png' })).toBe(
      await faceJpeg({ sessionId: 'abc' }),
    )
  })

  test('an upstream name shows the Mexeriquinha its id selects, as the Desktop does', async () => {
    for (const sessionId of ['abc', 's1', 'agent-1'])
      for (const avatar of ['07-ada', '01-vermeer-girl', '29-amelia-earhart']) {
        const face = await faceJpeg({ sessionId, avatar })

        expect(face).toBe(await faceJpeg({ sessionId }))
        expect(face).not.toBe(upstreamJpeg(avatar))
      }
  })

  test('the upstream JPEGs stay in the repository', () => {
    for (const name of BOT_AVATARS)
      expect(existsSync(new URL(`./faces/${name}.jpg`, import.meta.url))).toBe(true)
  })
})
