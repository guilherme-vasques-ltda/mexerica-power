import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { mock, test } from 'node:test'

import { fixture, git, write } from './__fixtures__/repo.ts'

const real = await import('../../project-workspaces/git.ts')
let failing = false

// The real Git refuses an unknown option: only the command that reads the patches fails.
mock.module('../../project-workspaces/git.ts', {
  namedExports: {
    ...real,
    gitArgs: (root: string, args: string[]) =>
      real.gitArgs(
        root,
        failing && args.includes('-U3')
          ? [...args.slice(0, 1), '--no-such-option', ...args.slice(1)]
          : args,
      ),
  },
})
const { guestView } = await import('./view.ts')

test('a Git failure while reading the changes publishes nothing', async (t) => {
  const { record, root, worktreeRoot, site } = await fixture(t)
  const repository = async () =>
    (await readdir(path.join(root, '.git'), { recursive: true })).sort()

  git(root, 'config', 'core.splitIndex', 'true')
  git(worktreeRoot, 'update-index', '--split-index')
  await write(
    site,
    Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`${i}.txt`, `${i}\n`])),
  )
  await write(site, { 'app.txt': 'new\n' })
  const before = await repository()

  failing = true
  await assert.rejects(guestView(record))
  failing = false
  assert.deepEqual(await repository(), before)

  // Over the size limit is not a failure: the names are published without their content.
  await write(
    site,
    Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [`big-${i}.txt`, `${'x'.repeat(990)}\n`.repeat(1000)]),
    ),
  )
  const view = await guestView(record)

  assert.ok(view.state === 'ready')
  assert.equal(view.files.length, 23)
  assert.ok(view.files.some((file) => file.omitted === 'tooLarge'))
})
