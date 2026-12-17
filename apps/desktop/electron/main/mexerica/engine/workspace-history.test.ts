import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { commandHistory } from './workspace-history.ts'
import { workspaceUndoStore } from './workspace-undo.ts'

test(
  'history is local, scoped, cancellable and contains no terminal output or undo data',
  {
    skip: !['linux', 'darwin'].includes(process.platform),
  },
  async (t) => {
    const app = await realpath(await mkdtemp(path.join(tmpdir(), 'history-')))
    const scope = { owner: 'owner', team: 'team', chat: 'chat', device: 'desktop' }
    const event = {
      owner: 'owner',
      device: 'desktop',
      command: 'git status',
      root: '/project',
      timeoutMs: 30000,
      hash: 'a'.repeat(64),
      git: true,
    }
    let stopped = false

    t.after(() => rm(app, { recursive: true, force: true }))
    const history = commandHistory(app, scope)
    const undo = workspaceUndoStore(app, scope.owner, scope.team, scope.chat)

    await undo.set('undo-only', 'unrelated')
    await history.record({
      ...event,
      state: 'running',
      cancel: () => {
        stopped = true
      },
    })
    const [row] = await history.list()

    assert.equal(row.command, event.command)
    assert.equal(row.state, 'running')
    assert.equal(JSON.stringify(row).includes('unrelated'), false)
    for (const change of [
      { owner: 'guest' },
      { team: 'other' },
      { chat: 'other' },
      { device: 'remote' },
    ]) {
      const other = commandHistory(app, { ...scope, ...change })

      assert.deepEqual(await other.list(), [])
      assert.equal(other.cancel(row.id), false)
    }
    assert.equal(history.cancel(row.id), true)
    assert.equal(stopped, true)
    const result = { ...event, state: 'completed' as const, exitCode: 7, output: 'not persisted' }

    await history.record(result)
    const restarted = commandHistory(app, scope)
    const saved = await restarted.list()

    assert.equal(saved.length, 1)
    assert.equal(saved[0].exitCode, 7)
    assert.ok(!JSON.stringify(saved).includes(result.output))
    assert.equal(restarted.cancel(row.id), false)
    await undo.eraseConversation()
    assert.deepEqual(await restarted.list(), [])
  },
)
