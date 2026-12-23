import { afterAll, beforeAll, expect, test } from 'bun:test'
import { randomBytes, randomUUID } from 'node:crypto'

import { closeInputRequest } from '@/lib/agent/db/closed-input-requests'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import type { InputRequest } from '@/lib/agent/db/pending-decision'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const teamId = randomBytes(12).toString('hex')
const userId = randomBytes(12).toString('hex')

beforeAll(async () => {
  if (mongoEnabled) await connectDb()
})

afterAll(async () => {
  if (!mongoEnabled) return
  await agentConversations().deleteMany({ teamId })
  await closeDb()
})

test.skipIf(!mongoEnabled)(
  'two answers at once close the card once, and its history names the point',
  async () => {
    const sessionId = randomUUID()
    const request = (id: string, stopPoint?: string): InputRequest => ({
      id,
      category: 'approval',
      question: 'Envio este e-mail?',
      status: 'open',
      askedAt: new Date(),
      ...(stopPoint ? { stopPoint } : {}),
    })

    await agentConversations().insertOne({
      sessionId,
      teamId,
      userId,
      title: 'Resumo',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      inputRequests: [request('stop', 'Enviar o e-mail'), request('plain')],
    })
    const close = (id: string) =>
      closeInputRequest({ sessionId, userId, 'inputRequests.id': id }, id, 'answered')
    const closed = await Promise.all([close('stop'), close('stop')])

    await close('plain')
    expect(closed.filter(Boolean)).toHaveLength(1)
    const row = await agentConversations().findOne({ sessionId })
    const [stop, plain] = row?.closedInputRequests ?? []

    expect(row?.closedInputRequests).toHaveLength(2)
    expect(stop).toMatchObject({ id: 'stop', stopPoint: 'Enviar o e-mail', outcome: 'answered' })
    expect(plain && 'stopPoint' in plain).toBe(false)
  },
)
