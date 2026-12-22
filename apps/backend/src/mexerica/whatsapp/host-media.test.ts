// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { sendBridgeMedia } from '@/mexerica/transcription/bridge-media'

import { BridgeClient } from './bridge-client'
import {
  describedMedia,
  hostMediaBridge,
  hostTranscribes,
  KEEP_TRANSCRIPT_FEATURE,
  noticeMedia,
} from './host-media'
import { HostWhatsappService } from './host-service'

import type { WhatsappNumber } from './numbers'

const chatKey = 'a'.repeat(64)
const STAGED = ['media.revision', 'media.staged', 'media.files']
const number = {
  botId: 'bot1',
  teamId: 'team1',
  ownerId: 'owner1',
  state: 'connected',
  settings: {},
  generation: 2,
} as unknown as WhatsappNumber

/** The computer's side of the wire: `answers` by method, unknown methods refused. */
function client(answers: Record<string, unknown>) {
  const asked: { method: string; params: unknown }[] = []
  let handlers: { data(chunk: Uint8Array): void; close(): void } | undefined
  const connection = new BridgeClient({
    token: '',
    dial: async (given) => {
      handlers = given

      return {
        write: (line: string) => {
          const { id, m, p } = JSON.parse(line) as { id: number; m: string; p: unknown }
          const known = Object.hasOwn(answers, m)

          asked.push({ method: m, params: p })
          queueMicrotask(() =>
            handlers?.data(
              new TextEncoder().encode(
                `${JSON.stringify(
                  known
                    ? { t: 'res', id, ok: true, r: answers[m] }
                    : { t: 'res', id, ok: false, e: { code: 'unknown_method', message: 'no' } },
                )}\n`,
              ),
            ),
          )
        },
        close: () => undefined,
      }
    },
  })

  return { connection, asked }
}

describe('media from the bot computer (MEP-1803)', () => {
  test('a current component says what it can do; an older one keeps what it always had', async () => {
    const current = client({ 'host.features': { features: [...STAGED, KEEP_TRANSCRIPT_FEATURE] } })
    const older = client({})

    await current.connection.connect()
    await older.connection.connect()
    expect(hostTranscribes(current.connection)).toBe(true)
    // It still sends media to the bot's storage, but is given nothing to transcribe.
    expect(older.connection.features.has('media.staged')).toBe(true)
    expect(hostTranscribes(older.connection)).toBe(false)
    // Away: the choice is offered and reaches the computer when it is back.
    expect(hostTranscribes(null)).toBe(true)
  })

  test('the media steps name the chat by its key', async () => {
    const wire = client({
      'host.features': { features: STAGED },
      'media.fetch': { token: 't1', bytes: 5 },
      'media.put': { bytes: 5 },
    })

    await wire.connection.connect()
    const sent = await sendBridgeMedia(
      hostMediaBridge(wire.connection),
      { account: 'bot1', generation: 2, chat: chatKey, id: 'W1', maxBytes: 10 },
      async () => 'https://files.example.test/put',
    )

    expect(sent).toBe(5)
    expect(wire.asked[1]).toMatchObject({ method: 'media.fetch', params: { chatKey, id: 'W1' } })
  })

  test('a notice declares only a known kind with whole counts', () => {
    expect(noticeMedia({ type: 'image', seconds: 0, bytes: 9, name: 'Ana.jpg' })).toEqual({
      type: 'image',
      seconds: 0,
      bytes: 9,
      mimetype: '',
    })
    for (const bad of [
      undefined,
      null,
      'audio',
      { type: 'sticker', seconds: 0, bytes: 1 },
      { type: 'audio', seconds: -1, bytes: 1 },
      { type: 'audio', seconds: 1 },
    ])
      expect(noticeMedia(bad)).toBeUndefined()
  })

  test('the type and file name are read from the computer when the file is saved', async () => {
    const media = { type: 'document', seconds: 0, bytes: 9, mimetype: '' }
    const event = { account: 'bot1', id: 'W1', chat: chatKey, media } as never
    const kept = { mimetype: 'application/pdf', name: 'Contrato.pdf' }
    const answer = (items: unknown[]) => ({
      features: new Set<string>(),
      request: async () => ({ items }),
    })

    expect((await describedMedia(answer([{ media: kept }]), number, event)).media).toEqual({
      ...media,
      ...kept,
    })
    expect((await describedMedia(answer([null]), number, event)).media).toEqual(media)
  })

  test('only a new live message of a chat the bot may read has its media taken', async () => {
    const taken: string[] = []
    let stored = true
    const run = async (over: object, settings = {}, history = false) => {
      const svc = new HostWhatsappService({
        numbers: { get: async () => ({ ...number, settings }) } as never,
        notices: { receiveNotice: async () => stored } as never,
        botAlive: async () => true,
        transcribe: async (_number, event) => {
          taken.push(`transcribe:${event.chat}`)
        },
        store: async (_number, event) => {
          taken.push(`store:${event.media?.type}`)
        },
      }) as unknown as {
        onNotice(botId: string, event: unknown, history: boolean): Promise<void>
      }
      const event = {
        account: 'bot1',
        generation: 2,
        id: 'W1',
        chatKey,
        fromMe: false,
        group: false,
        kind: 'other',
        media: { type: 'audio', seconds: 3, bytes: 5 },
        timestamp: 1700000000,
        ...over,
      }

      taken.length = 0
      await svc.onNotice('bot1', event, history)

      return [...taken]
    }
    const both = [`transcribe:${chatKey}`, 'store:audio']

    expect(await run({})).toEqual(both)
    expect(await run({ group: true }, { power: 'reply-groups' })).toEqual(both)
    expect(await run({ group: true })).toEqual([])
    expect(await run({ fromMe: true })).toEqual([])
    expect(await run({ media: { type: 'sticker' } })).toEqual([])
    expect(await run({}, {}, true)).toEqual([])
    expect(await run({ account: 'another' })).toEqual([])
    stored = false
    expect(await run({})).toEqual([])
  })

  test('no media is asked of a number that is off or switched off', async () => {
    const bridgeOf = (state: string, suspended: boolean) =>
      new HostWhatsappService({
        numbers: { get: async () => ({ ...number, state }) } as never,
        notices: {} as never,
        botAlive: async () => true,
        suspended: async () => suspended,
      }).mediaBridge('bot1')

    expect(await bridgeOf('off', false)).toBeNull()
    expect(await bridgeOf('pairing', false)).toBeNull()
    expect(await bridgeOf('connected', true)).toBeNull()
  })
})
