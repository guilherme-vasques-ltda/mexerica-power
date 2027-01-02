import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import test from 'node:test'

import { endWithPi } from './mexerica/pi-acp-exit.mjs'

// The start of a turn as pi-acp has it, around a child that stands for Pi.
const SESSION = `
import { spawn } from 'node:child_process'
const session = {
  proc: { child: spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']) },
  flushEmits: async () => console.log('said'),
  startTurn(t) {
    this.pendingTurn = { resolve: t.resolve, reject: t.reject };
  },
}
session.startTurn({})
session.startTurn({})
setInterval(() => {}, 1000)
const { child } = session.proc
if (process.argv[1] === 'closed') child.kill()
else process.kill(child.pid, process.argv[1])
`

async function run(how) {
  const adapter = spawn(process.execPath, [
    ...['--input-type=module', '-e', endWithPi(SESSION), how],
  ])
  let said = ''
  adapter.stdout.on('data', (part) => (said += String(part)))
  const [code, signal] = await Promise.race([
    once(adapter, 'exit'),
    new Promise((done) => setTimeout(() => done(['running']), 3000)),
  ])
  adapter.kill('SIGKILL')
  return { code, signal, said }
}

test('the adapter ends as its Pi did, once what it had to say is out', async () => {
  assert.deepEqual(await run('SIGKILL'), { code: null, signal: 'SIGKILL', said: 'said\n' })
})

test('a Pi the adapter itself closed ends nothing else', async () => {
  assert.equal((await run('closed')).code, 'running')
})

test('a pi-acp whose turn starts another way stops the build', () => {
  assert.throws(() => endWithPi('nothing'), /the start of a turn moved/u)
})
