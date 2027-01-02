import assert from 'node:assert/strict'
import { appendFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'

import { fixture, git, lines, write } from './__fixtures__/repo.ts'
import { guestView } from './view.ts'

async function published(record: Parameters<typeof guestView>[0]) {
  const view = await guestView(record)

  assert.ok(view.state === 'ready')

  return { paths: view.files.map((file) => file.path).sort(), text: JSON.stringify(view.files) }
}

const content = lines('SECRET-MARK origin')
// Where each kind of protected file lives, from the root of the copy.
const origins = {
  outside: 'apps/other/source.txt',
  ignored: 'apps/site/source.log',
  secret: 'apps/site/.env.source',
}
const commit = (root: string, name: string) => {
  git(root, 'add', '-f', '-A', '--', name)
  git(root, 'commit', '-qm', 'step')
}
// When the protected content is the one to copy: each leaves it in a single state, or in the base.
const moments = {
  base: async () => {},
  'a later commit': async (root: string, name: string) => commit(root, name),
  'the index only': async (root: string, name: string) => {
    git(root, 'add', '-f', '--', name)
    await rm(path.join(root, name))
  },
  'the disk only': async () => {},
  'a commit, deleted later': async (root: string, name: string) => {
    commit(root, name)
    await rm(path.join(root, name))
    commit(root, name)
  },
}

for (const [origin, name] of Object.entries(origins))
  for (const [moment, reach] of Object.entries(moments))
    for (const destination of ['new.txt', 'app.txt'])
      for (const edit of ['', 'one more line\n'])
        test(`${origin} content from ${moment} stays, copied to ${destination}${edit ? ' and edited' : ''}`, async (t) => {
          const { record, worktreeRoot, site } = await fixture(
            t,
            moment === 'base' ? { [name]: content } : {},
          )

          if (moment !== 'base') await write(worktreeRoot, { [name]: content })
          await reach(worktreeRoot, name)
          await writeFile(path.join(site, destination), content + edit)
          await write(site, { 'fine.txt': 'hello\n' })
          const { paths, text } = await published(record)

          assert.ok(paths.includes('fine.txt'))
          assert.ok(!paths.includes(destination), `${destination} was published`)
          assert.doesNotMatch(text, /SECRET-MARK origin/)
        })

test('a whole outside file added to a longer one keeps it on the computer', async (t) => {
  const { record, site } = await fixture(t, {
    'apps/other/source.txt': content,
    'apps/site/long.txt': lines('a long file of its own').repeat(4),
  })

  await appendFile(path.join(site, 'long.txt'), content)

  assert.deepEqual((await published(record)).paths, [])
})

test('what a file already had at the base does not count against it', async (t) => {
  const shared = lines('settings everyone has')
  const { record, site } = await fixture(t, {
    'apps/other/settings.txt': shared,
    'apps/site/settings.txt': shared,
    'apps/site/.env.shared': shared,
  })

  await appendFile(path.join(site, 'settings.txt'), 'a local change\n')

  assert.deepEqual((await published(record)).paths, ['settings.txt'])
})

test('an outside file that looks like the one it replaces stays', async (t) => {
  const { record, site } = await fixture(t, {
    'apps/site/package.txt': `${lines('shared settings')}name: site\n`,
    'apps/other/package.txt': `${lines('shared settings')}name: SECRET-MARK\n`,
  })

  await writeFile(path.join(site, 'package.txt'), `${lines('shared settings')}name: SECRET-MARK\n`)

  assert.deepEqual((await published(record)).paths, [])
})
