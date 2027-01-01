import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { findAgentCli } from '../local-runtime/agent-cli-find.ts'
import { tickCliUpdate, writeCliAutoInstall } from '../local-runtime/cli-auto-update.ts'
import { eligibleRelease, stageTool, toolPilot } from './tool-pilot.ts'

import type { TestContext } from 'node:test'

const integrity = 'sha512-' + Buffer.alloc(64).toString('base64')
const release = { version: '1.1.0', integrity }
const aged = {
  'dist-tags': { latest: '1.1.0' },
  versions: { '1.1.0': { dist: { integrity } } },
  time: { '1.1.0': '2020-01-01' },
}

test('seven full days, stable, not deprecated, no downgrade or release beyond latest', () => {
  const now = Date.parse('2020-01-08')

  assert.deepEqual(eligibleRelease(aged, '1.0.0', now), release)
  assert.equal(eligibleRelease(aged, '1.0.0', now - 1), undefined)
  assert.equal(eligibleRelease(aged, '1.2.0', now), undefined)
  for (const latest of ['1.0.1', 'invalid', '1.1.0-beta'])
    assert.equal(eligibleRelease({ ...aged, 'dist-tags': { latest } }, '1.0.0', now), undefined)
  for (const entry of [
    { deprecated: 'removed', dist: { integrity } },
    { dist: { integrity: 'bad' } },
  ])
    assert.equal(
      eligibleRelease({ ...aged, versions: { '1.1.0': entry } }, '1.0.0', now),
      undefined,
    )
})

function fixture(t: TestContext) {
  const home = mkdtempSync(path.join(tmpdir(), 'tool-test-'))

  t.after(() => rmSync(home, { recursive: true, force: true }))
  const root = path.join(home, 'lib/node_modules/@openai/codex')
  const bin = path.join(home, 'bin')

  mkdirSync(root, { recursive: true })
  mkdirSync(bin)
  writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: '@openai/codex', version: '1.0.0' }),
  )
  writeFileSync(path.join(root, 'codex'), 'original', { mode: 0o700 })
  symlinkSync(path.join(root, 'codex'), path.join(bin, 'codex'))
  const env = { PATH: bin + ':/usr/bin:/bin', HOME: home, OPENAI_API_KEY: 'must-not-pass' }

  writeFileSync(
    path.join(bin, 'npm'),
    `#!/bin/sh
set -e
test -z "$OPENAI_API_KEY"
echo "$@" | grep -F -- '--ignore-scripts'
echo "$@" | grep -F -- '@openai/codex@1.1.0'
mkdir -p node_modules/@openai/codex node_modules/.bin
echo '{"packages":{"node_modules/@openai/codex":${JSON.stringify(release)}}}' >package-lock.json
printf '#!/bin/sh\\necho codex 1.1.0\\n' >node_modules/@openai/codex/bin
chmod +x node_modules/@openai/codex/bin
ln -s ../@openai/codex/bin node_modules/.bin/codex
`,
    { mode: 0o700 },
  )

  return { home, env, root }
}

const yes = async () => true

test('only the opted-in managed host selects a staged CLI, never overwriting the original', async (t) => {
  const { home, env, root } = fixture(t)
  let calls = 0
  const deps = {
    registry: async () => {
      calls++

      return aged
    },
    stage: stageTool,
  }
  const unmanaged = toolPilot(home, false, 'codex', deps)
  const off = toolPilot(home, true, undefined, deps)
  const on = toolPilot(home, true, 'codex', deps)

  for (const pilot of [unmanaged, off, on]) {
    await pilot.check(
      yes,
      () => false,
      async () => env,
    )
    await pilot.check(
      async () => false,
      () => true,
      async () => env,
    )
  }
  for (const pilot of [off, unmanaged])
    await pilot.check(
      yes,
      () => true,
      async () => env,
    )
  assert.equal(calls, 0)
  await Promise.all(
    [on, on].map((p) =>
      p.check(
        yes,
        () => true,
        async () => env,
      ),
    ),
  )
  await on.check(
    yes,
    () => true,
    async () => env,
  )
  assert.equal(calls, 1)
  assert.match(findAgentCli('codex', on.environment('codex', env)) ?? '', /tool-updates/u)
  assert.equal(off.environment('codex', env), env)
  assert.equal(unmanaged.environment('codex', env), env)
  assert.equal(readFileSync(path.join(root, 'codex'), 'utf8'), 'original')
  writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: '@openai/codex', version: '1.2.0' }),
  )
  assert.equal(on.environment('codex', env), env)
})

test('a task starting during staging cancels activation and removes only the attempt', async (t) => {
  const { home, env } = fixture(t)
  let dir = ''
  const pilot = toolPilot(home, true, 'codex', {
    registry: async () => aged,
    stage: async (d) => {
      dir = d
    },
  })

  await pilot.check(
    async () => !dir,
    () => true,
    async () => env,
  )
  assert.ok(dir)
  assert.equal(existsSync(dir), false)
  assert.equal(pilot.environment('codex', env), env)
})

test('mismatched lock integrity never reaches the version probe', async (t) => {
  const { home, env } = fixture(t)

  await assert.rejects(
    stageTool(home, 'codex', { ...release, integrity: 'wrong' }, env),
    /integrity mismatch/u,
  )
})

test('a host update has priority and the master switch pauses the pilot', async (t) => {
  const { home } = fixture(t)
  let checks = 0
  const deps = {
    home,
    version: '1.0.0',
    latest: async () => '1.1.0',
    busy: async () => false,
    update: yes,
    tools: async () => {
      checks++
    },
  }

  assert.equal(await tickCliUpdate(deps), '1.1.0')
  assert.equal(checks, 0)
  writeCliAutoInstall(home, { enabled: false })
  await tickCliUpdate(deps)
  assert.equal(checks, 0)
  writeCliAutoInstall(home, { enabled: true })
  await tickCliUpdate({ ...deps, latest: async () => '1.0.0' })
  assert.equal(checks, 1)
})
