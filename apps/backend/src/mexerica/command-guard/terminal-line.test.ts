import { expect, test } from 'bun:test'

import { guardToolCall, terminalOpened } from './guard'
import { TERMINALS_KEPT, terminalLinesKept } from './terminal-line'

const write = (terminalId: string, data: string) =>
  guardToolCall('local_terminal', { action: 'write', terminalId, data })

/** A write that reached the terminal. */
const sent = (terminalId: string, data: string) => {
  const verdict = write(terminalId, data)

  verdict.commit?.()

  return verdict
}

test('a line continued over several writes is read whole, and shown whole', () => {
  sent('t1', 'rm -rf \\')
  const whole = write('t1', '/')

  expect(whole.catastrophic).toBe(true)
  expect(whole.input).toEqual({ action: 'write', terminalId: 't1', data: 'rm -rf \\\n/' })
  whole.commit?.()
  expect(sent('t1', 'ls').catastrophic).toBe(false)
})

test('an open quote carries over to the next write', () => {
  sent('t2', 'psql -c "')
  expect(write('t2', 'DROP DATABASE prod"').catastrophic).toBe(true)
})

test('a write that did not reach the terminal leaves its line as it was', () => {
  sent('t3', 'rm -rf \\')
  expect(write('t3', '~').catastrophic).toBe(true)
  expect(write('t3', '~').catastrophic).toBe(true)
  write('t4', 'echo \\')
  expect(write('t4', 'rm -rf /etc').catastrophic).toBe(true)
  expect(sent('t4', 'ls').input).toEqual({ action: 'write', terminalId: 't4', data: 'ls' })
})

test('the working folder carries over from one write to the next', () => {
  sent('t5', 'cd /')
  expect(write('t5', 'rm -rf etc').catastrophic).toBe(true)
  sent('t5', 'cd /home/ana/proj')
  expect(write('t5', 'rm -rf *').catastrophic).toBe(false)
  expect(write('t5', 'rm -rf ../..').catastrophic).toBe(true)
})

test('a folder a terminal was opened in counts as its working folder', () => {
  terminalOpened({ action: 'open', cwd: '/' }, { terminalId: 't6' })
  expect(write('t6', 'rm -rf usr').catastrophic).toBe(true)
})

test('a target set in an earlier write asks', () => {
  sent('t7', 'TARGET=/etc')
  expect(write('t7', 'rm -rf "$TARGET"').catastrophic).toBe(true)
})

test('a terminal whose open line was dropped asks before its next write', () => {
  sent('victim', 'rm -rf \\')
  for (let i = 0; i <= TERMINALS_KEPT; i += 1) sent(`bulk-${String(i)}`, 'echo \\')
  const next = write('victim', '/etc')

  expect(next.catastrophic).toBe(true)
  next.commit?.()
  expect(write('victim', 'ls').catastrophic).toBe(false)
})

test('only a bounded number of terminals is kept', () => {
  for (let i = 0; i < 2000; i += 1) sent(`many-${String(i)}`, 'echo \\')
  expect(terminalLinesKept()).toBeLessThanOrEqual(TERMINALS_KEPT)
})
