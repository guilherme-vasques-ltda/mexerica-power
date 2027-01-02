import assert from 'node:assert/strict'
import { appendFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'

import { fixture, git, lines, write } from './__fixtures__/repo.ts'
import { guestView } from './view.ts'

async function published(record: Parameters<typeof guestView>[0], limit?: number) {
  const view = await guestView(record, limit)

  assert.ok(view.state === 'ready')

  return {
    view,
    paths: view.files.map((file) => file.path).sort(),
    // Names alone of files whose content stayed are no leak.
    text: JSON.stringify(view.files.map((file) => file.patch ?? '')),
    withContent: view.files.filter((file) => file.patch).map((file) => file.path),
  }
}

const content = lines('SECRET-MARK origin')
// Where each kind of protected file lives, from the root of the copy.
const origins = {
  outside: 'apps/other/source.txt',
  // Ignored by a rule of its own, which the person's checkout does not have.
  ignored: 'apps/site/source.private',
  secret: 'apps/site/.env.source',
}
const rule = 'apps/site/.gitignore'
// Smaller than the content, so the test needs no big file.
const sizes = { 'below the size limit': undefined, 'above the size limit': 200 }
const commit = (root: string, names: string[]) => {
  git(root, 'add', '-f', '-A', '--', ...names)
  git(root, 'commit', '-qm', 'step')
}
// When the protected content is the one to copy: each leaves it in a single state, or in the base.
const moments = {
  base: async () => {},
  'a later commit': async (root: string, names: string[]) => commit(root, names),
  'the index only': async (root: string, [name, ...rules]: string[]) => {
    git(root, 'add', '-f', '--', name!, ...rules)
    await rm(path.join(root, name!))
  },
  'the disk only': async () => {},
  'a commit, deleted later': async (root: string, names: string[]) => {
    commit(root, names)
    await rm(path.join(root, names[0]!))
    commit(root, names.slice(0, 1))
  },
}

const cases = Object.entries(origins).flatMap(([origin, name]) =>
  Object.keys(moments).flatMap((moment) =>
    (origin === 'ignored' ? ['kept', 'deleted'] : ['kept'])
      // A rule that was only ever on disk and is gone is unknown to every state.
      .filter((rules) => !(moment === 'the disk only' && rules === 'deleted'))
      .flatMap((rules) =>
        Object.entries(sizes).flatMap(([size, limit]) =>
          ['new.txt', 'app.txt'].flatMap((destination) =>
            ['', 'one more line\n'].map((edit) => ({
              ...{ origin, name, moment, rules, size, limit, destination, edit },
              title: `${origin} content from ${moment}${rules === 'deleted' ? ', rule deleted' : ''}, ${size}, copied to ${destination}${edit ? ' and edited' : ''}`,
            })),
          ),
        ),
      ),
  ),
)

for (const { title, origin, name, moment, rules, limit, destination, edit } of cases)
  test(title, async (t) => {
    const ruled: Record<string, string> = origin === 'ignored' ? { [rule]: '*.private\n' } : {}
    const files = { [name]: content, ...ruled }
    const { record, worktreeRoot, site } = await fixture(t, moment === 'base' ? files : {})

    if (moment !== 'base') await write(worktreeRoot, files)
    await moments[moment as keyof typeof moments](worktreeRoot, Object.keys(files))
    if (rules === 'deleted') {
      await rm(path.join(worktreeRoot, rule))
      // Committed too where the rule was: only history remembers it then.
      if (moment.includes('commit')) commit(worktreeRoot, [rule])
    }
    await writeFile(path.join(site, destination), content + edit)
    await write(site, { 'fine.txt': 'hello\n' })
    const { paths, text, withContent } = await published(record, limit)

    assert.ok(withContent.includes('fine.txt'))
    assert.ok(!withContent.includes(destination), `${destination} was published`)
    if (!limit) assert.ok(!paths.includes(destination), `${destination} was listed`)
    assert.doesNotMatch(text, /SECRET-MARK origin/)
  })

test('a file too big to compare shows only its name and counts as held back', async (t) => {
  const long = lines('a long file of its own').repeat(4)
  const { record, site } = await fixture(t, {
    'apps/other/source.txt': content,
    'apps/site/grows.txt': long,
    'apps/site/shrinks.txt': long,
  })

  await appendFile(path.join(site, 'grows.txt'), content)
  await writeFile(path.join(site, 'shrinks.txt'), `short now\n${content.slice(0, 40)}`)
  await write(site, { 'fine.txt': 'hello\n' })
  const { view, paths, withContent } = await published(record, 1000)

  assert.deepEqual(paths, ['fine.txt', 'grows.txt', 'shrinks.txt'])
  assert.deepEqual(withContent, ['fine.txt'])
  assert.equal(view.hidden, 2)
})

for (const name of ['apps/site/big.private', 'apps/site/.env.big'])
  for (const saved of [true, false])
    test(`a line of a ${saved ? 'tracked' : 'never saved'} ${path.basename(name)} over the size limit is still found`, async (t) => {
      const big = `${lines('padding of a big file').repeat(5)}TOKEN=SECRET-MARK-deep-inside\n`
      const files = { [name]: big, [rule]: '*.private\n' }
      const { record, worktreeRoot, site } = await fixture(t, saved ? files : {})

      if (!saved) await write(worktreeRoot, files)
      await write(site, { 'new.txt': 'TOKEN=SECRET-MARK-deep-inside\n', 'fine.txt': 'hello\n' })
      const { paths, text } = await published(record, 200)

      assert.ok(!paths.includes('new.txt'))
      assert.doesNotMatch(text, /SECRET-MARK/)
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
