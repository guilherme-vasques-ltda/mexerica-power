import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const load = createRequire(import.meta.url)
const native = process.argv[2] && load(path.resolve(process.argv[2]))
const raced = process.argv[3] && load(path.resolve(process.argv[3]))
const old = { text: 'before\n', mode: 0o640 }
const next = { text: 'after\n', mode: 0o750 }
const refused = { message: 'WORKSPACE_MUTATION_REFUSED' }
const unknown = {
  code: 'WORKSPACE_MUTATION_OUTCOME_UNKNOWN',
  message: 'WORKSPACE_MUTATION_OUTCOME_UNKNOWN',
}

function project(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mac-mutation-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

test(
  'creates exclusively, swaps content and permissions, and undoes both operations',
  { skip: !native },
  (t) => {
    const root = project(t)
    fs.mkdirSync(path.join(root, 'src'))
    const file = 'src/file'
    assert.equal(native.inspect(root, file), null)
    native.apply(root, file, null, old)
    assert.deepEqual(native.inspect(root, file), old)
    assert.throws(() => native.apply(root, file, null, next), refused)
    assert.throws(() => native.apply(root, file, next, old), refused)
    native.apply(root, file, old, next)
    assert.deepEqual(native.inspect(root, file), next)
    native.apply(root, file, next, old)
    native.apply(root, file, old, null)
    assert.deepEqual(fs.readdirSync(path.join(root, 'src')), [])
  },
)

test(
  'rejects stale modes, symlinks, oversize, multiply linked files and traversal',
  { skip: !native },
  (t) => {
    const root = project(t)
    native.apply(root, 'file', null, old)
    assert.throws(() => native.apply(root, 'file', { ...old, mode: 0o600 }, next), refused)
    fs.symlinkSync('file', path.join(root, 'alias'))
    fs.linkSync(path.join(root, 'file'), path.join(root, 'other'))
    for (const relative of ['alias', 'file', 'other', '../outside', '/absolute', '.'])
      assert.throws(() => native.inspect(root, relative), refused)
    assert.throws(
      () => native.apply(root, 'new', null, { ...old, text: 'x'.repeat(32769) }),
      refused,
    )
    assert.throws(() => native.apply(root, 'new', null, { ...old, mode: 0o4755 }), refused)
    assert.equal(fs.readFileSync(path.join(root, 'file'), 'utf8'), old.text)
  },
)

for (const operation of ['edit', 'undo']) {
  for (const kind of ['file', 'symlink', 'hardlink', 'directory']) {
    test(
      `${operation} preserves a concurrent ${kind} at the selected name`,
      { skip: !raced },
      (t) => {
        const base = project(t)
        const root = path.join(base, 'project')
        const outside = path.join(base, 'outside')
        const replacement = path.join(root, 'replacement')
        const target = path.join(root, 'race')
        fs.mkdirSync(root)
        fs.writeFileSync(outside, 'unchanged')
        native.apply(root, 'race', null, old)
        if (kind === 'file') fs.writeFileSync(replacement, 'other')
        if (kind === 'symlink') fs.symlinkSync(outside, replacement)
        if (kind === 'hardlink') fs.linkSync(outside, replacement)
        if (kind === 'directory') fs.mkdirSync(replacement)
        const inode = fs.lstatSync(replacement).ino
        assert.throws(
          () => raced.apply(root, 'race', old, operation === 'edit' ? next : null),
          refused,
        )
        assert.equal(fs.lstatSync(target).ino, inode)
        assert.equal(fs.readFileSync(outside, 'utf8'), 'unchanged')
        assert.equal(fs.readFileSync(path.join(root, 'saved'), 'utf8'), old.text)
        assert.deepEqual(fs.readdirSync(root).sort(), ['race', 'saved'])
      },
    )
  }
}

for (const operation of ['create', 'edit', 'remove', 'rollback-edit', 'rollback-remove']) {
  test(
    `reports an uncertain ${operation} when the directory cannot be synced`,
    { skip: !raced },
    (t) => {
      const root = project(t)
      const rollback = operation.startsWith('rollback-')
      const name = rollback ? 'race-fail-sync.txt' : 'fail-sync.txt'
      const before = operation === 'create' ? null : old
      const after = operation.endsWith('remove') ? null : next

      if (before) native.apply(root, name, null, before)
      if (rollback) fs.writeFileSync(path.join(root, 'replacement'), 'other')
      assert.throws(() => raced.apply(root, name, before, after), unknown)
      const entries = fs.readdirSync(root)
      const staged = entries.find((entry) => entry.startsWith('.workspace-mutation-'))

      if (rollback || after) {
        assert.equal(
          fs.readFileSync(path.join(root, name), 'utf8'),
          rollback ? 'other' : after.text,
        )
      } else assert.ok(!entries.includes(name))
      const retained = rollback ? after : before

      if (retained) {
        assert.ok(staged)
        assert.equal(fs.readFileSync(path.join(root, staged), 'utf8'), retained.text)
      } else assert.equal(staged, undefined)
      if (rollback) assert.equal(fs.readFileSync(path.join(root, 'saved'), 'utf8'), old.text)
    },
  )
}

for (const rollback of [false, true]) {
  test(
    `reports uncertainty if syncing after ${rollback ? 'rollback ' : ''}unlink fails`,
    {
      skip: !raced,
    },
    (t) => {
      const root = project(t)
      const name = rollback ? 'race-fail-cleanup-sync.txt' : 'fail-cleanup-sync.txt'

      native.apply(root, name, null, old)
      if (rollback) fs.writeFileSync(path.join(root, 'replacement'), 'other')
      assert.throws(() => raced.apply(root, name, old, next), unknown)
      assert.deepEqual(fs.readdirSync(root).sort(), rollback ? [name, 'saved'] : [name])
      if (rollback) {
        assert.equal(fs.readFileSync(path.join(root, name), 'utf8'), 'other')
        assert.deepEqual(native.inspect(root, 'saved'), old)
      } else assert.deepEqual(native.inspect(root, name), next)
    },
  )
}
