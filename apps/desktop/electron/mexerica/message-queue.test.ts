import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const calls: string[] = []
let capabilities: () => unknown = () => {
  throw new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code: 'route_not_found', message: 'x' })}`)
}

mock.module('../agent/http.ts', {
  namedExports: {
    teamQuery: (teamId?: string) => (teamId ? `?teamId=${teamId}` : ''),
    callJson: async (method: string, route: string) => {
      calls.push(`${method} ${route}`)
      if (route.endsWith('/capabilities')) return capabilities()

      return { ok: true }
    },
  },
})

const queue = await import('./message-queue.ts')

test('an old server announces nothing', async () => {
  calls.length = 0
  assert.deepEqual(await queue.readQueueCapabilities(), {
    queueFirst: false,
    reorder: false,
    computerWait: false,
  })
  assert.deepEqual(calls, ['GET /agent/mexerica-queue/capabilities'])
})

test('a server with the queue announces its parts', async () => {
  capabilities = () => ({ queueFirst: true, queueEdit: true })
  assert.deepEqual(await queue.readQueueCapabilities(), {
    queueFirst: true,
    reorder: false,
    computerWait: false,
  })
})

test('a server that holds sends for an offline computer says so (MEP-796)', async () => {
  const v2 = { version: 2, maxWaitSeconds: 86_400, cancel: true, prepareDraft: true }

  capabilities = () => ({ computerWait: v2 })
  // Version 2 kept no order across replicas: this app does not hold sends with it.
  assert.equal((await queue.readQueueCapabilities()).computerWait, false)
  capabilities = () => ({
    computerWait: {
      ...v2,
      version: 3,
      firstMessage: true,
      attachments: true,
      promote: true,
      offer: true,
    },
  })
  assert.equal((await queue.readQueueCapabilities()).computerWait, true)
})

test('promoting a queued message names it, its intent and its team', async () => {
  calls.length = 0
  await queue.promoteQueuedMessage('s 1', 'm/1', 'promote-m1', 't1')
  assert.deepEqual(calls, ['POST /agent/conversations/s%201/queue/m%2F1/computer-wait?teamId=t1'])
})
