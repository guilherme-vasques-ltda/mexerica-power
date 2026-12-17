import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import type { SpawnOptions } from 'node:child_process'

test(
  'reports a generic refusal without trying another launcher if isolation setup fails',
  { skip: process.platform !== 'linux' || process.arch !== 'x64' || process.getuid?.() === 0 },
  async (t) => {
    const calls: string[] = []

    t.mock.module('node:child_process', {
      namedExports: {
        spawn(file: string, _args: string[], options: SpawnOptions) {
          calls.push(file)
          assert.equal(file, '/usr/bin/unshare')

          return spawn(file, ['--workspace-command-test-unsupported-option'], options)
        },
      },
    })
    const { runWorkspaceCommand } = await import('./workspace-command-run.ts')
    const root = await fs.mkdtemp(path.join(await fs.realpath(tmpdir()), 'workspace-command-test-'))

    try {
      await assert.rejects(
        runWorkspaceCommand({
          root,
          command: 'printf ran > marker',
          timeoutMs: 5_000,
          signal: new AbortController().signal,
        }),
        { message: 'WORKSPACE_COMMAND_UNAVAILABLE' },
      )
      assert.deepEqual(calls, ['/usr/bin/unshare'])
      assert.deepEqual(await fs.readdir(root), [])
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  },
)
