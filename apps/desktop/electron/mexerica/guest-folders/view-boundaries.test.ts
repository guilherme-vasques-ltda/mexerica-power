import assert from 'node:assert/strict'
import { appendFile, copyFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'

import { fixture, git, lines, write } from './__fixtures__/repo.ts'
import { guestView } from './view.ts'

async function published(record: Parameters<typeof guestView>[0]) {
  const view = await guestView(record)

  assert.ok(view.state === 'ready')

  return { paths: view.files.map((file) => file.path).sort(), text: JSON.stringify(view.files) }
}

const outside = { 'apps/other/shared.txt': lines('SECRET-MARK shared') }

for (const edit of ['', 'one more line\n'])
  test(`a file from outside copied over an existing one stays${edit ? ', edited' : ''}`, async (t) => {
    const { record, site } = await fixture(t, outside)

    for (const name of ['app.txt', 'plain.txt']) {
      await copyFile(path.join(site, '../other/shared.txt'), path.join(site, name))
      await appendFile(path.join(site, name), edit)
    }

    assert.deepEqual((await published(record)).paths, [])
  })

test('editing a file that has a twin outside the folder still publishes it', async (t) => {
  const twin = lines('common settings')
  const { record, site } = await fixture(t, {
    'apps/other/settings.txt': twin,
    'apps/site/settings.txt': twin,
  })

  await appendFile(path.join(site, 'settings.txt'), 'a local change\n')
  await appendFile(path.join(site, 'plain.txt'), 'a local change\n')

  assert.deepEqual((await published(record)).paths, ['plain.txt', 'settings.txt'])
})

test('nothing inside a nested repository is sent, tracked or not', async (t) => {
  const { record, site } = await fixture(t, {
    'apps/site/lib/old.txt': lines('library'),
    'apps/site/lib/gone.txt': 'library file\n',
    'apps/site/vendor/deep/kept.txt': lines('vendored'),
  })
  const elsewhere = path.join(path.dirname(record.worktreeRoot), 'elsewhere.git')

  git(path.join(site, 'lib'), 'init', '-b', 'main')
  // A `.git` file, as a submodule or a linked copy has.
  git(path.join(site, 'vendor'), 'init', '-b', 'main', `--separate-git-dir=${elsewhere}`)
  await appendFile(path.join(site, 'lib/old.txt'), 'SECRET-MARK\n')
  await rm(path.join(site, 'lib/gone.txt'))
  await appendFile(path.join(site, 'vendor/deep/kept.txt'), 'SECRET-MARK\n')
  await write(site, {
    'lib/new.txt': 'SECRET-MARK\n',
    'vendor/deep/new.txt': 'SECRET-MARK\n',
    'fine.txt': 'hello\n',
  })
  const { paths, text } = await published(record)

  assert.deepEqual(paths, ['fine.txt'])
  assert.doesNotMatch(text, /SECRET-MARK/)
})

test('a split index leaves nothing new in the repository', async (t) => {
  const { record, root, worktreeRoot, site } = await fixture(t)

  git(root, 'config', 'core.splitIndex', 'true')
  git(worktreeRoot, 'update-index', '--split-index')
  const repository = async () =>
    (await readdir(path.join(root, '.git'), { recursive: true })).sort()

  await writeFile(path.join(site, 'app.txt'), 'new\n')
  // Enough new files for Git to write a new shared index, not only a difference.
  await write(
    site,
    Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`${i}.txt`, `${i}\n`])),
  )
  const before = await repository()

  assert.equal((await published(record)).paths.length, 13)
  assert.deepEqual(await repository(), before)
})
