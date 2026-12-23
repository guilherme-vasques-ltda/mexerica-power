// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { whatsappToolModule } from './bot-tools'
import { Refused } from './refused'
import { whatsappKind } from './reply-media'
import { DEFAULT_SETTINGS } from './settings'

import type { BotToolDeps } from './bot-tools'
import type { WhatsappNumber } from './numbers'
import type { ReplyFile } from './reply-media'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx: PreviewToolContext = {
  userId: 'owner',
  teamId: 'team',
  sessionId: 'bot',
  locale: 'pt-BR',
}
const number = {
  botId: 'bot',
  teamId: 'team',
  ownerId: 'owner',
  state: 'connected',
  settings: { ...DEFAULT_SETTINGS, power: 'reply-direct', sendMode: 'auto' },
  generation: 4,
  replyTo: ['c1'],
} as unknown as WhatsappNumber
const photo: ReplyFile = {
  fileId: 'f1',
  type: 'image',
  name: 'foto.png',
  mimetype: 'image/png',
  bytes: 3,
}

function setup(over: Partial<BotToolDeps> = {}) {
  const sent: unknown[] = []
  const kept: unknown[] = []
  const deps = {
    ready: () => true,
    numbers: { get: async () => number },
    inbox: () => ({
      keepSent: async (_bot: string, _contact: string, reply: unknown) => {
        kept.push(reply)

        return true
      },
    }),
    target: async () => ({
      contactId: 'c1',
      chat: 'k',
      chatKey: 'k',
      group: false,
      marked: true,
      lastIn: null,
    }),
    reserve: async () => ({ ok: true }),
    forget: async () => undefined,
    send: async (params: unknown) => {
      sent.push(params)

      return { id: 'W1' }
    },
    file: async (_number: WhatsappNumber, fileId: string) => {
      if (fileId !== 'f1') throw new Refused('No such file in your storage.')

      return photo
    },
    stage: async () => ({ token: 't1', drop: async () => undefined }),
    ...over,
  } as unknown as BotToolDeps
  const call = async (args: Record<string, unknown>) => {
    const module = await whatsappToolModule(deps, ctx)
    const result = (await module.handlers(ctx).whatsapp_reply!({
      label: 'WhatsApp',
      contactId: 'c1',
      ...args,
    })) as { isError?: boolean; content: { text: string }[] }
    const text = result.content[0]?.text ?? ''

    return result.isError ? text : (JSON.parse(text) as { status: string }).status
  }

  return { deps, call, sent, kept }
}

describe('a file in a WhatsApp reply (MEP-1803)', () => {
  test('goes with its caption or alone, and is kept as media', async () => {
    const { call, sent, kept } = setup()

    expect(await call({ fileId: 'f1', text: 'olha' })).toBe('sent')
    expect(await call({ fileId: 'f1' })).toBe('sent')
    expect(sent).toMatchObject([
      { chatKey: 'k', generation: 4, text: 'olha', file: { ...photo, token: 't1' } },
      { text: '', file: photo },
    ])
    expect(kept[0]).toMatchObject({ id: 'W1', text: 'olha', media: { type: 'image', seconds: 0 } })
  })

  test('nothing to send, a file not there and a captioned audio are refused', async () => {
    const { call, sent } = setup()

    expect(await call({})).toContain('Pass text, fileId or both')
    expect(await call({ fileId: 'other' })).toContain('No such file')
    const audio = setup({ file: async () => ({ ...photo, type: 'audio' }) })

    expect(await audio.call({ fileId: 'f1', text: 'oi' })).toContain('no caption')
    expect([...sent, ...audio.sent]).toEqual([])
  })

  test('the owner’s choices hold for a file too', async () => {
    const view = { ...number, settings: { ...number.settings, power: 'view' } } as WhatsappNumber
    const { call, sent } = setup({ numbers: { get: async () => view } })

    expect(await call({ fileId: 'f1' })).toContain('view only')
    expect(sent).toEqual([])
  })

  test('what the owner changes while the file downloads still holds', async () => {
    const settings = (over: object) =>
      ({ ...number, settings: { ...number.settings, ...over } }) as WhatsappNumber
    const changes: WhatsappNumber[] = [
      settings({ power: 'view' }),
      settings({ sendMode: 'ask' }),
      { ...number, replyTo: [] },
      { ...number, policyRev: 1 } as WhatsappNumber,
      { ...number, generation: 5 },
    ]

    for (const changed of changes) {
      let current = number
      const dropped: string[] = []
      const { call, sent, kept } = setup({
        numbers: { get: async () => current },
        stage: async () => {
          current = changed

          return {
            token: 't1',
            drop: async () => {
              dropped.push('t1')
            },
          }
        },
      })

      expect(await call({ fileId: 'f1' })).toBe('unavailable')
      expect([...sent, ...kept]).toEqual([])
      expect(dropped).toEqual(['t1'])
    }
  })

  test('a file put in the trash while it downloads, or not downloaded, is not sent', async () => {
    let trashed = false
    const dropped: string[] = []
    const { call, sent } = setup({
      file: async () => {
        if (trashed) throw new Refused('No such file in your storage.')

        return photo
      },
      stage: async () => {
        trashed = true

        return {
          token: 't1',
          drop: async () => {
            dropped.push('t1')
          },
        }
      },
    })

    expect(await call({ fileId: 'f1' })).toContain('No such file')
    expect(dropped).toEqual(['t1'])
    const failed = setup({ stage: () => Promise.reject(new Error('download_failed')) })

    expect(await failed.call({ fileId: 'f1' })).toBe('unavailable')
    expect([...sent, ...failed.sent, ...failed.kept]).toEqual([])
  })

  test('a file that never left is not reported as maybe delivered', async () => {
    for (const code of ['host_offline', 'download_failed', 'busy', 'cancelled', 'media_gone']) {
      const { call, kept } = setup({
        send: async () => {
          throw Object.assign(new Error('no'), { code })
        },
      })

      expect(await call({ fileId: 'f1' })).toBe('unavailable')
      expect(kept).toEqual([])
    }
  })

  test('where WhatsApp sends text only, the tool offers no file', async () => {
    const { deps, call, sent } = setup({ file: undefined })
    const { definitions } = await whatsappToolModule(deps, ctx)

    expect(JSON.stringify(definitions)).not.toContain('fileId')
    expect(await call({ text: 'oi', fileId: 'f1' })).toContain('fileId')
    expect(sent).toEqual([])
    expect(JSON.stringify((await whatsappToolModule(setup().deps, ctx)).definitions)).toContain(
      'fileId',
    )
  })

  test('only what WhatsApp plays or previews goes as such', () => {
    expect(whatsappKind('image/PNG')).toEqual({ type: 'image', mimetype: 'image/png' })
    expect(whatsappKind('audio/ogg; codecs=opus')).toEqual({ type: 'audio', mimetype: 'audio/ogg' })
    expect(whatsappKind('image/svg+xml').type).toBe('document')
    expect(whatsappKind('what is this')).toEqual({
      type: 'document',
      mimetype: 'application/octet-stream',
    })
  })
})
