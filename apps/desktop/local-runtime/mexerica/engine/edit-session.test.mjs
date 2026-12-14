import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { desktopEditor } from '../../../electron/main/mexerica/engine/workspace-edit-host.ts'
import { workspaceTools } from '../../../electron/main/mexerica/engine/workspace-tools.ts'

const directory = process.env.MEXERICA_TEST_EDIT_RESOURCES

test(
  'a confirmed edit uses the offline Pi worker, applies once and restores text and mode',
  {
    skip:
      !directory || process.platform !== 'linux' ? 'Requires staged Linux edit resources' : false,
  },
  async (t) => {
    const root = await mkdtemp(path.join(tmpdir(), 'editor-project-'))
    const file = path.join(root, 'task.sh')

    t.after(() => rm(root, { recursive: true, force: true }))
    await writeFile(file, 'echo old\n', { mode: 0o750 })
    const instance = 'engine-' + randomUUID()
    const identity = { owner: 'owner', device: 'desktop', server: 'https://example.invalid' }
    const runtime = 'local_owner_desktop_mexerica-engine_' + instance
    const folder = randomUUID()
    const turn = randomUUID()
    const tools = ['read', 'ls', 'find', 'grep', 'edit', 'write']
    const hash = createHash('sha256')
      .update(JSON.stringify([2, 'owner', 'team', 'bot', turn, runtime, folder, tools]))
      .digest('hex')
    const encoded = JSON.stringify({ version: 2, tools, folder, turn, hash })
    const scope = {
      owner: 'owner',
      device: 'desktop',
      deviceOwner: 'owner',
      actor: 'owner',
      team: 'team',
      chat: 'bot',
      folder,
      turn,
      offerHash: hash,
      mode: 'automatic',
      turnOrigin: 'owner',
    }
    const appRoot = await mkdtemp(path.join(tmpdir(), 'editor-profile-'))

    t.after(() => rm(appRoot, { recursive: true, force: true }))
    const summaries = []
    let granted = false
    let asked = 0
    const settings = {
      directory,
      root,
      appRoot,
      authority: () => scope,
      classify: () => 'safe-to-display',
      summarize: (summary) => summaries.push(summary),
      approve: async (card) => {
        asked++
        assert.equal(card.path, 'task.sh')
        assert.match(card.diff, /echo old/u)
        assert.match(card.diff, /echo new/u)

        return granted ? { user: 'owner', hash: card.hash } : null
      },
    }

    assert.throws(() => desktopEditor({ ...settings, appRoot: root }))
    const host = desktopEditor(settings)
    let live = true
    const auth = t.mock.method(globalThis, 'fetch', async (_url, init) => {
      const { params } = JSON.parse(init.body)

      assert.equal(params.name, 'engine_authorize')
      assert.equal(params.arguments.hash, hash)
      assert.ok(!init.body.includes('echo'))

      return Response.json({
        id: 1,
        jsonrpc: '2.0',
        result: { structuredContent: { authorized: live, hash, action: params.arguments.action } },
      })
    })
    const context = {
      instance,
      identity,
      team: 'team',
      chat: 'bot',
      token: () => 'fixture',
      workspace: () => ({ folder, change: host.change }),
    }

    assert.throws(() => workspaceTools(encoded, { ...context, workspace: () => ({ folder }) }))
    const { tools: available } = workspaceTools(encoded, context)
    const edit = available.find((entry) => entry.name === 'edit')
    const write = available.find((entry) => entry.name === 'write')
    const input = { path: 'task.sh', oldText: 'echo old', newText: 'echo new' }
    const signal = new AbortController().signal

    await assert.rejects(edit.run(input, signal))
    assert.equal(await readFile(file, 'utf8'), 'echo old\n')
    assert.deepEqual(await readdir(appRoot), [])
    granted = true
    assert.equal(await edit.run(input, signal), '{"applied":true}')
    assert.equal(await readFile(file, 'utf8'), 'echo new\n')
    assert.equal(asked, 2)
    assert.equal(summaries.length, 1)
    await assert.rejects(edit.run(input, signal))
    assert.equal((await readdir(path.join(appRoot, 'engine-undo-v1'))).length, 1)
    await desktopEditor(settings).undo(summaries[0].requestId, signal)
    assert.equal(await readFile(file, 'utf8'), 'echo old\n')
    assert.equal((await stat(file)).mode & 0o777, 0o750)
    await write.run({ path: 'note.txt', content: 'text' }, signal)
    assert.equal(await readFile(path.join(root, 'note.txt'), 'utf8'), 'text')
    assert.equal(asked, 2)
    await host.undo(summaries[1].requestId, signal)
    await assert.rejects(stat(path.join(root, 'note.txt')), { code: 'ENOENT' })
    live = false
    await assert.rejects(write.run({ path: 'never.txt', content: 'text' }, signal))
    await assert.rejects(stat(path.join(root, 'never.txt')), { code: 'ENOENT' })
    assert.ok(auth.mock.callCount() >= 7)
  },
)
