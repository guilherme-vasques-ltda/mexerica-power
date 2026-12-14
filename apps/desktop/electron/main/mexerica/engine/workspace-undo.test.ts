import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { workspaceEdits } from './workspace-edits.ts'
import { workspaceUndoStore } from './workspace-undo.ts'

import type { EditHost } from './workspace-edits.ts'
import type { TestContext } from 'node:test'

const linuxTest = (name: string, run: (t: TestContext) => Promise<void>) =>
  test(name, { skip: process.platform !== 'linux' }, run)
const week = 7 * 24 * 60 * 60 * 1000
const scope = {
  owner: 'test-owner',
  actor: 'test-owner',
  team: 'test-team',
  chat: 'test-chat',
  turn: 'test-turn',
  device: 'test-device',
  deviceOwner: 'test-owner',
  folder: '01234567-89ab-cdef-0123-456789abcdef',
  offerHash: 'a'.repeat(64),
  requestId: 'workspace-change',
  mode: 'automatic',
  turnOrigin: 'owner',
} as const
const request = { operation: 'write', path: 'test.txt', input: { content: 'updated\n' } } as const
const store = (app: string) => workspaceUndoStore(app, scope.owner, scope.team, scope.chat)

function deferred() {
  let release!: () => void
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })

  return { promise, release }
}

function fixture(t: TestContext) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'workspace-undo-'))
  const app = path.join(root, 'app')
  const project = path.join(root, 'project')
  const file = path.join(project, request.path)
  const directory = path.join(app, 'engine-undo-v1')

  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(app, { mode: 0o700 })
  mkdirSync(project, { mode: 0o700 })
  writeFileSync(file, 'original\n', { mode: 0o640 })
  chmodSync(file, 0o640)

  const read = async () => ({
    text: readFileSync(file, 'utf8'),
    mode: statSync(file).mode & 0o777,
  })
  const host = (): EditHost => ({
    backup: store(app),
    current: () => scope,
    read,
    plan: async (_operation, _before, input) =>
      'content' in input ? input.content : input.newText,
    classify: () => 'safe-to-display',
    approve: async ({ hash }) => ({ hash, user: scope.owner }),
    apply: async (_path, before, after) => {
      assert.deepEqual(await read(), before)
      assert.ok(after)
      writeFileSync(file, after.text)
      chmodSync(file, after.mode)
    },
  })

  return { root, app, project, file, directory, host }
}

linuxTest(
  'persists private undo outside the project and restores content and mode after reopening',
  async (t) => {
    const { app, directory, file, project, host } = fixture(t)
    const result = await workspaceEdits(host()).perform(request)
    const [name] = readdirSync(directory)

    assert.match(name, /^[a-f0-9]{64}-[a-f0-9]{64}$/u)
    assert.equal(statSync(directory).mode & 0o777, 0o700)
    assert.equal(statSync(path.join(directory, name)).mode & 0o777, 0o600)
    assert.equal(statSync(path.join(directory, name)).nlink, 1)
    assert.deepEqual(readdirSync(project), [request.path])
    assert.equal(readFileSync(file, 'utf8'), request.input.content)
    const reopen = `
      import assert from 'node:assert/strict'
      import { chmodSync, readFileSync, statSync, writeFileSync } from 'node:fs'
      import { workspaceEdits } from ${JSON.stringify(new URL('./workspace-edits.ts', import.meta.url).href)}
      import { workspaceUndoStore } from ${JSON.stringify(new URL('./workspace-undo.ts', import.meta.url).href)}
      const [app, file, requestId] = process.argv.slice(1)
      const scope = ${JSON.stringify(scope)}
      const read = () => ({ text: readFileSync(file, 'utf8'), mode: statSync(file).mode & 0o777 })
      await workspaceEdits({
        backup: workspaceUndoStore(app, scope.owner, scope.team, scope.chat),
        current: () => scope,
        classify: () => 'safe-to-display',
        read: async () => read(),
        apply: async (path, before, after) => {
          assert.equal(path, ${JSON.stringify(request.path)})
          assert.deepEqual(read(), before)
          writeFileSync(file, after.text)
          chmodSync(file, after.mode)
        },
      }).undo(requestId)
    `

    execFileSync(process.execPath, [
      '--input-type=module',
      '-e',
      reopen,
      app,
      file,
      result.requestId,
    ])
    assert.deepEqual(await host().read(request.path), { text: 'original\n', mode: 0o640 })
    await assert.rejects(workspaceEdits(host()).undo(result.requestId))
  },
)

linuxTest(
  'refuses another owner and isolates owner, team and chat during reads and erasure',
  async (t) => {
    const { app, file, host } = fixture(t)
    const first = store(app)
    const other = [
      workspaceUndoStore(app, 'other-owner', scope.team, scope.chat),
      workspaceUndoStore(app, scope.owner, 'other-team', scope.chat),
      workspaceUndoStore(app, scope.owner, scope.team, 'other-chat'),
    ]

    await first.set('shared-key', 'owner only')
    for (const second of other) {
      assert.equal(await second.get('shared-key'), null)
      await second.delete('shared-key')
      await second.set('shared-key', 'another scope')
    }
    const { requestId } = await workspaceEdits(host()).perform(request)
    const guest = host()

    guest.current = () => ({
      ...scope,
      actor: 'other-owner',
      owner: 'other-owner',
      deviceOwner: 'other-owner',
    })
    guest.backup = other[0]
    await assert.rejects(workspaceEdits(guest).undo(requestId))
    assert.equal(readFileSync(file, 'utf8'), request.input.content)
    assert.equal(await first.get('shared-key'), 'owner only')
    await first.eraseConversation()
    await assert.rejects(workspaceEdits(host()).undo(requestId))
    assert.equal(await first.get('shared-key'), null)
    for (const second of other) assert.equal(await second.get('shared-key'), 'another scope')
  },
)

linuxTest(
  'expires at seven days without extending retention and prunes unopened chats',
  async (t) => {
    const { app, directory } = fixture(t)
    const first = store(app)
    const second = workspaceUndoStore(app, scope.owner, scope.team, 'unopened')
    const now = Date.now()

    t.mock.method(Date, 'now', () => now)
    await first.set('expired', 'old')
    const [oldName] = readdirSync(directory)
    const oldFile = path.join(directory, oldName)

    utimesSync(oldFile, new Date(now - week + 60_000), new Date(now - week + 60_000))
    await first.set('expired', 'updated')
    assert.equal(await first.get('expired'), 'updated')
    await second.set('stale', 'old')
    const staleName = readdirSync(directory).find((name) => name !== oldName)

    assert.ok(staleName)
    const staleFile = path.join(directory, staleName)

    utimesSync(staleFile, new Date(now - week), new Date(now - week))
    await second.set('fresh', 'keep')
    const orphan = path.join(directory, `${oldName}.tmp`)

    writeFileSync(orphan, 'interrupted', { mode: 0o600 })
    t.mock.method(Date, 'now', () => now + 60_000)
    assert.equal(await first.get('expired'), null)
    assert.ok(!readdirSync(directory).includes(oldName))
    await first.prune()
    assert.ok(!readdirSync(directory).includes(staleName))
    assert.ok(!readdirSync(directory).includes(path.basename(orphan)))
    assert.equal(await second.get('fresh'), 'keep')
  },
)

linuxTest(
  'conversation erasure clears queued writes and prevents stale edits from recreating backups',
  async (t) => {
    const { app, directory, file, host } = fixture(t)
    const first = store(app)
    const second = store(app)
    const planned = deferred()
    const proceed = deferred()
    const editing = host()

    editing.plan = async () => {
      planned.release()
      await proceed.promise

      return request.input.content
    }
    const performing = workspaceEdits(editing).perform(request)

    await planned.promise
    await Promise.all([
      first.set('one', 'queued'),
      second.set('two', 'queued'),
      first.eraseConversation(),
    ])
    proceed.release()
    await assert.rejects(performing)
    await assert.rejects(second.set('one', 'late'))
    await assert.rejects(store(app).set('one', 'reopened'))
    await second.eraseConversation()
    assert.deepEqual(readdirSync(directory), [])
    assert.equal(readFileSync(file, 'utf8'), 'original\n')
  },
)

linuxTest('fails closed on linked directories, linked records or permissive storage', async (t) => {
  const { root, app, directory, file } = fixture(t)
  const backup = store(app)
  const alias = path.join(root, 'alias')

  symlinkSync(app, alias)
  await assert.rejects(store(alias).set('linked', 'must not write'))
  symlinkSync(path.dirname(file), directory)
  await assert.rejects(backup.set('linked', 'must not write'))
  assert.deepEqual(readdirSync(path.dirname(file)), [request.path])
  rmSync(directory)
  await backup.set('linked', 'backup')
  const [name] = readdirSync(directory)
  const record = path.join(directory, name)

  chmodSync(directory, 0o755)
  await assert.rejects(backup.get('linked'))
  chmodSync(directory, 0o700)
  chmodSync(record, 0o644)
  await assert.rejects(backup.get('linked'))
  rmSync(record)
  for (const makeLink of [symlinkSync, linkSync]) {
    const original = statSync(file)

    makeLink(file, record)
    await assert.rejects(backup.get('linked'))
    await assert.rejects(backup.set('linked', 'replacement'))
    await assert.rejects(backup.delete('linked'))
    assert.equal(statSync(file).nlink, original.nlink + Number(makeLink === linkSync))
    assert.equal(readFileSync(file, 'utf8'), 'original\n')
    rmSync(record)
  }
})
