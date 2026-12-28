// MEP-796: both backends admit held sends into the same MongoDB and Redis Sentinel queue.
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'

import { inDatabase } from './database.ts'
import {
  check,
  conversationWith,
  marker,
  startIndex,
  starts,
  whileOffline,
} from './computer-wait-steps.ts'
import { discordGatewayPreload } from './discord-stub.ts'
import { freePorts, spawn, stop, until } from './processes.ts'

import type { Stack } from './stack.ts'

const BACKEND = resolve(import.meta.dirname, '../../apps/backend')
const COUNT = 50

export async function checkComputerWaitReplicas(stack: Stack) {
  const conversation = conversationWith(stack, 'first')

  if (!conversation) throw new Error('The first-message conversation is missing')
  const { sessionId, runtimeId } = conversation
  const [port] = await freePorts(1)
  const url = `http://127.0.0.1:${String(port)}`
  const replica = spawn(
    'computer-wait-replica',
    ['bun', '--preload', discordGatewayPreload, 'src/index.ts'],
    { cwd: BACKEND, env: { ...stack.backendEnv, PORT: String(port) } },
  )
  const names = Array.from({ length: COUNT }, (_, i) => `replica-${String(i).padStart(2, '0')}`)
  const headers = { authorization: `Bearer ${stack.token}`, 'content-type': 'application/json' }
  const bodyFor = (name: string) => ({
    id: sessionId,
    runtimeId,
    teamId: stack.teamId,
    streamId: randomUUID(),
    messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text: marker(name) }] }],
    clientCapabilities: { serverQueue: true },
  })
  const post = (host: string, path: string, body: object) =>
    fetch(host + path, { method: 'POST', headers, body: JSON.stringify(body) })
  const queuePath = `/agent/conversations/${sessionId}/queue?teamId=${stack.teamId}`

  try {
    await until(
      'the second backend replica to be ready',
      async () => (await fetch(`${url}/health/ready`)).ok,
    )
    let heldOrder: string[] = []

    await whileOffline(stack, async () => {
      const ordinary = bodyFor('replica-ordinary')
      const offer = await post(url, '/agent/chat', { ...ordinary, offlineComputerPolicy: 'ask' })

      check(
        'asking for an offline choice returns a 409 offer',
        offer.status === 409 &&
          JSON.stringify(await offer.json()).includes('computer_wait_available'),
      )
      const before = await fetch(url + queuePath, { headers }).then(
        async (response) => await response.text(),
      )

      check(
        'the offline offer does not enqueue its message',
        !before.includes(ordinary.messages[0]!.id),
      )
      for (let i = 0; i < COUNT; i += 10) {
        await Promise.all(
          names.slice(i, i + 10).map(async (name, offset) => {
            const response = await post(
              offset % 2 === 0 ? stack.apiUrl : url,
              `/agent/conversations/${sessionId}/computer-waits`,
              { ...bodyFor(name), computerWait: { intentId: name } },
            )

            if (response.status !== 202)
              throw new Error(
                `Wait ${name} answered ${String(response.status)}: ${await response.text()}`,
              )
          }),
        )
      }
      const records = JSON.parse(
        inDatabase(
          stack.mongoUri,
          `
        const rows = await db.collection('mexerica_computer_waits')
          .find({ sessionId: process.argv[2], intentId: /^replica-/ }).sort({ queueSequence: 1 }).toArray()
        console.log(JSON.stringify(rows.map(({ intentId, messageId, ownerUserId }) => ({ intentId, messageId, ownerUserId }))))
      `,
          sessionId,
        ),
      ) as { intentId: string; messageId: string; ownerUserId: string }[]

      heldOrder = records.map((row) => row.intentId)
      check('two backend replicas accepted all 50 holds', heldOrder.length === COUNT)
      const { default: Redis } = (await import(
        resolve(BACKEND, 'node_modules/ioredis')
      )) as typeof import('ioredis')
      const sentinel = new URL(`redis://${stack.backendEnv.ATLAS_REDIS_SENTINELS}`)
      const redis = new Redis({
        sentinels: [{ host: sentinel.hostname, port: Number(sentinel.port) }],
        name: 'mymaster',
      })

      try {
        await redis.del(`atlas:agentrun-pending:${records[0]!.ownerUserId}:${sessionId}`)
      } finally {
        redis.disconnect()
      }
      const queued = await post(url, '/agent/chat', ordinary)

      check('an older client still queues normally behind the missing holds', queued.status === 202)
      const expected = [...records.map((row) => row.messageId), ordinary.messages[0]!.id]

      await until(
        'the shared Redis queue to recover all 50 positions',
        async () => {
          const response = await fetch(url + queuePath, { headers })
          const queue = (await response.json()) as { messages?: { id: string }[] }

          return JSON.stringify(queue.messages?.map(({ id }) => id)) === JSON.stringify(expected)
        },
        70_000,
      )
    })
    await until(
      'all 50 holds and the ordinary message to reach the runtime',
      async () => starts(stack, 'replica-ordinary').length > 0,
      240_000,
    )
    const order = [...heldOrder, 'replica-ordinary']
    const indices = order.map((name) => startIndex(stack, name))

    check(
      'all 50 held prompts run once and in FIFO order across replicas',
      indices.every((index, i) => index >= 0 && (i === 0 || indices[i - 1]! < index)) &&
        order.every((name) => starts(stack, name).length === 1),
    )
  } finally {
    await stop(replica)
  }
}
