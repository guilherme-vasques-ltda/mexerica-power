import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { test } from 'node:test'

import { mexericaRealPath, patchClaudeRealPath } from '../image/claude-agent-acp/real-path.mjs'

const real = (tool, file, cwd) => mexericaRealPath(tool, { file_path: file }, cwd, { fs, path })

test('a file call says where the file really is', async (t) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'mexerica-real-path-')))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const work = path.join(root, 'work')
  await fs.mkdir(work)
  await fs.mkdir(path.join(root, 'out'))
  await fs.writeFile(path.join(root, 'out', 'a.txt'), 'a')
  await fs.symlink(path.join(root, 'out'), path.join(work, 'link'))
  await fs.symlink(path.join(root, 'out', 'none.txt'), path.join(work, 'dangling.txt'))

  assert.equal(await real('Read', path.join(work, 'link', 'a.txt'), work), `${root}/out/a.txt`)
  assert.equal(await real('Read', 'link/a.txt', work), `${root}/out/a.txt`)
  assert.equal(await real('Write', 'link/new/b.txt', work), `${root}/out/new/b.txt`)
  assert.equal(await real('Write', `${work}/../out/c.txt`, work), `${root}/out/c.txt`)
  assert.equal(await real('Edit', path.join(root, 'out', 'a.txt'), work), `${root}/out/a.txt`)
  // A link to nothing, a path below a file, a home shortcut and any other tool say nothing.
  assert.equal(await real('Write', 'dangling.txt', work), undefined)
  assert.equal(await real('Write', path.join(root, 'out', 'a.txt', 'b'), work), undefined)
  assert.equal(await real('Read', '~/a.txt', work), undefined)
  assert.equal(await real('Bash', 'a.txt', work), undefined)
  assert.equal(await mexericaRealPath('Read', null, work, { fs, path }), undefined)
})

test('the request carries it, beside what the adapter already says there', () => {
  const anchor = '            const permissionOptions = buildClaudePermissionOptions({\n'
  const patched = patchClaudeRealPath(`before\n${anchor}after`)

  assert.match(patched, /\.\.\.presentation\.toolCall\._meta, "mexerica\/realPath": mexericaFile/)
  assert.equal(patched.split(anchor).length, 2)
  assert.throws(() => patchClaudeRealPath('nothing to patch'))
})
