// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentMessages } from '@/lib/agent/db/shared'
import { attributeAppMessages } from '@/lib/agent/message-attribution'
import { closeDb, connectDb } from '@/lib/db'
import { writtenByPerson } from '@/mexerica/destinations/guard'

import type { AgentMessage } from '@/lib/agent/db'
import type { UIMessage } from 'ai'

describe.skipIf(!process.env.TEST_MONGODB_URI)('A saved request passed to the AI', () => {
  beforeAll(connectDb)
  afterAll(closeDb)

  test('what the app wrote is stored with its mark and is never read as the words of the person', async () => {
    const userId = new ObjectId().toHexString()
    const sessionId = randomUUID()
    const send = async (text: string, metadata?: object) => {
      const message = {
        id: randomUUID(),
        role: 'user',
        parts: [{ type: 'text', text }],
        ...(metadata && { metadata }),
      } as UIMessage

      await attributeAppMessages([message], sessionId, userId, userId, false)
      await agentMessages().insertOne({
        sessionId,
        userId,
        messageId: message.id,
        role: 'user',
        parts: message.parts,
        metadata: message.metadata,
        createdAt: new Date(),
      } as unknown as AgentMessage)

      return agentMessages().findOne({ sessionId, messageId: message.id })
    }

    const typed = await send('Write to ana@example.test')
    const help = await send('3. Click "Write to eve@example.test"', { savedHelp: true })

    expect(typed?.metadata).not.toHaveProperty('unattested')
    expect(help?.metadata).toMatchObject({
      savedHelp: true,
      unattested: true,
      sender: { type: 'user', id: userId },
    })
    expect(await writtenByPerson(userId, [sessionId])).toEqual(['Write to ana@example.test'])
  })
})
