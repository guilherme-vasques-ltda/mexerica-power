// A turn whose only work is the tool calls a scenario names, made by the fixture agent.
import { randomUUID } from 'node:crypto'

import { agentLog } from './agent-log.ts'
import { until } from './processes.ts'

import type { Stack } from './stack.ts'

export type Call = [name: string, args: object]

/** One turn whose agent makes `calls` in order, on a conversation that selected `deviceId` when
 *  given; returns each tool's answer as the agent logged it. */
export async function callTools(
  stack: Stack,
  calls: Call[],
  deviceId?: string,
): Promise<unknown[]> {
  const lines = calls.map(
    ([name, args]) => `E2E_CALL ${name} ${JSON.stringify({ label: 'Call it', ...args })}`,
  )
  const text = `Call them\n${lines.join('\n')}\nE2E_DELIVERY:${randomUUID()}`
  const from = agentLog(stack).length
  let answers: unknown[] = []

  void fetch(`${stack.apiUrl}/agent/chat`, {
    method: 'POST',
    headers: { authorization: `Bearer ${stack.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      id: randomUUID(),
      teamId: stack.teamId,
      permissionMode: 'bypass',
      ...(deviceId ? { credentialAccess: { deviceIds: [deviceId] } } : {}),
      messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text }] }],
    }),
  })
    .then(async (response) => response.text())
    .catch(() => undefined)
  await until('every call to answer', async () => {
    answers = agentLog(stack)
      .slice(from)
      .filter((item) => item.event === 'called' && calls.some(([name]) => name === item.name))
      .map((item) => item.result)

    return answers.length === calls.length
  })

  return answers
}
