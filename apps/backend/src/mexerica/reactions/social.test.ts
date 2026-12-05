import { describe, expect, test } from 'bun:test'

import { GREETING_WINDOW_MS, reactInsteadOfTurn, socialReaction } from './social'

import type { ReactionPreferenceStore } from './preference-store'
import type { SocialDeps, SocialTurn } from './social'
import type { UIMessage } from 'ai'

const OWNER = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const GUEST = 'bbbbbbbbbbbbbbbbbbbbbbbb'

describe('which notes are only social', () => {
  test.each([
    ['valeu', '🙏'],
    ['Valeu!!', '🙏'],
    ['muito obrigada', '🙏'],
    ['Thank you.', '🙏'],
    ['ok', '👍'],
    ['Beleza, valeu', '🙏'],
    ['tá bom', '👍'],
    ['👍', '👍'],
    ['Parabéns!', '🎉'],
    ['ok parabéns', '🎉'],
    ['oi', '👋'],
    ['Bom dia!', '☀️'],
    ['boa noite', '🌙'],
    ['buenos días', '☀️'],
  ])('%s → %s', (text, emoji) => {
    expect(socialReaction(text)?.emoji).toBe(emoji)
  })

  test.each([
    'ok?',
    'valeu, agora corrige o teste',
    'ok faz o deploy',
    'bom dia, pode rodar o build',
    'obrigado pelo PR, mas falta o changelog',
    'okay '.repeat(10),
    '',
  ])('not social: %s', (text) => {
    expect(socialReaction(text)).toBeNull()
  })
})

function store(prefs: Record<string, boolean> = {}): ReactionPreferenceStore {
  return {
    botReactions: (userId) => Promise.resolve(prefs[userId] !== false),
    setBotReactions: () => Promise.resolve(),
  }
}

const note = (text: string, extra: Partial<UIMessage> = {}): UIMessage => ({
  id: 'm9',
  role: 'user',
  parts: [{ type: 'text', text }],
  ...extra,
})

const turn = (text: string, extra: Partial<SocialTurn> = {}): SocialTurn => ({
  sessionId: 'bot',
  userId: OWNER,
  humanTurn: true,
  messages: [note(text)],
  ...extra,
})

function setup(
  over: Partial<Omit<SocialDeps, 'enabled'>> & {
    prefs?: Record<string, boolean>
    enabled?: boolean
  } = {},
) {
  const { prefs, enabled, ...rest } = over
  const reactions: unknown[] = []
  const deps: SocialDeps = {
    enabled: () => enabled ?? true,
    store: store(prefs),
    conversation: () =>
      Promise.resolve({
        sessionId: 'bot',
        userId: OWNER,
        title: 'Berga',
        kind: undefined,
      } as never),
    lastReply: () => Promise.resolve({ parts: [{ type: 'text', text: 'Pronto, publiquei.' }] }),
    greetedSince: () => Promise.resolve(false),
    react: (args) => {
      reactions.push(args)

      return Promise.resolve({ ok: true, changed: true } as never)
    },
    now: () => new Date(Date.UTC(2026, 11, 5, 14)),
    ...rest,
  }

  return { deps, reactions }
}

describe('a social note gets a reaction, not a turn', () => {
  test('the bot reacts to the note as itself, and the turn does not run', async () => {
    const { deps, reactions } = setup()

    expect(await reactInsteadOfTurn(turn('valeu!'), deps)).toBe(true)
    expect(reactions).toEqual([
      {
        sessionId: 'bot',
        ownerUserId: OWNER,
        messageId: 'm9',
        emoji: '🙏',
        actor: { type: 'agent', id: 'bot', name: 'Berga' },
        action: 'add',
      },
    ])
  })

  test('anything more than a social note is a turn', async () => {
    const { deps, reactions } = setup()

    expect(await reactInsteadOfTurn(turn('valeu, agora roda os testes'), deps)).toBe(false)
    expect(
      await reactInsteadOfTurn(
        turn('ok', {
          messages: [
            note('ok', { parts: [{ type: 'text', text: 'ok' }, { type: 'file' }] } as never),
          ],
        }),
        deps,
      ),
    ).toBe(false)
    expect(reactions).toEqual([])
  })

  test('an ok after the bot’s question, or on an open decision card, is an answer', async () => {
    const asked = setup({
      lastReply: () => Promise.resolve({ parts: [{ type: 'text', text: 'Posso publicar?' }] }),
    })
    const card = setup({
      conversation: () =>
        Promise.resolve({
          sessionId: 'bot',
          userId: OWNER,
          inputRequests: [{ id: 'q', status: 'open' }],
        } as never),
    })

    expect(await reactInsteadOfTurn(turn('ok'), asked.deps)).toBe(false)
    expect(await reactInsteadOfTurn(turn('ok'), card.deps)).toBe(false)
    expect([...asked.reactions, ...card.reactions]).toEqual([])
  })

  test('the conversation’s first message is a turn', async () => {
    const { deps } = setup({ lastReply: () => Promise.resolve(null) })

    expect(await reactInsteadOfTurn(turn('oi'), deps)).toBe(false)
  })

  test('a resumed, queued, card-answering, Slack, channel or bot turn is a turn', async () => {
    const { deps, reactions } = setup()

    for (const extra of [
      { resume: {} },
      { decisionReplyTo: 'q' },
      { slackThread: {} },
      { channelTurn: true },
      { queued: {}, direct: false },
      { humanTurn: false },
    ])
      expect(await reactInsteadOfTurn(turn('valeu', extra), deps)).toBe(false)
    expect(await reactInsteadOfTurn(turn('valeu', { queued: {}, direct: true }), deps)).toBe(true)
    expect(reactions).toHaveLength(1)
  })

  test('a channel is a turn', async () => {
    const { deps } = setup({
      conversation: () =>
        Promise.resolve({ sessionId: 'bot', userId: OWNER, kind: 'channel' } as never),
    })

    expect(await reactInsteadOfTurn(turn('valeu'), deps)).toBe(false)
  })

  test('off on the server, or turned off by the bot’s owner or by the person, is a turn', async () => {
    expect(await reactInsteadOfTurn(turn('valeu'), setup({ enabled: false }).deps)).toBe(false)
    expect(
      await reactInsteadOfTurn(
        turn('valeu', { actorUserId: GUEST }),
        setup({ prefs: { [OWNER]: false } }).deps,
      ),
    ).toBe(false)
    expect(
      await reactInsteadOfTurn(
        turn('valeu', { actorUserId: GUEST }),
        setup({ prefs: { [GUEST]: false } }).deps,
      ),
    ).toBe(false)
  })

  test('a greeting reacts once per person and conversation in 12 hours', async () => {
    const asked: unknown[] = []
    const greeted = setup({
      greetedSince: (_turn, actor, since) => {
        asked.push([actor, since])

        return Promise.resolve(true)
      },
    })

    expect(await reactInsteadOfTurn(turn('bom dia', { actorUserId: GUEST }), greeted.deps)).toBe(
      false,
    )
    expect(asked).toEqual([[GUEST, new Date(Date.UTC(2026, 11, 5, 14) - GREETING_WINDOW_MS)]])
    expect(await reactInsteadOfTurn(turn('valeu'), greeted.deps)).toBe(true)
    expect(await reactInsteadOfTurn(turn('bom dia'), setup().deps)).toBe(true)
  })

  test('a reaction the message refuses is a turn', async () => {
    const { deps } = setup({
      react: () => Promise.resolve({ ok: false, reason: 'not_found' } as never),
    })

    expect(await reactInsteadOfTurn(turn('valeu'), deps)).toBe(false)
  })
})
