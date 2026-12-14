import assert from 'node:assert/strict'
import { constants } from 'node:fs'
import fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { workspaceRead } from './workspace-read.ts'

import type { TestContext } from 'node:test'

const skip = process.platform !== 'linux'
const refusal = { message: 'WORKSPACE_READ_REFUSED' }

async function fixture(t: TestContext) {
  const base = await fs.mkdtemp(join(tmpdir(), 'workspace-read-'))
  const root = join(base, 'project')

  await fs.mkdir(root)
  t.after(() => fs.rm(base, { recursive: true, force: true }))

  return { base, root }
}

test(
  'reads UTF-8, lists immediate entries and searches without interpreting grep input',
  { skip },
  async (t) => {
    const { root } = await fixture(t)

    await fs.mkdir(join(root, 'src', 'lib'), { recursive: true })
    await fs.writeFile(join(root, 'src', 'lib', 'tool.ts'), 'Olá .* mundo\nnone\n')
    await fs.writeFile(join(root, 'README.md'), 'Olá\n')
    await fs.writeFile(join(root, 'root.ts'), 'none\n')

    assert.equal(await workspaceRead(root, 'read', { path: 'README.md' }), 'Olá\n')
    assert.equal(await workspaceRead(root, 'ls', { path: '.' }), 'README.md\nroot.ts\nsrc/')
    assert.equal(
      await workspaceRead(root, 'find', { path: '.', pattern: '**/*.ts' }),
      'root.ts\nsrc/lib/tool.ts',
    )
    assert.equal(
      await workspaceRead(root, 'find', { path: 'src', pattern: 'too?.ts' }),
      'src/lib/tool.ts',
    )
    assert.equal(
      await workspaceRead(root, 'grep', { path: '.', pattern: '.*' }),
      'src/lib/tool.ts:1:Olá .* mundo',
    )
  },
)

test(
  'refuses traversal, absolute syntax, Windows aliases and malformed input',
  { skip },
  async (t) => {
    const { root } = await fixture(t)

    const invalidNames = [
      'C:file',
      'a\\file',
      'file:stream',
      'CON.txt',
      'CON .txt',
      'LPT².log',
      'file ',
      'file.',
      'FILE~1',
      'file\n.txt',
    ]

    await fs.mkdir(join(root, 'a'))
    for (const name of ['file', 'a/file', ...invalidNames]) {
      await fs.writeFile(join(root, name), 'normal')
    }
    for (const path of [
      '',
      '..',
      'a/../file',
      'a/./file',
      'a//file',
      '/file',
      '//server/share',
      '~',
      '~/file',
      'C:/file',
      '\\\\?\\C:\\file',
      ...invalidNames,
      'file\0.txt',
      'a/b/'.repeat(40),
    ]) {
      await assert.rejects(workspaceRead(root, 'read', { path }), refusal)
    }
    for (const args of [
      null,
      [],
      {},
      { path: 42 },
      { path: 'file', other: false },
      { path: 'file', pattern: 'x' },
    ]) {
      await assert.rejects(workspaceRead(root, 'read', args), refusal)
    }
    await assert.rejects(workspaceRead(root, 'grep', { path: 'file', pattern: '' }), refusal)
    await assert.rejects(workspaceRead(root, 'find', { path: 'file', pattern: '../*' }), refusal)
  },
)

test(
  'omits protected entries from results and refuses direct targets and protected roots',
  { skip },
  async (t) => {
    const { root } = await fixture(t)

    for (const dir of [
      '.SSH',
      '.aws',
      '.config/gcloud',
      '.local/share/keyrings',
      '.mozilla/firefox',
      '.config/google-chrome',
      '.config/Mexerica',
      'Library/Application Support/Mexerica',
      '.mexerica',
      '.nuphos',
      '.git',
      '.pi',
      '.mexerica-attachments',
      'profile/Mexerica Dev (test)',
      'profile/k8s-gui',
      '.var/app/com.brave.Browser',
    ]) {
      await fs.mkdir(join(root, dir), { recursive: true })
      await fs.writeFile(join(root, dir, 'fixture.txt'), 'marker')
      await assert.rejects(workspaceRead(root, 'read', { path: `${dir}/fixture.txt` }), refusal)
      await assert.rejects(workspaceRead(join(root, dir), 'ls', { path: '.' }), refusal)
    }
    for (const file of [
      '.git-credentials',
      '.env.production',
      'id_ed25519',
      'key.p12',
      '.mcp.json',
    ]) {
      await fs.writeFile(join(root, file), 'marker')
      await assert.rejects(workspaceRead(root, 'read', { path: file }), refusal)
    }
    await fs.writeFile(join(root, 'public.txt'), 'marker')
    assert.equal(await workspaceRead(root, 'find', { path: '.', pattern: '*.txt' }), 'public.txt')
    assert.equal(
      await workspaceRead(root, 'grep', { path: '.', pattern: 'marker' }),
      'public.txt:1:marker',
    )
  },
)

test(
  'rejects linked roots and direct linked entries and never traverses or emits links in searches',
  { skip },
  async (t) => {
    const { base, root } = await fixture(t)
    const other = join(base, 'other')

    await fs.mkdir(other)
    await fs.writeFile(join(other, 'private.txt'), 'marker')
    await fs.symlink(other, join(root, 'junction'), 'junction')
    await fs.symlink(join(other, 'private.txt'), join(root, 'soft.txt'))
    await fs.link(join(other, 'private.txt'), join(root, 'hard.txt'))
    await fs.symlink(root, join(base, 'root-link'))
    await fs.symlink(base, join(base, 'parent-link'))
    await fs.writeFile(join(root, 'ok.txt'), 'marker')
    for (const path of ['junction/private.txt', 'soft.txt', 'hard.txt']) {
      await assert.rejects(workspaceRead(root, 'read', { path }), refusal)
    }
    await assert.rejects(workspaceRead(join(base, 'root-link'), 'ls', { path: '.' }), refusal)
    await assert.rejects(
      workspaceRead(join(base, 'parent-link', 'project'), 'ls', { path: '.' }),
      refusal,
    )
    assert.equal(await workspaceRead(root, 'ls', { path: '.' }), 'ok.txt')
    assert.equal(await workspaceRead(root, 'find', { path: '.', pattern: '*' }), 'ok.txt')
    assert.equal(
      await workspaceRead(root, 'grep', { path: '.', pattern: 'marker' }),
      'ok.txt:1:marker',
    )
  },
)

test(
  'refuses replacement at file open and discards output after a read-time replacement',
  { skip },
  async (t) => {
    const { root } = await fixture(t)
    const file = join(root, 'note.txt')

    await fs.writeFile(file, 'first fixture')
    const open = fs.open
    let swaps = 0
    const swap = async () => {
      await fs.rename(file, `${file}.old`)
      await fs.writeFile(file, 'second fixture')
      swaps += 1
    }

    const before = t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => {
      if (String(args[0]).endsWith('/note.txt')) {
        before.mock.restore()
        await swap()
      }

      return open(...args)
    })

    await assert.rejects(workspaceRead(root, 'read', { path: 'note.txt' }), refusal)
    assert.equal(swaps, 1)

    t.mock.method(fs, 'open', async (...args: Parameters<typeof fs.open>) => {
      const handle = await open(...args)

      if (args[1] === constants.O_NONBLOCK) {
        const read = handle.read.bind(handle)

        const beforeRead = t.mock.method(
          handle,
          'read',
          async (...readArgs: Parameters<typeof read>) => {
            const result = await read(...readArgs)

            beforeRead.mock.restore()
            await swap()

            return result
          },
        )
      }

      return handle
    })
    await assert.rejects(workspaceRead(root, 'read', { path: 'note.txt' }), refusal)
    assert.equal(swaps, 2)
  },
)

test('work in a sibling folder does not invalidate a pinned workspace', { skip }, async (t) => {
  const { base, root } = await fixture(t)
  const opendir = fs.opendir

  await fs.writeFile(join(root, 'note.txt'), 'inside')
  t.mock.method(fs, 'opendir', async (...args: Parameters<typeof fs.opendir>) => {
    const handle = await opendir(...args)

    await fs.mkdir(join(base, 'other'))

    return handle
  })
  assert.equal(await workspaceRead(root, 'find', { path: '.', pattern: '*' }), 'note.txt')
})

test(
  'discards any listing if the directory is replaced during enumeration',
  { skip },
  async (t) => {
    const { root } = await fixture(t)
    const directory = join(root, 'dir')

    await fs.mkdir(directory)
    await fs.writeFile(join(directory, 'original'), 'safe fixture')
    const opendir = fs.opendir

    for (const tool of ['ls', 'find', 'grep'] as const) {
      const mock = t.mock.method(fs, 'opendir', async (...args: Parameters<typeof fs.opendir>) => {
        const handle = await opendir(...args)
        const read = handle.read.bind(handle)

        const during = t.mock.method(handle, 'read', async () => {
          const entry = await read()

          during.mock.restore()
          await fs.rename(directory, `${directory}.old`)
          await fs.mkdir(directory)
          await fs.writeFile(join(directory, 'new'), 'fake fixture')

          return entry
        })

        return handle
      })

      await assert.rejects(
        workspaceRead(root, tool, tool === 'ls' ? { path: 'dir' } : { path: 'dir', pattern: '*' }),
        refusal,
      )
      mock.mock.restore()
      await fs.rm(`${directory}.old`, { recursive: true })
    }
  },
)

test(
  'refuses invalid UTF-8, binary data and oversized reads; bounds traversal and output',
  { skip },
  async (t) => {
    const { root } = await fixture(t)

    await fs.writeFile(join(root, 'bad'), Buffer.from([0xff]))
    await fs.writeFile(join(root, 'binary'), Buffer.from([0]))
    await fs.writeFile(join(root, 'large.txt'), 'a'.repeat(128 * 1024))
    for (const path of ['bad', 'binary', 'large.txt']) {
      await assert.rejects(workspaceRead(root, 'read', { path }), refusal)
    }
    const deep = `${'dir/'.repeat(25)}deep.txt`

    await fs.mkdir(join(root, deep, '..'), { recursive: true })
    await fs.writeFile(join(root, deep), 'outside the depth budget')
    await assert.rejects(workspaceRead(root, 'read', { path: deep }), refusal)
    assert.doesNotMatch(
      await workspaceRead(root, 'find', { path: '.', pattern: '*.txt' }),
      /deep\.txt/,
    )
    await fs.mkdir(join(root, 'wide'))
    await Promise.all(
      Array.from({ length: 520 }, (__, i) =>
        fs.writeFile(join(root, 'wide', `f${i}`), 'match\n'.repeat(300)),
      ),
    )
    for (const tool of ['ls', 'find', 'grep'] as const) {
      const args =
        tool === 'ls'
          ? { path: 'wide' }
          : { path: 'wide', pattern: tool === 'find' ? '*' : 'match' }
      const output = await workspaceRead(root, tool, args)

      assert.ok(Buffer.byteLength(output) <= 32 * 1024)
      assert.match(output, /\[truncated\]$/)
    }
  },
)

test(
  'refuses other platforms when no descriptor confinement is provided',
  { skip: !skip },
  async () => {
    await assert.rejects(workspaceRead('C:/example', 'ls', { path: '.' }), refusal)
  },
)
