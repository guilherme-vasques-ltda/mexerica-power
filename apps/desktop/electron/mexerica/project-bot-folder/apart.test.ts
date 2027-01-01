import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { standsApart } from './apart.ts'

import type { LinkedRepo } from '../project-repos/linked.ts'

test('a project’s folder and its links must touch none of a reserved Bot’s, nor its links', async (t) => {
  const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'mexerica-apart-')))
  const at = (name: string) => {
    const folder = path.join(home, name)

    mkdirSync(folder, { recursive: true })

    return folder
  }

  t.after(() => rmSync(home, { recursive: true, force: true }))
  const [root, site, kept] = [at('loja'), at('code/site'), at('kept')]
  const link = (from: string, to: string) => ({ root: from, path: to }) as LinkedRepo
  const mine = [link(root, site)]

  at('loja/sub')
  symlinkSync(root, path.join(home, 'other-name'), 'junction')
  symlinkSync(path.join(root, 'later'), path.join(home, 'to-later'), 'junction')
  symlinkSync(path.join(root, 'sub'), path.join(home, 'bridge'), 'junction')
  // Windows makes every junction absolute, so a relative one is only tried elsewhere.
  const relative = process.platform === 'win32' ? [] : [path.join(home, 'over-bridge')]

  for (const name of relative) symlinkSync('bridge/../gone', name)
  assert.equal(await standsApart(root, [], mine), true)
  assert.equal(await standsApart(root, [kept, path.join(home, 'loja-2')], mine), true)
  for (const reserved of [
    root,
    home,
    path.join(root, 'sub'),
    // Not there yet, and through a link.
    path.join(root, 'later'),
    path.join(home, 'other-name'),
    path.join(home, 'other-name', 'later', 'deeper'),
    path.join(home, 'to-later'),
    ...relative,
    site,
    path.join(home, 'code'),
  ])
    assert.equal(await standsApart(root, [reserved], mine), false, reserved)
  // A reserved Bot's own links count, and a path nobody can tell stops it.
  assert.equal(
    await standsApart(root, [kept], [...mine, link(kept, path.join(root, 'sub'))]),
    false,
  )
  await assert.rejects(standsApart(root, ['not/absolute'], mine))
})
