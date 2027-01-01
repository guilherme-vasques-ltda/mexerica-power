import assert from 'node:assert/strict'
import test from 'node:test'

import { agentHere, EngineHold } from './engine-hold.ts'

function update(hold: EngineHold) {
  let resolve = () => {}
  let reject = (_error: Error) => {}
  const promise = new Promise<void>((done, fail) => {
    resolve = done
    reject = fail
  })

  return { done: hold.update('codex', () => promise), resolve, reject }
}

test('a message for the agent waits for the update to end, also when it fails', async () => {
  for (const error of [undefined, new Error('npm failed')]) {
    const hold = new EngineHold()
    const { done, resolve, reject } = update(hold)
    let sent = false
    const send = hold.send('codex').then((release) => {
      sent = true

      return release
    })

    await new Promise((next) => setImmediate(next))
    assert.equal(sent, false)
    assert.equal(hold.updating('codex'), true)
    if (error) reject(error)
    else resolve()
    await done.catch(() => {})
    const release = await send

    assert.equal(hold.busy(), true)
    release()
    release()
    assert.equal(hold.busy(), false)
  }
})

test('another agent, and a computer that is not this one, do not wait', async () => {
  const hold = new EngineHold()
  const { done, resolve } = update(hold)

  ;(await hold.send('claude-code'))()
  ;(await hold.send(undefined))()
  assert.equal(hold.busy(), false)
  resolve()
  await done
})

test('a message the person stopped does not wait for the end', async () => {
  const hold = new EngineHold()
  const { done, resolve } = update(hold)
  const stop = new AbortController()
  const send = hold.send('codex', stop.signal)

  stop.abort()
  const release = await send

  assert.equal(hold.updating('codex'), true)
  release()
  resolve()
  await done
})

test('the end of an update is told once the agent can be used', async () => {
  const hold = new EngineHold()
  const seen: boolean[] = []

  hold.onUpdated(() => seen.push(hold.updating('codex')))
  const { done, resolve } = update(hold)

  resolve()
  await done
  assert.deepEqual(seen, [false])
})

test('a runtime id names an agent only on its own computer', () => {
  assert.equal(agentHere('local_ana_mac-1_codex', 'mac-1'), 'codex')
  assert.equal(agentHere('local_ana_mac-1', 'mac-1'), 'claude-code')
  assert.equal(agentHere('local_ana_mac-1_codex_1234', 'mac-1'), 'codex')
  assert.equal(agentHere('local_ana_mac-2_codex', 'mac-1'), undefined)
  assert.equal(agentHere('local_ana_mac-1_mexerica-engine_engine-1', 'mac-1'), undefined)
  assert.equal(agentHere('box_1', 'mac-1'), undefined)
  assert.equal(agentHere(undefined, 'mac-1'), undefined)
})
