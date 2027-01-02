import assert from 'node:assert/strict'
import { appendFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'

import { fixture, git, write } from './__fixtures__/repo.ts'
import { MAX_BODY_BYTES, guestView } from './view.ts'

test('ignored files never leave the computer', async (t) => {
  const { record, worktreeRoot, home } = await fixture(t)
  const site = path.join(worktreeRoot, 'apps/site')

  await appendFile(path.join(site, 'app.txt'), 'a visible change\n')
  for (const name of ['tracked.log', '.env', 'nested/private.txt', 'notes.mine'])
    await appendFile(path.join(site, name), 'changed SECRET-MARK\n')
  await appendFile(path.join(worktreeRoot, 'apps/other/outside.txt'), 'changed SECRET-MARK\n')
  await rm(path.join(site, 'gone.log'))
  // Renamed out of an ignored folder, and renamed in from outside the project.
  await rename(path.join(site, 'build/old.txt'), path.join(site, 'moved.txt'))
  await rename(path.join(worktreeRoot, 'apps/other/incoming.txt'), path.join(site, 'incoming.txt'))
  await write(site, {
    'segredo.log': 'SECRET-MARK\n',
    'new.mine': 'SECRET-MARK\n',
    id_rsa: 'SECRET-MARK\n',
    'new.txt': 'hello\n',
  })
  git(worktreeRoot, 'add', '-A')

  const view = await guestView(record)

  assert.equal(view.state, 'ready')
  assert.ok(view.state === 'ready')
  assert.deepEqual(view.files.map((file) => file.path).sort(), ['app.txt', 'new.txt'])
  assert.doesNotMatch(JSON.stringify(view.files), /SECRET-MARK|apps\//)
  // tracked.log, gone.log, the moves out of build/ and from outside the project, .env, nested,
  // notes.mine, new.mine, id_rsa.
  assert.equal(view.hidden, 9)
  assert.match(view.digest, /^[a-f0-9]{64}$/)

  await writeFile(path.join(site, 'app.txt'), 'another\n')
  const next = await guestView(record)

  assert.ok(next.state === 'ready' && next.digest !== view.digest)

  // A Git failure publishes nothing: no list, not even a shorter one.
  await writeFile(path.join(home, '.gitconfig'), '[broken\n')
  await assert.rejects(guestView(record))
})

test('the published version stays under the server limit', async (t) => {
  const { record, worktreeRoot } = await fixture(t)
  const files = Object.fromEntries(
    Array.from({ length: 8 }, (_, i) => [`big-${i}.txt`, `${'x'.repeat(100)}\n`.repeat(1500)]),
  )

  await write(path.join(worktreeRoot, 'apps/site'), files)
  const view = await guestView(record)

  assert.ok(view.state === 'ready')
  assert.equal(view.files.length, 8)
  assert.ok(Buffer.byteLength(JSON.stringify({ files: view.files })) <= MAX_BODY_BYTES)
  assert.ok(view.files.some((file) => file.omitted === 'tooLarge' && !file.patch))
  assert.ok(view.files.some((file) => file.patch))
})
