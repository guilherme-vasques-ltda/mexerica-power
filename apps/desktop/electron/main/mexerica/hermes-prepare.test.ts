import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { prepareHermes, whenPrepared } from './hermes-prepare.ts'

import type { Agent, LocalAgentRun } from '../local-runtime/controller-types.ts'

const UNPREPARED = 'hermes: no dependency environment is committed for this install'
const BUSY = `hermes: an update is still running; wait for it to exit\\n${UNPREPARED}`

/** A Hermes that answers its nth command with the nth shell line, and records what it was asked. */
async function prepared(...answers: string[]) {
  const home = mkdtempSync(path.join(os.tmpdir(), 'hermes-prepare-'))
  const cli = path.join(home, 'hermes')
  const log = path.join(home, 'calls')
  const cases = answers.map((answer, index) => `${String(index + 1)}) ${answer} ;;`)

  writeFileSync(
    cli,
    `#!/bin/sh\necho "$HERMES_HOME $*" >> '${log}'\ncase $(wc -l < '${log}' | tr -d ' ') in\n${cases.join('\n')}\nesac\n`,
    { mode: 0o755 },
  )
  try {
    const ok = await prepareHermes(
      { cliPath: cli, agentHome: home, env: { PATH: '/usr/bin:/bin' } },
      1,
    )
    const calls = readFileSync(log, 'utf8').trim().split('\n')

    return { ok, calls: calls.map((call) => call.replace(`${home}/.hermes `, '')) }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

const fail = (text: string) => `printf '${text}\\n' >&2; exit 1`
const posix = { skip: process.platform === 'win32' }

test('a ready home is only asked once, in the agent’s own Hermes home', posix, async () => {
  assert.deepEqual(await prepared('exit 0'), { ok: true, calls: ['auth list'] })
})

test('while another process prepares the home, it waits for it', posix, async () => {
  assert.deepEqual(await prepared(fail(BUSY), fail(BUSY), 'exit 0'), {
    ok: true,
    calls: ['auth list', 'auth list', 'auth list'],
  })
})

test(
  'an install that failed is repaired, which Hermes would not retry by itself',
  posix,
  async () => {
    assert.deepEqual(await prepared(fail(UNPREPARED), 'exit 0'), {
      ok: true,
      calls: ['auth list', 'pm repair'],
    })
  },
)

test('an install that cannot be repaired is reported', posix, async () => {
  assert.equal((await prepared(fail(UNPREPARED), fail('offline'))).ok, false)
})

test('a failure that is not about dependencies is left to the agent', posix, async () => {
  assert.deepEqual(await prepared(fail('unknown command')), { ok: true, calls: ['auth list'] })
})

function started(provider: 'hermes' | 'codex', outcome: boolean) {
  const agent = { runtime: { port: 1 } } as unknown as Agent
  const run = {
    provider,
    cliPath: '/bin/hermes',
    agentHome: `/homes/${provider}-${String(outcome)}`,
    env: {},
    current: () => true,
  } as unknown as LocalAgentRun
  const seen: (string | undefined)[] = []
  let ready = 0

  whenPrepared(agent, run, {
    prepare: () => Promise.resolve(outcome),
    report: () => seen.push(agent.preparation),
    ready: () => ready++,
  })

  return { agent, seen, ready: () => ready }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 10))

test('Hermes is reported as preparing until it is ready', async () => {
  const hermes = started('hermes', true)

  assert.equal(hermes.agent.preparation, 'running')
  assert.equal(hermes.ready(), 0)
  await settled()
  assert.deepEqual(
    [hermes.agent.preparation, hermes.seen, hermes.ready()],
    [undefined, [undefined], 1],
  )
})

test('a failed preparation is reported, and nothing reads the agent', async () => {
  const hermes = started('hermes', false)

  await settled()
  assert.deepEqual([hermes.seen, hermes.ready()], [['failed'], 0])
})

test('no other agent prepares anything', () => {
  const codex = started('codex', true)

  assert.deepEqual([codex.agent.preparation, codex.ready()], [undefined, 1])
})
