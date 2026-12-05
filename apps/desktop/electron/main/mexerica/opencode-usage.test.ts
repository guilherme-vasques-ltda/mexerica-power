import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, test } from 'node:test'

import { readAgentUsage } from '../local-runtime/agent-cli-usage.ts'

import { readOpenCodeUsage } from './opencode-usage.ts'

const GO = {
  rolling: { percent: 42, limited: false, resetsAt: 1_000 },
  weekly: { percent: 10, limited: false, resetsAt: 2_000 },
  monthly: { percent: 100, limited: true, resetsAt: 3_000 },
}
// The probe passes each date on as ISO, and nothing else of the meter.
const GO_OUT = {
  rolling: { percent: 42, limited: false, resetsAt: new Date(1_000).toISOString() },
  weekly: { percent: 10, limited: false, resetsAt: new Date(2_000).toISOString() },
  monthly: { percent: 100, limited: true, resetsAt: new Date(3_000).toISOString() },
}
const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A stand-in OpenCode CLI that logs its arguments and answers like the given version. */
function fakeOpencode(version: string, body: unknown, exit = 0, name = 'opencode') {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'opencode-usage-'))

  dirs.push(dir)
  const cli = path.join(dir, name)

  writeFileSync(path.join(dir, 'answer.json'), JSON.stringify(body))
  writeFileSync(
    cli,
    [
      '#!/bin/sh',
      `echo "$@ home=$USERPROFILE" >> "${dir}/calls"`,
      `if [ "$1" = "--version" ]; then echo "${version}"; exit 0; fi`,
      'echo "a log line OpenCode wrote" >&2',
      `cat "${dir}/answer.json"`,
      `exit ${String(exit)}`,
      '',
    ].join('\n'),
  )
  chmodSync(cli, 0o755)

  return {
    home: dir,
    env: { PATH: process.env.PATH, HOME: dir, NUPHOS_AGENT_EXECUTABLE: cli },
    calls: () => readFileSync(path.join(dir, 'calls'), 'utf8'),
  }
}

const posix = { skip: process.platform === 'win32' }

test('a computer reads its OpenCode Go allowance through its own OpenCode 2', posix, async () => {
  const fake = fakeOpencode('2.4.5', { data: { workspace: { id: 'w' }, budgets: [], go: GO } })

  assert.deepEqual(
    await readAgentUsage('opencode', { ...fake.env, USERPROFILE: '/the/person/profile' }),
    { go: GO_OUT },
  )
  assert.match(fake.calls(), /api --standalone GET \/api\/experimental\/usage\/limits/u)
  // On Windows OpenCode finds its home through USERPROFILE: the agent's, never the person's.
  assert.match(fake.calls(), new RegExp(`home=${fake.home}$`, 'mu'))
})

test('OpenCode 1.x is never asked, since it would open the word as a project', posix, async () => {
  const fake = fakeOpencode('1.18.35', { data: { go: GO } })

  assert.equal(await readOpenCodeUsage(fake.env), undefined)
  assert.doesNotMatch(fake.calls(), /api/u)
})

test('OpenCode 1.x with no OpenCode Go key reports nothing and asks nobody', posix, async () => {
  const fake = fakeOpencode('1.18.35', {})

  mkdirSync(path.join(fake.home, '.local', 'share', 'opencode'), { recursive: true })
  writeFileSync(
    path.join(fake.home, '.local', 'share', 'opencode', 'auth.json'),
    JSON.stringify({ anthropic: { type: 'oauth', access: 'fixture' } }),
  )

  assert.equal(await readOpenCodeUsage(fake.env), undefined)
})

test(
  'nothing is reported without a Console sign-in, a Go plan or a clean answer',
  posix,
  async () => {
    assert.equal(await readOpenCodeUsage(fakeOpencode('2.4.5', { data: null }).env), undefined)
    assert.equal(
      await readOpenCodeUsage(fakeOpencode('2.4.5', { data: { budgets: [] } }).env),
      undefined,
    )
    assert.equal(
      await readOpenCodeUsage(fakeOpencode('2.4.5', { data: { go: GO } }, 1).env),
      undefined,
    )
  },
)

test('a CLI that is not there reports nothing', async () => {
  const env = {
    PATH: process.env.PATH,
    HOME: os.tmpdir(),
    NUPHOS_AGENT_EXECUTABLE: '/nonexistent/opencode',
  }

  assert.equal(await readOpenCodeUsage(env), undefined)
})

test('a Windows .cmd shim is never run, since cmd.exe would read its line', posix, async () => {
  const fake = fakeOpencode(
    '2.4.5',
    { data: { workspace: { id: 'w' }, go: GO } },
    0,
    'opencode.cmd',
  )

  assert.equal(await readOpenCodeUsage(fake.env), undefined)
  assert.throws(() => fake.calls(), { code: 'ENOENT' })
})
