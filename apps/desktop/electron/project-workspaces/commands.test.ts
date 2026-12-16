// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { commandDraft, resolveExecutable } from './commands.ts'

const draft = { name: 'Node', executable: 'node', cwd: '.', autoStart: false, keepRunning: false }

test('permits script arguments while blocking interpreter evaluation and Windows batch wrappers', () => {
  assert.deepEqual(commandDraft({ ...draft, args: ['server.js', '-p', '3000'] }).args, [
    'server.js',
    '-p',
    '3000',
  ])
  for (const args of [['-p', 'expression'], ['--eval=expression'], ['inspect', '-e', 'expression']])
    assert.throws(() => commandDraft({ ...draft, args }), /Invalid project command/)
  assert.throws(
    () => commandDraft({ ...draft, executable: 'pnpm.cmd', args: ['dev'] }),
    /native executable/,
  )
})

test(
  'validates the canonical target while invoking a symlink with its original argv[0]',
  { skip: process.platform === 'win32' },
  async (t) => {
    const temp = await mkdtemp(path.join(os.tmpdir(), 'mep-shim-'))

    t.after(() => rm(temp, { recursive: true, force: true }))
    const alias = path.join(temp, 'project-shim')

    await symlink(process.execPath, alias)
    const resolved = await resolveExecutable('project-shim', { PATH: temp })

    assert.equal(resolved.file, alias)
    assert.equal(resolved.target, await realpath(process.execPath))
    assert.equal(
      execFileSync(resolved.file, ['-p', 'process.argv0'], { encoding: 'utf8' }).trim(),
      alias,
    )
  },
)

test('reports Windows installs that expose only batch shims', async (t) => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'mep-batch-'))

  t.after(() => rm(temp, { recursive: true, force: true }))
  await writeFile(path.join(temp, 'pnpm.cmd'), '')
  await assert.rejects(resolveExecutable('pnpm', { PATH: temp }, 'win32'), /native .exe/)
})
