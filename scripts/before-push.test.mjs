// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import { notInstalled } from './before-push/install.mjs'
import { commitToCheck, notAboutTheCode, pushSteps } from './before-push/plan.mjs'
import { takeTurn } from './before-push/turn.mjs'

const folder = mkdtempSync(path.join(os.tmpdir(), 'before-push-'))
const names = (files) => pushSteps(files).map((step) => step.name)
const HEAD = 'a'.repeat(40)
const OTHER = 'b'.repeat(40)
const NONE = '0'.repeat(40)

after(() => rmSync(folder, { recursive: true, force: true }))

test('only a branch pushed from the commit checked out here is checked', () => {
  const line = (local, sha, remote) => `${local} ${sha} ${remote} ${NONE}\n`

  assert.deepEqual(commitToCheck(line('refs/heads/x', HEAD, 'refs/heads/x'), HEAD), {
    commit: HEAD,
  })
  assert.deepEqual(commitToCheck(line('HEAD', HEAD, 'refs/heads/x'), HEAD), { commit: HEAD })
  assert.ok(commitToCheck(line('refs/heads/y', OTHER, 'refs/heads/y'), HEAD).skip)
  assert.ok(commitToCheck(line('(delete)', NONE, 'refs/heads/x'), HEAD).skip)
  assert.ok(commitToCheck(line('refs/tags/v1', HEAD, 'refs/tags/v1'), HEAD).skip)
  assert.ok(commitToCheck('', HEAD).skip)
})

test('each push runs only what its files can break', () => {
  assert.deepEqual(names(['docs/releases.md']), ['format'])
  assert.deepEqual(names(['apps/ios/App.swift']), [])
  assert.deepEqual(names(['apps/backend/src/index.ts']), [
    'format',
    'types apps/backend',
    'lint apps/backend',
  ])
  assert.deepEqual(names(['packages/chat-ui/src/index.ts']), [
    'format',
    'types apps/backend',
    'types apps/desktop',
  ])
})

test('a machine that cannot run a step does not stop the push, and a code error does', () => {
  assert.ok(notAboutTheCode({ skipped: 'eslint' }))
  assert.ok(notAboutTheCode({ code: 1, signal: 'SIGTERM' }))
  assert.ok(
    notAboutTheCode({ code: 2, output: "a.ts(1,1): error TS2307: Cannot find module 'zod' or" }),
  )
  assert.equal(
    notAboutTheCode({ code: 2, output: "a.ts(1,1): error TS2307: Cannot find module './gone' or" }),
    null,
  )
  assert.equal(notAboutTheCode({ code: 2, output: 'a.ts(1,1): error TS2322: Type' }), null)
})

test('one check at a time, and a turn left by a dead process is taken', async () => {
  const file = path.join(folder, 'turn.lock')
  const giveBack = await takeTurn(file, { waitMs: 0 })

  assert.equal(await takeTurn(file, { waitMs: 20, stepMs: 5 }), null)
  giveBack()
  const { pid } = spawnSync('true')

  writeFileSync(file, String(pid))
  const next = await takeTurn(file, { waitMs: 1000, stepMs: 5 })

  assert.ok(next)
  next()
  assert.ok(!existsSync(file))
})

test('only the folders a check runs in, and without packages, get them', () => {
  const root = path.join(folder, 'clone')
  const steps = [{ name: 'format' }, { cwd: 'apps/backend' }, { cwd: 'apps/backend' }]

  mkdirSync(path.join(root, 'apps/backend'), { recursive: true })
  assert.deepEqual(notInstalled(steps, root), ['.', 'apps/backend'])
  mkdirSync(path.join(root, 'node_modules'))
  assert.deepEqual(notInstalled(steps, root), ['apps/backend'])
  assert.deepEqual(notInstalled([], root), [])
})
