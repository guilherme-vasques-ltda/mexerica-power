// A teammate's Task shared with the signed-in person, on a computer of the teammate's.
import { randomUUID } from 'node:crypto'

import { inDatabase } from './database.ts'
import { rest } from './leave-helpers.ts'

import type { Stack } from './stack.ts'

/** Puts the Task on the teammate's computer. The suite's agent is not theirs, so it is written. */
export function onLaptop(stack: Stack, sessionId: string, ownerId: string, deviceId: string) {
  inDatabase(
    stack.mongoUri,
    `await db.collection('agent_conversations').updateOne({ sessionId: process.argv[2] },
      { $set: { runtimeId: process.argv[3], runtimeLabel: 'Claude Code' } })`,
    sessionId,
    `local_${ownerId}_${deviceId}`,
  )
}

// A message, by default the signed-in person's. Taken before any computer runs it; offline, it waits.
export async function say(
  stack: Stack,
  sessionId: string,
  ownerToken: string,
  text: string,
  {
    as = stack.token,
    id = randomUUID(),
    mentions,
  }: { as?: string; id?: string; mentions?: string[] } = {},
) {
  const { messages } = await rest(stack, ownerToken)<{ messages: unknown[] }>(
    'GET',
    `/agent/conversations/${sessionId}?teamId=${stack.teamId}`,
  )
  const response = await fetch(`${stack.apiUrl}/agent/chat`, {
    method: 'POST',
    headers: { authorization: `Bearer ${as}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      id: sessionId,
      teamId: stack.teamId,
      messages: [
        {
          id,
          role: 'user',
          parts: [{ type: 'text', text }],
          ...(mentions ? { metadata: { mentions } } : {}),
        },
      ],
      streamId: randomUUID(),
      baseIndex: messages.length,
    }),
    signal: AbortSignal.timeout(30_000),
  })

  await response.body?.cancel()

  return response.status
}

/** The teammate's Task, on its runtime, as the app imports a local session. */
export async function sharedTask(stack: Stack, ownerToken: string, title: string) {
  const sessionId = randomUUID()

  await rest(stack, ownerToken)('PUT', `/agent/conversations/${sessionId}/transcript`, {
    teamId: stack.teamId,
    title,
    agentRuntime: 'claude-code',
    import: true,
    messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text: title }] }],
  })

  return sessionId
}

export const invite = (stack: Stack, ownerToken: string, sessionId: string, userId: string) =>
  rest(stack, ownerToken)('POST', `/agent/conversations/${sessionId}/participants`, {
    teamId: stack.teamId,
    userIds: [userId],
  })

/** The signed-in person's id. */
export async function myId(stack: Stack): Promise<string> {
  const me = await rest(stack, stack.token)<{ id?: string; user?: { id: string } }>(
    'GET',
    '/auth/me',
  )

  return me.user?.id ?? me.id ?? ''
}
