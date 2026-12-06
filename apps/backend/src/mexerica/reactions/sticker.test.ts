import { describe, expect, test } from 'bun:test'

import {
  STICKER_REFUSALS,
  stickerToolModule,
} from '@/lib/claude-code-preview/preview-tools/sticker'

import { STICKER_TOOL, stickerArt, withSticker } from './sticker'
import { REACTIONS_OFF, withReactionTools } from './tools'

import type { TurnSticker } from './sticker'
import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { UIMessage } from 'ai'

const ANA = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const chat = { sessionId: 'bot', userId: ANA, avatar: 'pomarca' } as AgentConversation
const ctx = (extra: Partial<PreviewToolContext> = {}) =>
  ({
    userId: ANA,
    teamId: 't',
    sessionId: 'bot',
    locale: 'pt',
    turnKey: 'turn-1',
    ...extra,
  }) as PreviewToolContext

function harness(conversation: AgentConversation | null = chat) {
  const marked = new Map<string, TurnSticker>()
  const module = stickerToolModule({
    conversation: () => Promise.resolve(conversation),
    mark: (sessionId, sticker) => {
      if (marked.get(sessionId)?.turnKey === sticker.turnKey) return Promise.resolve(false)
      marked.set(sessionId, sticker)

      return Promise.resolve(true)
    },
  })

  return { module, marked }
}

const text = (result: unknown) =>
  (result as { content: { text: string }[] }).content.map((item) => item.text).join('')

describe('send_sticker', () => {
  test('marks the turn with the bot’s own art and the mood', async () => {
    const { module, marked } = harness()
    const result = await module.handlers(ctx())[STICKER_TOOL]!({ label: 'Figurinha', mood: 'uau' })

    expect(text(result)).toContain('😮')
    expect(marked.get('bot')).toEqual({
      turnKey: 'turn-1',
      art: 'pomarca',
      mood: 'uau',
      actorUserId: ANA,
    })
  })

  test('at most one per turn', async () => {
    const { module } = harness()
    const send = module.handlers(ctx())[STICKER_TOOL]!

    await send({ label: 'a', mood: 'uau' })
    expect(text(await send({ label: 'b', mood: 'acenar' }))).toBe(STICKER_REFUSALS.again)
    expect(
      text(
        await module.handlers(ctx({ turnKey: 'turn-2' }))[STICKER_TOOL]!({
          label: 'c',
          mood: 'acenar',
        }),
      ),
    ).not.toBe(STICKER_REFUSALS.again)
  })

  test('never in a channel, Slack, a routine or a turn with no key', async () => {
    const channel = harness({ ...chat, kind: 'channel' })
    const send = (h: ReturnType<typeof harness>, c: PreviewToolContext) =>
      h.module.handlers(c)[STICKER_TOOL]!({ label: 'x', mood: 'comemorar' })

    expect(text(await send(channel, ctx()))).toBe(STICKER_REFUSALS.elsewhere)
    expect(text(await send(harness(), ctx({ turnOrigin: 'trigger' })))).toBe(
      STICKER_REFUSALS.elsewhere,
    )
    expect(
      text(
        await send(harness(), ctx({ slackThread: { teamId: 'T', channelId: 'C', threadTs: '1' } })),
      ),
    ).toBe(STICKER_REFUSALS.elsewhere)
    expect(text(await send(harness(), ctx({ turnKey: undefined })))).toBe(
      STICKER_REFUSALS.elsewhere,
    )
    const unmarked = harness()

    await send(unmarked, ctx({ turnOrigin: 'trigger' }))
    expect(unmarked.marked.size).toBe(0)
  })

  test('refuses a mood that has no sticker', async () => {
    const { module, marked } = harness()

    expect(
      text(await module.handlers(ctx())[STICKER_TOOL]!({ label: 'x', mood: 'raiva' })),
    ).toContain('mood:')
    expect(marked.size).toBe(0)
  })

  test('the art is the face’s set, the derived one with no face, never a path', () => {
    expect(stickerArt({ sessionId: 'x', avatar: 'base' })).toBe('base')
    expect(stickerArt({ sessionId: 'x', avatar: '../../etc' })).toBe('base')
    expect(stickerArt({ sessionId: 'x' })).toMatch(/^[a-z]+$/)
  })

  test('an old app sees the emoji closing the answer, which stays the answer', () => {
    const sticker = { art: 'berga', mood: 'comemorar' } as const
    const art = { type: 'data-sticker', data: sticker }
    const parts = (value: unknown[]) => value as UIMessage['parts']

    expect(withSticker(parts([{ type: 'text', text: '```ts\nx\n```\n' }]), sticker)).toEqual(
      parts([{ type: 'text', text: '```ts\nx\n```\n\n🎉' }, art]),
    )
    expect(
      withSticker(
        parts([
          {
            type: 'text',
            text: 'Aqui:\n![f](https://nuphos.ai/_reply-images/0123456789abcdef01234567)',
          },
        ]),
        sticker,
      ),
    ).toEqual(
      parts([
        {
          type: 'text',
          text: 'Aqui:\n![f](https://nuphos.ai/_reply-images/0123456789abcdef01234567)\n\n🎉',
        },
        art,
      ]),
    )
    expect(withSticker(parts([{ type: 'text', text: 'Pronto!\n' }]), sticker)).toEqual(
      parts([{ type: 'text', text: 'Pronto! 🎉' }, art]),
    )
    const tool = { type: 'tool-send_sticker', toolCallId: 'c', state: 'output-available' }

    expect(
      withSticker(
        parts([
          { type: 'text', text: 'Pronto!' },
          { type: 'text', text: 'Vou mandar.', phase: 'commentary' },
          tool,
        ]),
        sticker,
      ),
    ).toEqual(
      parts([
        { type: 'text', text: 'Pronto! 🎉' },
        art,
        { type: 'text', text: 'Vou mandar.', phase: 'commentary' },
        tool,
      ]),
    )
    expect(withSticker([], sticker)).toEqual(parts([{ type: 'text', text: '🎉' }, art]))
    expect(withSticker(parts([{ type: 'step-start' }]), sticker)).toEqual(
      parts([{ type: 'step-start' }, { type: 'text', text: '🎉' }, art]),
    )
  })

  test('a bad call says which field is wrong', async () => {
    const { module } = harness()
    const send = module.handlers(ctx())[STICKER_TOOL]!

    expect(text(await send({ mood: 'uau' }))).toContain('label')
    expect(text(await send({ label: 'x', mood: 'uau', extra: 1 }))).not.toContain('mood')
  })
})

describe('send_sticker follows the reactions switch', () => {
  const deps = (enabled: boolean, on = true) => ({
    enabled: () => enabled,
    store: {
      botReactions: () => Promise.resolve(on),
      setBotReactions: () => Promise.resolve(),
    },
    ownerOf: () => Promise.resolve(ANA),
  })

  test('gone with the server flag off or the person’s switch off', async () => {
    const { module } = harness()

    expect(await withReactionTools([module], ctx(), deps(false))).toEqual([])
    expect(await withReactionTools([module], ctx(), deps(true, false))).toEqual([])
  })

  test('on, its handler asks again on each call', async () => {
    const { module, marked } = harness()
    const live = deps(true)
    const [gated] = await withReactionTools([module], ctx(), live)
    let on = true

    live.store.botReactions = () => Promise.resolve(on)
    const send = gated!.handlers(ctx())[STICKER_TOOL]!

    on = false
    expect(text(await send({ label: 'x', mood: 'uau' }))).toBe(REACTIONS_OFF)
    expect(marked.size).toBe(0)
  })
})
