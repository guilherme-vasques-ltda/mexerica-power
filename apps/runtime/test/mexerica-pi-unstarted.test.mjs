import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'

import unstarted, { nameUnstarted } from '../image/mexerica/pi-unstarted.mjs'

let home
let marker
let on

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'pi-unstarted-'))
  marker = join(home, 'acp_a.prompt')
  process.env.PI_CODING_AGENT_DIR = home
  on = {}
  unstarted({ on: (name, run) => (on[name] = run) })
})
afterEach(() => {
  delete process.env.PI_CODING_AGENT_DIR
  rmSync(home, { recursive: true, force: true })
})

const start = () => {
  nameUnstarted(home, marker)
  on.before_agent_start({})
}

test('the marker stays from the start of the prompt until its first tool', () => {
  start()
  assert.ok(existsSync(marker))
  on.input({ text: 'the prompt itself' })
  assert.ok(existsSync(marker))
  assert.equal(on.tool_call({ toolName: 'read' }), undefined)
  assert.ok(!existsSync(marker))
  assert.equal(on.tool_call({ toolName: 'bash' }), undefined)
})

test('a prompt handed over after a crash runs no tool where it was, until the next one starts', () => {
  const blocked = () => on.tool_call({ toolName: 'bash' })?.block === true
  const handOver = () => {
    start()
    rmSync(marker)
  }

  handOver()
  assert.deepEqual([blocked(), blocked(), blocked()], [true, true, true])
  handOver()
  on.input({ text: 'and this', streamingBehavior: 'steer' })
  assert.deepEqual([blocked(), blocked()], [true, true])
  for (const stopReason of ['stop', 'error']) {
    handOver()
    on.agent_end({ messages: [{ role: 'assistant', stopReason }] })
    assert.deepEqual([blocked(), blocked()], [true, true], stopReason)
  }
  start()
  assert.deepEqual([blocked(), blocked()], [false, false])
})

test('an answer that ended, or one the person added to, leaves no proof', () => {
  start()
  on.agent_end({})
  assert.ok(!existsSync(marker))
  start()
  on.input({ text: 'and this', streamingBehavior: 'steer' })
  assert.ok(!existsSync(marker))
  assert.equal(on.tool_call({ toolName: 'read' }), undefined)
})

test('an answer cut short as what ran beside Pi went first keeps the proof, and still runs no tool without it', () => {
  const end = (stopReason) =>
    on.agent_end({ messages: [{ role: 'user' }, { role: 'assistant', stopReason }] })

  // Its parent is gone, or its way to the AI is.
  for (const stopReason of ['aborted', 'error']) {
    start()
    end(stopReason)
    assert.ok(existsSync(marker), stopReason)
    rmSync(marker)
    assert.equal(on.tool_call({ toolName: 'bash' }).block, true)
  }
  start()
  end('stop')
  assert.ok(!existsSync(marker))
})

test('a name is for one prompt alone, and an older runtime gives none', () => {
  start()
  on.agent_end({})
  on.before_agent_start({})
  assert.ok(!existsSync(marker))
  nameUnstarted(home, undefined)
  on.before_agent_start({})
  assert.ok(!existsSync(marker))
  assert.equal(on.tool_call({ toolName: 'read' }), undefined)
})
