import { describe, expect, test } from 'bun:test'

import { GREETING_WINDOW_MS, reactInsteadOfTurn, socialReaction } from './social'
import { reactInChannelInstead } from './social-channel'

import type { ReactionPreferenceStore } from './preference-store'
import type { SocialDeps, SocialTurn } from './social'
import type { ChannelPost } from './social-channel'
import type { UIMessage } from 'ai'

const OWNER = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const GUEST = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const TEAM = 'cccccccccccccccccccccccc'
const NOW = new Date(Date.UTC(2026, 11, 5, 14))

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
    'show 👌',
    'show',
    'vale',
    'ok ok ok',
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
  signedIn: true,
  humanTurn: true,
  messages: [note(text)],
  ...extra,
})

const said = (text: string, extra: object = {}) =>
  ({ role: 'assistant', parts: [{ type: 'text', text }], ...extra }) as never

type Over = Partial<Omit<SocialDeps, 'enabled'>> & {
  prefs?: Record<string, boolean>
  enabled?: boolean
}

function setup(over: Over = {}) {
  const { prefs, enabled, ...rest } = over
  const reactions: unknown[] = []
  const deps: SocialDeps = {
    enabled: () => enabled ?? true,
    store: store(prefs),
    conversation: () =>
      Promise.resolve({ sessionId: 'bot', userId: OWNER, title: 'Berga', teamId: TEAM } as never),
    previous: () => Promise.resolve(said('Pronto, publiquei.')),
    greetedSince: () => Promise.resolve(false),
    onTeam: () => Promise.resolve(true),
    react: (args) => {
      reactions.push(args)

      return Promise.resolve({ ok: true, changed: true } as never)
    },
    now: () => NOW,
    ...rest,
  }

  return { deps, reactions }
}

describe('in the bot’s own conversation, a social note gets a reaction, not a turn', () => {
  test('the bot reacts to the note as itself', async () => {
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
    const withFile = note('ok', {
      parts: [{ type: 'text', text: 'ok' }, { type: 'file' }],
    } as never)

    expect(await reactInsteadOfTurn(turn('valeu, agora roda os testes'), deps)).toBe(false)
    expect(await reactInsteadOfTurn(turn('ok', { messages: [withFile] }), deps)).toBe(false)
    expect(reactions).toEqual([])
  })

  test.each([
    'Posso publicar?',
    'Posso publicar? Aguardo sua confirmação.',
    'Aguardo sua confirmação.',
    'Shall I merge it',
    'Let me know and I will deploy.',
    'Responda OK para eu publicar.',
    'Reply ok to publish.',
    'Se estiver ok eu publico.',
  ])('an ok after the bot asked is an answer: %s', async (text) => {
    const { deps, reactions } = setup({ previous: () => Promise.resolve(said(text)) })

    expect(await reactInsteadOfTurn(turn('ok'), deps)).toBe(false)
    expect(reactions).toEqual([])
  })

  test('an open decision card makes it an answer', async () => {
    const { deps } = setup({
      conversation: () =>
        Promise.resolve({
          sessionId: 'bot',
          userId: OWNER,
          inputRequests: [{ id: 'q', status: 'open' }],
        } as never),
    })

    expect(await reactInsteadOfTurn(turn('ok'), deps)).toBe(false)
  })

  test('a note right after another of the person’s, or as the first message, is a turn', async () => {
    const after = setup({
      previous: () =>
        Promise.resolve({ role: 'user', parts: [{ type: 'text', text: 'roda o build' }] } as never),
    })
    const first = setup({ previous: () => Promise.resolve(null) })

    expect(await reactInsteadOfTurn(turn('valeu'), after.deps)).toBe(false)
    expect(await reactInsteadOfTurn(turn('oi'), first.deps)).toBe(false)
  })

  test('only a person signed in to the app, never a token or an agent run', async () => {
    const { deps, reactions } = setup()

    expect(await reactInsteadOfTurn(turn('valeu', { signedIn: false }), deps)).toBe(false)
    expect(await reactInsteadOfTurn(turn('valeu', { signedIn: undefined }), deps)).toBe(false)
    expect(reactions).toEqual([])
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

  test('a channel’s conversation goes the channel’s way', async () => {
    const { deps } = setup({
      conversation: () =>
        Promise.resolve({ sessionId: 'bot', userId: OWNER, kind: 'channel' } as never),
    })

    expect(await reactInsteadOfTurn(turn('valeu'), deps)).toBe(false)
  })

  test('off on the server, or turned off by the bot’s owner or by the person, is a turn', async () => {
    const guest = turn('valeu', { actorUserId: GUEST })

    expect(await reactInsteadOfTurn(turn('valeu'), setup({ enabled: false }).deps)).toBe(false)
    expect(await reactInsteadOfTurn(guest, setup({ prefs: { [OWNER]: false } }).deps)).toBe(false)
    expect(await reactInsteadOfTurn(guest, setup({ prefs: { [GUEST]: false } }).deps)).toBe(false)
  })

  test('a greeting reacts once per person and conversation in 12 hours', async () => {
    const asked: unknown[] = []
    const greeted = setup({
      greetedSince: (place, bot, actor, since) => {
        asked.push([place, bot.sessionId, actor, since])

        return Promise.resolve(true)
      },
    })

    expect(await reactInsteadOfTurn(turn('bom dia', { actorUserId: GUEST }), greeted.deps)).toBe(
      false,
    )
    expect(asked).toEqual([
      [
        { sessionId: 'bot', ownerUserId: OWNER },
        'bot',
        GUEST,
        new Date(NOW.getTime() - GREETING_WINDOW_MS),
      ],
    ])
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

const chat = (extra: object = {}) =>
  ({
    sessionId: 'chat',
    userId: OWNER,
    teamId: TEAM,
    kind: 'channel',
    agentSessionIds: ['bot'],
    ...extra,
  }) as never

const post = (text: string, metadata: object = {}, extra: object = {}): ChannelPost => ({
  id: 'p9',
  text,
  metadata: {
    version: 1,
    sender: { type: 'user', id: OWNER, displayName: 'Ana' },
    source: 'nuphos',
    sentAt: NOW.toISOString(),
    ...metadata,
  } as never,
  signedIn: true,
  ...extra,
})

const botPost = (text: string, id = 'bot') =>
  ({
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata: { sender: { type: 'agent', id, displayName: 'Berga' } },
  }) as never

const marks: unknown[] = []
const channelSetup = (over: Over = {}) =>
  setup({
    previous: () => Promise.resolve(botPost('Pronto, publiquei.')),
    caughtUp: () => Promise.resolve(7),
    markRead: (...args) => {
      marks.push(['read', ...args])

      return Promise.resolve({ read: {}, reminded: {} })
    },
    unmarkRead: (...args) => {
      marks.push(['unread', ...args])

      return Promise.resolve()
    },
    hasReaction: () => Promise.resolve(false),
    ...over,
  })

const bot = (extra: object) => () =>
  Promise.resolve({ sessionId: 'bot', userId: OWNER, teamId: TEAM, ...extra } as never)

describe('in a person’s one-to-one chat with a bot, the bot reacts instead of waking', () => {
  test('the bot reacts on the chat’s post, as itself, and has read it', async () => {
    marks.length = 0
    const { deps, reactions } = channelSetup()

    expect(await reactInChannelInstead(chat(), post('valeu'), deps)).toBe(true)
    expect(reactions).toEqual([
      {
        sessionId: 'chat',
        ownerUserId: OWNER,
        messageId: 'p9',
        emoji: '🙏',
        actor: { type: 'agent', id: 'bot', name: 'Berga' },
        action: 'add',
      },
    ])
    expect(marks).toEqual([['read', 'chat', 'bot', 7]])
  })

  test('the post is read before the reaction shows, and put back when it does not land', async () => {
    marks.length = 0
    const order: string[] = []
    const { deps } = channelSetup({
      react: () => {
        order.push(`react after ${marks.length} mark`)

        return Promise.resolve({ ok: false, reason: 'not_found' } as never)
      },
    })

    expect(await reactInChannelInstead(chat(), post('valeu'), deps)).toBe(false)
    expect(order).toEqual(['react after 1 mark'])
    expect(marks).toEqual([
      ['read', 'chat', 'bot', 7],
      ['unread', 'chat', 'bot', 7, { read: {}, reminded: {} }],
    ])

    marks.length = 0
    expect(await reactInChannelInstead(chat(), post('o deploy caiu'), deps)).toBe(false)
    expect(marks).toEqual([])

    marks.length = 0
    const failing = channelSetup({ react: () => Promise.reject(new Error('down')) }).deps

    await expect(reactInChannelInstead(chat(), post('valeu'), failing)).rejects.toThrow('down')
    expect(marks.map((m) => (m as string[])[0])).toEqual(['read', 'unread'])

    marks.length = 0
    const stored = channelSetup({
      react: () => Promise.reject(new Error('revision')),
      hasReaction: () => Promise.resolve(true),
    }).deps

    expect(await reactInChannelInstead(chat(), post('valeu'), stored)).toBe(true)
    expect(marks.map((m) => (m as string[])[0])).toEqual(['read'])
  })

  test('a post sent with a CLI or agent-run token wakes the bot as before', async () => {
    marks.length = 0
    const { deps, reactions } = channelSetup()

    expect(await reactInChannelInstead(chat(), post('valeu', {}, { signedIn: false }), deps)).toBe(
      false,
    )
    expect(
      await reactInChannelInstead(chat(), post('valeu', {}, { signedIn: undefined }), deps),
    ).toBe(false)
    expect(reactions).toEqual([])
    expect(marks).toEqual([])
  })

  test('a post with something unread before it wakes the bot, which reads both', async () => {
    marks.length = 0
    const { deps, reactions } = channelSetup({ caughtUp: () => Promise.resolve(null) })

    expect(await reactInChannelInstead(chat(), post('valeu'), deps)).toBe(false)
    expect(reactions).toEqual([])
    expect(marks).toEqual([])
  })

  test('a group chat, a chat with someone else in it, or an external one wakes as before', async () => {
    const { deps, reactions } = channelSetup()

    for (const extra of [
      { agentSessionIds: ['bot', 'other'] },
      { participantIds: [GUEST] },
      { group: true },
      { title: 'Lançamento' },
      { external: 'slack' },
      { kind: undefined },
      { inputRequests: [{ id: 'q', status: 'open' }] },
    ])
      expect(await reactInChannelInstead(chat(extra), post('valeu'), deps)).toBe(false)
    expect(reactions).toEqual([])
  })

  test('only the chat’s own person, typing it, with nothing quoted, mentioned or attached', async () => {
    const { deps, reactions } = channelSetup()

    for (const p of [
      post('valeu', { sender: { type: 'user', id: GUEST, displayName: 'Bia' } }),
      post('valeu', { sender: { type: 'agent', id: 'bot', displayName: 'Berga' } }),
      post('valeu', { source: 'slack' }),
      post('valeu', { replyTo: { authorName: 'Berga', text: 'Posso publicar' } }),
      post('valeu', { mentions: [{ id: GUEST, displayName: 'Bia' }] }),
      post('valeu', {}, { files: [{ type: 'file' }] }),
      post('valeu, agora publica'),
    ])
      expect(await reactInChannelInstead(chat(), p, deps)).toBe(false)
    expect(reactions).toEqual([])
  })

  test('only right after the bot’s own post, and only when it asked nothing', async () => {
    const asked = channelSetup({ previous: () => Promise.resolve(botPost('Posso publicar?')) })
    const other = channelSetup({ previous: () => Promise.resolve(botPost('Oi', 'other')) })
    const person = channelSetup({
      previous: () =>
        Promise.resolve({
          role: 'user',
          parts: [{ type: 'text', text: 'roda o build' }],
          metadata: { sender: { type: 'user', id: OWNER, displayName: 'Ana' } },
        } as never),
    })

    expect(await reactInChannelInstead(chat(), post('ok'), asked.deps)).toBe(false)
    expect(await reactInChannelInstead(chat(), post('ok'), other.deps)).toBe(false)
    expect(await reactInChannelInstead(chat(), post('ok'), person.deps)).toBe(false)
  })

  test('an archived bot, another team’s or person’s, one whose owner left, or one with an open card wakes as before', async () => {
    expect(
      await reactInChannelInstead(
        chat(),
        post('valeu'),
        channelSetup({ conversation: bot({ archivedAt: NOW }) }).deps,
      ),
    ).toBe(false)
    expect(
      await reactInChannelInstead(
        chat(),
        post('valeu'),
        channelSetup({ conversation: bot({ teamId: 'other' }) }).deps,
      ),
    ).toBe(false)
    expect(
      await reactInChannelInstead(
        chat(),
        post('valeu'),
        channelSetup({ onTeam: () => Promise.resolve(false) }).deps,
      ),
    ).toBe(false)
    expect(
      await reactInChannelInstead(
        chat(),
        post('valeu'),
        channelSetup({ conversation: bot({ userId: GUEST }) }).deps,
      ),
    ).toBe(false)
    expect(
      await reactInChannelInstead(
        chat(),
        post('ok'),
        channelSetup({ conversation: bot({ inputRequests: [{ id: 'q', status: 'open' }] }) }).deps,
      ),
    ).toBe(false)
  })

  test('off, or turned off by the bot’s owner or the person, wakes as before', async () => {
    expect(
      await reactInChannelInstead(chat(), post('valeu'), channelSetup({ enabled: false }).deps),
    ).toBe(false)
    expect(
      await reactInChannelInstead(
        chat(),
        post('valeu'),
        channelSetup({ prefs: { [OWNER]: false } }).deps,
      ),
    ).toBe(false)
  })
})
