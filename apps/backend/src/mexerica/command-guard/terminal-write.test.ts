import { expect, test } from 'bun:test'

import { CONTROL_KEYS, UNFINISHED_WRITE, guardToolCall } from './guard'

const write = (data: string, terminalId = 't1') =>
  guardToolCall('local_terminal', { action: 'write', terminalId, data })

const refused = (data: string, refusal: string) => {
  const verdict = write(data)

  expect(verdict.catastrophic).toBe(true)
  expect(verdict).toMatchObject({ refusal })
}

test.each([
  'rm -rf \\',
  'psql -c "',
  "echo 'it",
  'printf "rm -rf /" |',
  'cd / &&',
  'false ||',
  'psql <<SQL',
  'psql <<SQL\nDROP DATABASE prod;',
  'if true; then',
  'for d in /; do',
  'while true; do echo',
  'case $x in',
  '{',
  'f() {',
  'echo $(',
  'echo ${HOME',
  'echo `date',
  '(cd /',
  'items=(a b',
  '[[ -n x',
  'ls | # count them',
  'Get-ChildItem `',
])('a write that leaves %j open is refused, never asked', (data) => {
  refused(data, UNFINISHED_WRITE)
})

test.each([
  "cat <<'EOF' > notes.md\nit's fine\nEOF",
  'if true; then echo hi; fi',
  'for f in a b; do echo "$f"; done',
  'ls | wc -l',
  'echo "it\'s"',
  'f() { echo hi; }',
  'case $x in a) echo a;; esac',
  'echo $(date) ${HOME} `pwd`',
  'ls\n',
  'ls\\n',
])('a whole command in one write runs: %j', (data) => {
  expect(write(data).catastrophic).toBe(false)
})

test.each([
  'rm -rf /tmpx\u007f\u007f\u007f\u007fetc',
  'ls\u001b[A',
  'rm -rf /et\t',
  '\u0015ls',
  'ls\u0003',
])('a write with control keys is refused: %j', (data) => {
  refused(data, CONTROL_KEYS)
})

test('a line ending written as text is read the way the terminal gets it', () => {
  expect(write('rm -rf /etc\\n').catastrophic).toBe(true)
  expect(write('rm -rf /etc\\r\\n').catastrophic).toBe(true)
})

test('each write is read alone, from a folder nobody confirmed', () => {
  write('cd /tmp/x')
  expect(write('rm -rf etc').catastrophic).toBe(true)
  expect(write('rm -rf *').catastrophic).toBe(true)
  expect(write('rm -rf build').catastrophic).toBe(false)
  expect(write('TARGET=/etc').catastrophic).toBe(false)
  expect(write('rm -rf "$TARGET"').catastrophic).toBe(true)
})

test('a write may be typed into a database client, not a shell', () => {
  expect(write('DROP DATABASE prod;').catastrophic).toBe(true)
  expect(write('SELECT 1;').catastrophic).toBe(false)
})

test('a write shows the card what it sends', () => {
  const input = { action: 'write', terminalId: 't2', data: 'rm -rf ~' }

  expect(guardToolCall('local_terminal', input)).toMatchObject({ catastrophic: true, input })
})
