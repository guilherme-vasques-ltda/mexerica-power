// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { BOT, CHAT, TURN, RUN, VIEWER, botPost, chat, notice, source } from './plan.fixture'
import { stampBotReply } from './reply-link'

import type { Options } from './plan.fixture'
import type { ChatRef } from './source'
import type { AgentMessage } from '@/lib/agent/db/shared'

const ctx = { sessionId: BOT, turnKey: TURN, callerTurnKey: TURN }

async function write(
  fields: {
    ctx?: Partial<typeof ctx>
    channel?: ChatRef
    postId?: string
    tail?: AgentMessage[]
    options?: Options
  } = {},
) {
  const world = source(fields.tail ?? [notice()], { posts: [botPost()], ...fields.options })
  const stamped = await stampBotReply(
    {
      ctx: { ...ctx, ...fields.ctx },
      channel: fields.channel ?? chat(),
      postId: fields.postId ?? 'bot-post-1',
    },
    world.fake,
  )

  return { stamped, post: world.posts[0] }
}

describe('stamping the Bot’s reply with the verified turn that wrote it', () => {
  test('records the Bot, the verified turn key and the messages that opened the turn', async () => {
    const { stamped, post } = await write()

    expect(stamped).toBe(true)
    expect(post?.botReplyTurn).toEqual({
      botSessionId: BOT,
      turnKey: TURN,
      openingIds: ['notice-1'],
    })
  })

  test('without the token’s turn key, or with one the server no longer holds, records nothing', async () => {
    for (const fields of [
      { callerTurnKey: undefined },
      { turnKey: undefined },
      { turnKey: 'turn-2' },
      { callerTurnKey: 'turn-0' },
    ]) {
      const { stamped, post } = await write({ ctx: fields })

      expect(stamped).toBe(false)
      expect(post?.botReplyTurn).toBeUndefined()
    }
  })

  test('a post from another session, as a Task writing in the Bot’s name, records nothing', async () => {
    expect((await write({ ctx: { sessionId: 'task-1' } })).stamped).toBe(false)
  })

  test('a post out of the turn records nothing: no run, another owner’s run, other chats too', async () => {
    for (const options of [
      { runs: [null] },
      { runs: [{ streamId: 's1', actorUserId: 'user-bia' }] },
      { channels: [[CHAT, 'other-chat']] },
      { channels: [[]] },
      { channels: [null] },
    ])
      expect((await write({ options })).stamped).toBe(false)
  })

  test('a turn opened by anything but this chat’s notice, or already answered, records nothing', async () => {
    const typed = { ...notice({}, 'typed'), metadata: undefined } as unknown as AgentMessage
    const answered = { ...notice({}, 'a'), role: 'assistant' } as unknown as AgentMessage

    expect((await write({ tail: [typed] })).stamped).toBe(false)
    expect((await write({ tail: [notice(), typed] })).stamped).toBe(false)
    expect((await write({ tail: [notice(), answered] })).stamped).toBe(false)
  })

  test('a chat that is not the owner’s private one records nothing', async () => {
    for (const channel of [
      chat({ group: true }),
      chat({ external: 'slack' }),
      chat({ userId: 'user-bia' }),
      chat({ agentSessionIds: [BOT, 'bot-2'] }),
    ])
      expect((await write({ channel, options: { chats: [channel] } })).stamped).toBe(false)
    expect(RUN.actorUserId).toBe(VIEWER)
  })

  test('only the Bot’s own post is stamped, and once', async () => {
    const own = source([notice()], { posts: [botPost('mine'), botPost('theirs')] })
    const other = own.posts[1]!

    other.metadata = {
      ...(other.metadata as object),
      sender: { type: 'user', id: VIEWER },
    } as never
    const run = (postId: string) => stampBotReply({ ctx, channel: chat(), postId }, own.fake)

    expect(await run('theirs')).toBe(false)
    expect(await run('missing')).toBe(false)
    expect(await run('mine')).toBe(true)
    expect(await run('mine')).toBe(false)
  })

  test('a store that fails leaves the post out of any plan without breaking the write', async () => {
    const world = source([notice()], { posts: [botPost()] })
    const failing = {
      ...world.fake,
      stamp: () => Promise.reject(new Error('store down')),
    }

    await expect(
      stampBotReply({ ctx, channel: chat(), postId: 'bot-post-1' }, failing),
    ).rejects.toThrow('store down')
  })
})
