// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

jumpClock()

const read = { action: 'read_file', from: 'Desktop/notes.txt' }
const write = { action: 'write_file', to: 'Documents/list.txt', text: 'pão' }
const move = { action: 'move_file', from: 'Desktop/notes.txt', to: 'Documents/budget.txt' }
const type = (label: string, text: string) => ({ action: 'type', role: 'AXTextField', label, text })

async function run(list: object[], change: (mac: ReturnType<typeof fakeMac>) => void = () => {}) {
  const mac = fakeMac()

  change(mac)
  const { controller, steps } = await fakeSession(mac)

  steps.start(controller.grant()!, 'turn', 'work', readWorkSteps(list)!)
  await new Promise<void>((done) => {
    steps.subscribe(({ status }) => status !== 'running' && done())
  })

  return { mac, steps: steps.current()?.steps.map(({ status, reason }) => reason ?? status) }
}

test('a file moves with no window in front', async () => {
  const { mac, steps } = await run([move], (one) => {
    one.front = null
  })

  assert.deepEqual(steps, ['done'])
  assert.deepEqual([...mac.files], ['Documents/budget.txt'])
})

test('a file moved halfway leaves the form being filled where it was', async () => {
  const send = { action: 'click', role: 'AXButton', label: 'Send form', what: 'form', ends: 'send' }
  const { mac, steps } = await run([
    { action: 'open_url', url: 'https://lab.test/form' },
    type('Name', 'Ana'),
    move,
    type('Email', 'ana at lab'),
    send,
  ])

  assert.deepEqual(steps, ['done', 'done', 'done', 'done', 'done'])
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
})

test('a file that is not there stops the list and says so', async () => {
  const { mac, steps } = await run([{ ...move, from: 'Desktop/other.txt' }, type('Name', 'Ana')])

  assert.deepEqual(steps, ['not_found'])
  assert.deepEqual(mac.acted, [])
})

test('a path outside the three folders never becomes a step', () => {
  assert.equal(readWorkSteps([{ ...move, to: 'Library/budget.txt' }]), null)
  assert.equal(readWorkSteps([{ ...move, ends: 'send' }]), null)
})

test('what a file says comes back with its step, and a new file counts as saved', async () => {
  const mac = fakeMac()

  mac.front = null
  mac.fileText = (step) =>
    step.action === 'read_file'
      ? { result: 'done', facts: { text: 'leite' } }
      : { result: step.action === 'write_file' ? 'done' : 'target_changed' }
  const { controller, steps } = await fakeSession(mac)

  steps.start(
    controller.grant()!,
    'turn',
    'work',
    readWorkSteps([read, write, { action: 'find_files', name: 'pão' }])!,
  )
  await new Promise<void>((done) => {
    steps.subscribe(({ status }) => status !== 'running' && done())
  })
  const told = steps.current()!.steps.map(({ ms: _ms, ...step }) => step)

  assert.deepEqual(told, [
    { index: 0, status: 'done', file: { text: 'leite' } },
    { index: 1, status: 'done', saved: true },
    { index: 2, status: 'failed', reason: 'target_changed' },
  ])
})
