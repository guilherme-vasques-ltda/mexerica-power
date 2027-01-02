import assert from 'node:assert/strict'
import { appendFile, copyFile, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'

import { fixture, git, lines, write } from './__fixtures__/repo.ts'
import { guestView } from './view.ts'

async function publishable(record: Parameters<typeof guestView>[0]) {
  const view = await guestView(record)

  assert.ok(view.state === 'ready')

  return {
    view,
    paths: view.files.map((file) => file.path).sort(),
    text: JSON.stringify(view.files),
  }
}

for (const edit of ['', 'one more line\n'])
  test(`a file renamed without git add keeps its protection${edit ? ', edited' : ''}`, async (t) => {
    const { record, worktreeRoot, site } = await fixture(t)
    const moves = [
      ['.env', 'config.txt'],
      ['tracked.log', 'notes.txt'],
      ['../other/incoming.txt', 'incoming.txt'],
    ]

    for (const [from, to] of moves) {
      await rename(path.join(site, from!), path.join(site, to!))
      await appendFile(path.join(site, to!), edit)
    }
    await write(site, { 'new.txt': 'hello\n' })
    const own = () => [
      git(worktreeRoot, 'diff', '--cached', '--name-status'),
      git(worktreeRoot, 'count-objects'),
    ]
    const before = own()
    const { paths, text, view } = await publishable(record)

    assert.deepEqual(paths, ['new.txt'])
    assert.doesNotMatch(text, /SECRET-MARK|tracked but/)
    assert.equal(view.hidden, 3)
    // The person's own index and objects stay as they were.
    assert.deepEqual(own(), before)
  })

test('a copy of a protected file that is still there stays on the computer', async (t) => {
  const { record, site } = await fixture(t)

  await copyFile(path.join(site, '.env'), path.join(site, 'config.txt'))
  await copyFile(path.join(site, '../other/incoming.txt'), path.join(site, 'incoming.txt'))

  assert.deepEqual((await publishable(record)).paths, [])
})

test('protected lines hold a file back when Git cannot link it to its origin', async (t) => {
  const { record, root, site } = await fixture(t)
  const rewritten = `${lines('all new')}TOKEN=ENV-SECRET-MARK\n`

  // Never tracked and ignored: the person's checkout still has it.
  await write(path.join(root, 'apps/site'), { 'local.log': 'password: SECRET-MARK-local\n' })
  await write(site, {
    'rewritten.txt': rewritten,
    'moved-log.txt': 'hello\npassword: SECRET-MARK-local\n',
    'fine.txt': 'hello\n',
  })
  await rm(path.join(site, '.env'))
  await appendFile(path.join(site, 'app.txt'), 'TOKEN=ENV-SECRET-MARK\n')
  const { paths, text } = await publishable(record)

  assert.deepEqual(paths, ['fine.txt'])
  assert.doesNotMatch(text, /SECRET-MARK/)
})

for (const condition of ['gitdir', 'gitdir-source', 'onbranch'])
  test(`a file ignored by a conditional setting (${condition}) stays on the computer`, async (t) => {
    const { record, root, home, site } = await fixture(t)
    const when = {
      gitdir: `gitdir:${path.dirname(root)}/`,
      // Matches the person's checkout only, not the linked copy.
      'gitdir-source': `gitdir:${root}/.git`,
      onbranch: 'onbranch:mep/task',
    }[condition]

    await appendFile(
      path.join(home, '.gitconfig'),
      `[includeIf "${when!.replaceAll('\\', '/')}"]\n  path = conditional\n`,
    )
    await write(home, {
      conditional: '[core]\n  excludesFile = ~/conditional-ignore\n',
      'conditional-ignore': '*.cond\n',
    })
    await write(site, { 'keys.cond': 'SECRET-MARK\n', 'fine.txt': 'hello\n' })

    assert.deepEqual((await publishable(record)).paths, ['fine.txt'])
  })

test('a rule removed in the copy does not uncover a file', async (t) => {
  const { record, worktreeRoot, site } = await fixture(t)

  await writeFile(path.join(worktreeRoot, '.gitignore'), 'build/\n')
  await appendFile(path.join(site, 'tracked.log'), 'SECRET-MARK\n')
  await write(site, { 'fresh.log': 'SECRET-MARK\n' })

  assert.doesNotMatch((await publishable(record)).text, /SECRET-MARK|\.log/)
})

test('links, nested repositories and deleted content are not sent', async (t) => {
  const { record, site } = await fixture(t, {
    'apps/site/old-notes.txt': 'the old password was SECRET-MARK\n',
  })

  await rm(path.join(site, 'old-notes.txt'))
  await rm(path.join(site, 'plain.txt'))
  await symlink('/SECRET-MARK/outside', path.join(site, 'plain.txt'))
  await symlink('/SECRET-MARK/elsewhere', path.join(site, 'link.txt'))
  git(site, 'add', 'link.txt')
  await write(site, { 'vendor/file.txt': 'hello\n' })
  git(path.join(site, 'vendor'), 'init', '-b', 'main')
  git(path.join(site, 'vendor'), 'add', '.')
  git(
    path.join(site, 'vendor'),
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@x.invalid',
    'commit',
    '-qm',
    'x',
  )
  const { paths, text, view } = await publishable(record)

  assert.deepEqual(paths, ['old-notes.txt'])
  assert.doesNotMatch(text, /SECRET-MARK|Subproject/)
  assert.equal(view.files[0]?.status, 'deleted')
  assert.equal(view.files[0]?.patch, undefined)
  assert.equal(await readFile(path.join(site, 'vendor/file.txt'), 'utf8'), 'hello\n')
})

test('a binary file never shows content, whatever the attributes say', async (t) => {
  const { record, site } = await fixture(t, {
    'apps/site/.gitattributes': '*.bin diff\n',
    'apps/site/data.bin': '\0\nkept\n',
  })

  await appendFile(path.join(site, 'data.bin'), 'SECRET-MARK\n')
  const { paths, text } = await publishable(record)

  assert.deepEqual(paths, ['data.bin'])
  assert.doesNotMatch(text, /SECRET-MARK/)
})
