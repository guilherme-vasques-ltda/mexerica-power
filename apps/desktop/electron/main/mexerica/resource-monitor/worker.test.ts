import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { test } from 'node:test'

import { resourceMonitor } from './registry.ts'
import { watchWorker } from './worker.ts'

import type { UsageEvent } from './worker.ts'

test(
  'samples and ends only the child connected on its private IPC',
  { timeout: 7_000 },
  async () => {
    const program = `
let time = 1000
process.on('message', ({ resourceUsage: id }) => {
  process.send({ kind: 'resourceUsage', id, elapsed: time, cpu: time / 4, memory: 20000 })
  time += 1000
})
process.on('disconnect', () => process.exit(0))
process.send('ready')
`
    const launch = () =>
      spawn(process.execPath, ['-e', program], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
    const child = launch()
    const other = launch()
    const account = new AbortController()
    const signal = new AbortController()
    const scope = { account: account.signal, team: 'team', chat: 'chat', signal: signal.signal }
    const worker = watchWorker(child, scope, () => signal.abort())

    const exit = once(child, 'exit')
    const otherExit = once(other, 'exit')

    try {
      await Promise.all([once(child, 'message'), once(other, 'message')])
      child.on('message', (event: UsageEvent) => worker.receive(event))
      const [first] = await resourceMonitor.list(scope)
      const [later] = await resourceMonitor.list(scope)

      assert.equal(first.cpu, null)
      assert.equal(later.cpu, 25)
      assert.equal(later.memory, 20_000)
      assert.deepEqual(
        await resourceMonitor.act(scope, 'end', [later.id], () => Promise.resolve(true)),
        { done: 1, failed: 0 },
      )
      assert.deepEqual(await exit, [0, null])
      assert.equal(signal.signal.aborted, true)
      assert.equal(other.connected, true)
    } finally {
      worker.close()
      if (child.connected) child.disconnect()
      if (other.connected) other.disconnect()
      await Promise.all([exit, otherExit])
    }
  },
)
