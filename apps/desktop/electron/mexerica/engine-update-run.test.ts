import assert from 'node:assert/strict'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { engineBusy, engineVersion, updateEngine } from './engine-update-run.ts'

/** An opencode that logs each call and answers a plain `upgrade` with `plain` and a stepped one with `stepped`. */
function fakeOpenCode(
  t: test.TestContext,
  plain: string,
  stepped = 'Upgrade complete',
  version = '1.14.25',
) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mexerica-engine-run-'))
  const file = path.join(dir, 'opencode')
  const log = path.join(dir, 'calls')

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(
    file,
    `#!/bin/sh\necho "$@" >> ${JSON.stringify(log)}\ncase "$*" in upgrade) printf '%s\\n' '${plain}';; --version) echo ${version};; *) printf '%s\\n' '${stepped}';; esac\n`,
  )
  chmodSync(file, 0o700)

  return {
    env: { PATH: dir, HOME: dir },
    calls: () =>
      readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .filter((call) => call !== '--version'),
  }
}

const skip = { skip: process.platform === 'win32' }
const none = () => Promise.resolve(undefined)

test('a plain upgrade that finishes cleanly is all OpenCode needs', skip, async (t) => {
  const { env, calls } = fakeOpenCode(t, 'opencode upgrade skipped: 1.19.6 is already installed')

  await updateEngine('opencode', 'self', env, none)
  assert.deepEqual(calls(), ['upgrade'])
})

test('OpenCode never takes the --major step its own upgrade offers', skip, async (t) => {
  const { env, calls } = fakeOpenCode(
    t,
    'OpenCode 2 is available. Upgrade with \u001B[1mopencode upgrade --major\u001B[0m',
  )

  await updateEngine('opencode', 'self', env, none)
  assert.deepEqual(calls(), ['upgrade'])
})

test(
  'an upgrade that fails with exit code 0 steps to the last 1.x and stops there',
  skip,
  async (t) => {
    const { env, calls } = fakeOpenCode(t, 'Upgrade failed')

    await updateEngine('opencode', 'self', env, () => Promise.resolve('1.19.6'))
    assert.deepEqual(calls(), ['upgrade', 'upgrade 1.19.6'])
  },
)

test('a 2.x release is never the step target', skip, async (t) => {
  const { env, calls } = fakeOpenCode(t, 'Upgrade failed')

  await assert.rejects(
    updateEngine('opencode', 'self', env, () => Promise.resolve('2.5.1')),
    /could not be upgraded/u,
  )
  assert.deepEqual(calls(), ['upgrade'])
})

test('OpenCode 2 steps within 2.x and never to another major', skip, async (t) => {
  const { env, calls } = fakeOpenCode(t, 'Upgrade failed', 'Upgrade complete', '2.1.0')

  await updateEngine('opencode', 'self', env, () => Promise.resolve('2.5.1'))
  assert.deepEqual(calls(), ['upgrade', 'upgrade 2.5.1'])
  for (const version of ['1.19.6', '3.0.0'])
    await assert.rejects(
      updateEngine('opencode', 'self', env, () => Promise.resolve(version)),
      /could not be upgraded/u,
    )
  assert.ok(!calls().includes('upgrade 1.19.6') && !calls().includes('upgrade 3.0.0'))
})

test('an upgrade that fails and has no 1.x to step to is a failure', skip, async (t) => {
  const { env } = fakeOpenCode(t, 'Upgrade failed')

  await assert.rejects(updateEngine('opencode', 'self', env, none), /could not be upgraded/u)
})

test('an engine without its own command is not run by the self mode', skip, async () => {
  await assert.rejects(
    updateEngine('dsh', 'self', { PATH: '/nonexistent' }),
    /Install the runtime/u,
  )
})

test('the version is the one the engine prints', skip, async (t) => {
  const { env } = fakeOpenCode(t, '')

  assert.equal(await engineVersion('opencode', env), '1.14.25')
  assert.equal(await engineVersion('codex', env), undefined)
})

test(
  'a version from the registry that is not a release number never becomes an argument',
  skip,
  async (t) => {
    const { env, calls } = fakeOpenCode(t, 'Upgrade failed')

    for (const version of ['1.19.6" & calc', '1.19.6; rm -rf', '$(id)', 'latest'])
      await assert.rejects(
        updateEngine('opencode', 'self', env, () => Promise.resolve(version)),
        /could not be upgraded/u,
      )
    assert.deepEqual([...new Set(calls())], ['upgrade'])
    await updateEngine('opencode', 'self', env, () => Promise.resolve('1.20.0-rc.1'))
    assert.ok(calls().includes('upgrade 1.20.0-rc.1'))
  },
)

test('when the agents cannot say whether a turn runs, the round counts it as running', async () => {
  const fails = () => Promise.reject(new Error('tunnel down'))
  const idle = () => Promise.resolve(false)

  assert.equal(await engineBusy({ inTurn: fails, busy: () => false }), true)
  assert.equal(await engineBusy({ inTurn: idle, busy: () => false }), false)
  assert.equal(await engineBusy({ inTurn: idle, busy: () => true }), true)
  assert.equal(await engineBusy({ inTurn: () => Promise.resolve(true), busy: () => false }), true)
})

test('Codex is not reinstalled when it is already the newest', skip, async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mexerica-engine-run-'))
  const log = path.join(dir, 'calls')
  const env = { PATH: dir, HOME: dir }

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(log, '')
  writeFileSync(
    path.join(dir, 'codex'),
    `#!/bin/sh\ncase "$1" in --version) echo codex-cli 0.180.0;; *) echo "$@" >> ${JSON.stringify(log)};; esac\n`,
    { mode: 0o700 },
  )
  await updateEngine('codex', 'self', env, () => Promise.resolve('0.180.0'))
  assert.equal(readFileSync(log, 'utf8'), '')
  await updateEngine('codex', 'self', env, () => Promise.resolve('0.181.0'))
  await updateEngine('codex', 'self', env, none)
  assert.equal(readFileSync(log, 'utf8'), 'update\nupdate\n')
})

test('only the copy that was checked is updated, and it has to change', skip, async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mexerica-engine-run-'))
  const copies = ['first', 'second'].map((name) => {
    const at = path.join(dir, name)

    mkdirSync(path.join(at, 'node_modules'), { recursive: true })
    const real = path.join(at, 'node_modules', 'codex')

    writeFileSync(
      real,
      `#!/bin/sh\ncd ${JSON.stringify(at)}\ncase "$1" in --version) echo codex-cli $(cat version);; *) echo ran >> calls; [ -e stuck ] || { [ -e newer ] && echo 0.182.0 || echo 0.181.0; } > version;; esac\n`,
      { mode: 0o700 },
    )
    writeFileSync(path.join(at, 'version'), '0.180.0')
    writeFileSync(path.join(at, 'calls'), '')
    symlinkSync(real, path.join(at, 'codex'))

    return at
  })
  const [first, second] = copies as [string, string]
  const env = { PATH: `${first}:${second}:/usr/bin:/bin`, HOME: dir }
  const update = () =>
    updateEngine('codex', 'self', env, () => Promise.resolve('0.181.0'), path.join(second, 'codex'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  await update()
  assert.equal(readFileSync(path.join(first, 'calls'), 'utf8'), '')
  assert.equal(readFileSync(path.join(second, 'calls'), 'utf8'), 'ran\n')
  writeFileSync(path.join(second, 'version'), '0.180.0')
  writeFileSync(path.join(second, 'stuck'), '')
  await assert.rejects(update(), /another copy/u)
  rmSync(path.join(second, 'stuck'))
  writeFileSync(path.join(second, 'newer'), '')
  await update()
})
