import { expect, test } from 'bun:test'

import { classifyCommand } from './classify'
import { terminalLine, terminalLinesKept } from './terminal-line'

test('a line continued over several writes is read whole', () => {
  expect(terminalLine('t1', 'rm -rf \\')).toBe('rm -rf \\')
  const whole = terminalLine('t1', '/')

  expect(classifyCommand(whole).catastrophic).toBe(true)
  expect(terminalLine('t1', 'ls')).toBe('ls')
})

test('an open quote carries over to the next write', () => {
  terminalLine('t2', 'psql -c "')
  expect(classifyCommand('DROP DATABASE prod"').catastrophic).toBe(false)
  expect(classifyCommand(terminalLine('t2', 'DROP DATABASE prod"')).catastrophic).toBe(true)
})

test('a complete line starts the next one fresh, per terminal', () => {
  terminalLine('t3', 'echo \\')
  expect(terminalLine('t4', 'ls')).toBe('ls')
  expect(terminalLine('t3', 'done')).toContain('echo')
  expect(terminalLine('t3', 'ls')).toBe('ls')
})

test('only a bounded number of open lines is kept', () => {
  for (let i = 0; i < 2000; i += 1) terminalLine(`bulk-${String(i)}`, 'echo \\')
  expect(terminalLinesKept()).toBeLessThanOrEqual(500)
})
