import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ResourceMonitor } from './registry.ts'

const setup = () => {
  const monitor = new ResourceMonitor()
  const owner = new AbortController()
  const scope = { account: owner.signal, team: 'team' }
  const calls: string[] = []
  const register = (chat: string) =>
    monitor.register(scope, chat, {
      sample: () => Promise.resolve({ cpu: 34, memory: 1024 }),
      stop: () => {
        calls.push(`stop:${chat}`)

        return true
      },
      end: () => {
        calls.push(`end:${chat}`)

        return true
      },
    })

  return { monitor, owner, scope, calls, register }
}
const confirm = () => Promise.resolve(true)

test('reports local workers and stops a batch by their generated handles', async () => {
  const { monitor, scope, calls, register } = setup()

  register('chat-a')
  register('chat-b')
  const rows = await monitor.list(scope)

  assert.deepEqual(
    rows.map(({ id: _id, ...row }) => row),
    [
      { chat: 'chat-a', cpu: 34, memory: 1024 },
      { chat: 'chat-b', cpu: 34, memory: 1024 },
    ],
  )
  const result = await monitor.act(
    scope,
    'stop',
    rows.map(({ id }) => id),
    () => Promise.resolve(false),
  )

  assert.deepEqual(result, { done: 2, failed: 0 })
  assert.deepEqual(calls, ['stop:chat-a', 'stop:chat-b'])
})

test('never acts on an unknown, cross-team or cross-account handle', async () => {
  const { monitor, scope, calls, register } = setup()

  register('chat-a')
  const [{ id }] = await monitor.list(scope)

  assert.deepEqual(await monitor.act(scope, 'end', [id, '123'], confirm), { done: 0, failed: 2 })
  assert.deepEqual(await monitor.act({ ...scope, team: 'other' }, 'end', [id], confirm), {
    done: 0,
    failed: 1,
  })
  assert.deepEqual(
    await monitor.act({ ...scope, account: new AbortController().signal }, 'end', [id], confirm),
    { done: 0, failed: 1 },
  )
  assert.deepEqual(calls, [])
})

test('ending requires confirmation and never acts after an account ended or a worker was replaced', async () => {
  const { monitor, owner, scope, calls, register } = setup()
  const release = register('chat-a')
  const [{ id }] = await monitor.list(scope)

  assert.equal(await monitor.act(scope, 'end', [id], () => Promise.resolve(false)), 'cancelled')
  assert.deepEqual(
    await monitor.act(scope, 'end', [id], () => {
      release()
      register('chat-a')

      return Promise.resolve(true)
    }),
    { done: 0, failed: 1 },
  )
  const [live] = await monitor.list(scope)

  assert.deepEqual(
    await monitor.act(scope, 'end', [live.id], () => {
      owner.abort()

      return Promise.resolve(true)
    }),
    { done: 0, failed: 1 },
  )
  assert.deepEqual(calls, [])
  assert.deepEqual(await monitor.list(scope), [])
})

test('reports a partial batch failure and does not hide a worker with missing metrics', async () => {
  const { monitor, scope, calls, register } = setup()

  register('chat-a')
  monitor.register(scope, 'chat-b', {
    sample: () => Promise.reject(new Error('failed')),
    stop: () => false,
    end: () => Promise.resolve(false),
  })
  const rows = await monitor.list(scope)

  assert.deepEqual(rows[1], { id: rows[1].id, chat: 'chat-b', cpu: null, memory: null })
  assert.deepEqual(
    await monitor.act(
      scope,
      'end',
      rows.map(({ id }) => id),
      () => Promise.resolve(true),
    ),
    { done: 1, failed: 1 },
  )
  assert.deepEqual(calls, ['end:chat-a'])
})
