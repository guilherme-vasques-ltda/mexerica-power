// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { botChatPlan } from './plan'
import {
  BOT,
  CHAT,
  TODOS,
  TURN,
  VIEWER,
  answer,
  botPost,
  chat,
  noticeMetadata,
  notice,
  reportedPlan,
  source,
  steer,
} from './plan.fixture'
import { stampBotReply } from './reply-link'

import type { Options } from './plan.fixture'
import type { ReplyLink } from './source'
import type { AgentMessage } from '@/lib/agent/db/shared'

const link = (fields: Partial<ReplyLink> = {}): ReplyLink => ({
  botSessionId: BOT,
  turnKey: TURN,
  openingIds: ['notice-1'],
  ...fields,
})
const stamped = (id = 'bot-post-1', fields: Partial<ReplyLink> = {}) =>
  botPost(id, { botReplyTurn: link(fields) })
const endedTurn = () => [notice(), answer()]
const read = (tail: AgentMessage[] = endedTurn(), options: Options = {}) =>
  botChatPlan(chat(), VIEWER, source(tail, { runs: [null], posts: [stamped()], ...options }).fake)

describe('the checklist of an ended turn goes under the one reply the server stamped', () => {
  test('gives the masked steps and that post, and nothing else', async () => {
    const plan = await read()

    expect(plan).toEqual({ state: 'ended', items: TODOS, after: 'bot-post-1' })
    expect(Object.keys(plan ?? {}).sort((a, b) => a.localeCompare(b))).toEqual([
      'after',
      'items',
      'state',
    ])
  })

  test('is what the real writer stamped while the turn ran, read once it ended', async () => {
    const posts = [botPost()]
    const running = source([notice()], { posts })
    const ctx = { sessionId: BOT, turnKey: TURN, callerTurnKey: TURN }

    expect(await stampBotReply({ ctx, channel: chat(), postId: 'bot-post-1' }, running.fake)).toBe(
      true,
    )
    expect(posts[0]?.botReplyTurn).toEqual(link())
    expect(await read(endedTurn(), { posts })).toEqual({
      state: 'ended',
      items: TODOS,
      after: 'bot-post-1',
    })
  })

  test('a reply nobody stamped, as in every older history, gives nothing', async () => {
    expect(await read(endedTurn(), { posts: [botPost()] })).toBeNull()
    expect(await read(endedTurn(), { posts: [] })).toBeNull()
  })

  test('a reply stamped for another turn, chat or Bot gives nothing', async () => {
    expect(
      await read(endedTurn(), { posts: [stamped('p', { openingIds: ['notice-0'] })] }),
    ).toBeNull()
    expect(await read(endedTurn(), { posts: [stamped('p', { botSessionId: 'bot-2' })] })).toBeNull()
    expect(
      await read(endedTurn(), {
        posts: [botPost('p', { botReplyTurn: link(), sessionId: 'other' })],
      }),
    ).toBeNull()
  })

  test('more than one reply for the turn, or one per attempt of it, gives nothing', async () => {
    expect(await read(endedTurn(), { posts: [stamped('p1'), stamped('p2')] })).toBeNull()
    expect(
      await read(endedTurn(), { posts: [stamped('p1'), stamped('p2', { turnKey: 'turn-2' })] }),
    ).toBeNull()
  })

  test('a post that is not the Bot’s own gives nothing', async () => {
    const forged = (metadata: Record<string, unknown>) =>
      botPost('p', {
        botReplyTurn: link(),
        metadata: { ...(botPost().metadata as object), ...metadata },
      })
    const sender = { type: 'user', id: VIEWER, displayName: 'Ana' }

    for (const metadata of [
      { sender },
      { sender: { type: 'agent', id: 'bot-2', displayName: 'Bia' } },
      { source: 'nuphos' },
      { sourceSessionId: 'task-1' },
      { cliTokenId: 'token-1' },
    ])
      expect(await read(endedTurn(), { posts: [forged(metadata)] })).toBeNull()
  })

  test('a turn still running, continued on its own or without a plan gives nothing', async () => {
    expect(await read(endedTurn(), { runs: [{ streamId: 's9', actorUserId: VIEWER }] })).toBeNull()
    expect(
      await read([notice(), answer([reportedPlan()], { turnOrigin: 'autonomous' })]),
    ).toBeNull()
    expect(await read([notice(), answer([])])).toBeNull()
    expect(await read([notice(), answer([reportedPlan([])])])).toBeNull()
    expect(await read([notice()])).toBeNull()
  })

  test('a turn the viewer’s own notice did not open, or something else steered, gives nothing', async () => {
    const typed = { ...notice({}, 'typed'), metadata: undefined } as unknown as AgentMessage
    const steered = (metadata: unknown) => [
      notice(),
      answer([
        { type: 'data-steering', data: { id: 's', text: 'Outro pedido', metadata } },
        reportedPlan(),
      ]),
    ]

    expect(
      await read([typed, answer()], { posts: [stamped('p', { openingIds: ['typed'] })] }),
    ).toBeNull()
    expect(await read(steered(undefined))).toBeNull()
    expect(await read(steered(noticeMetadata({ channel: 'other-chat' })))).toBeNull()
    expect(await read(steered(noticeMetadata()))).toEqual({
      state: 'ended',
      items: TODOS,
      after: 'bot-post-1',
    })
    expect(steer).toBeDefined()
  })

  test('only the last turn counts: an older stamped reply gives nothing', async () => {
    const newer = [notice({}, 'notice-2'), answer([reportedPlan()], { messageId: 'answer-2' })]

    expect(await read([notice(), answer(), ...newer])).toBeNull()
  })

  test('a chat revoked or changed between the two proofs gives nothing', async () => {
    expect(await read(endedTurn(), { chats: [chat(), null] })).toBeNull()
    expect(await read(endedTurn(), { chats: [chat(), chat({ group: true })] })).toBeNull()
    expect(await read(endedTurn(), { chats: [chat(), chat({ userId: 'user-bia' })] })).toBeNull()
  })

  test('a chat that is not the viewer’s own private one gives nothing', async () => {
    expect(await read(endedTurn(), { chats: [chat({ group: true })] })).toBeNull()
    expect(await read(endedTurn(), { chats: [chat({ external: 'slack' })] })).toBeNull()
    expect(CHAT).toBe('chat-1')
  })
})
