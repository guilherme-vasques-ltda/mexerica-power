// The chat says once why a command did not run. Against a real MongoDB.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { tellTerminalClosed } from './shared-terminal-notice'

const BOT = `${new ObjectId().toHexString()}-bot`
const CHAT = `${BOT}-chat`

describe.skipIf(!process.env.TEST_MONGODB_URI)('a command the shared computer refuses', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertOne({ sessionId: BOT, userId: 'bia', kind: 'bot' } as never)
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: BOT })
    await agentMessages().deleteMany({ sessionId: CHAT })
    await closeDb()
  })

  test('is explained once until someone writes again', async () => {
    const posts: string[] = []
    let index = 0
    const write = (sender: string, text: string) =>
      agentMessages().insertOne({
        sessionId: CHAT,
        messageId: new ObjectId().toHexString(),
        index: index++,
        role: 'assistant',
        parts: [{ type: 'text', text }],
        metadata: { sender: { id: sender } },
      } as never)
    const tell = () =>
      tellTerminalClosed(BOT, [CHAT], 'Not run: "shared".', async (chat, bot, text) => {
        posts.push(chat)

        return write(bot.sessionId, text)
      })

    await tell()
    await tell()
    expect(posts).toEqual([CHAT])
    await write('bia', 'again')
    await tell()
    expect(posts).toEqual([CHAT, CHAT])
  })

  test('a chat that cannot be told never stops the refusal', async () => {
    const down = () => Promise.reject(new Error('down'))

    expect(await tellTerminalClosed(BOT, [`${CHAT}-new`], 'x', down)).toBeUndefined()
  })
})
