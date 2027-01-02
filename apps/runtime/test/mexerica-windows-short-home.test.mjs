import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { windowsShortHome } from '../image/mexerica/windows-short-home.mjs'

const place = (t) => {
  const root = mkdtempSync(join(tmpdir(), 'short-home-'))
  const home = join(root, 'a'.repeat(140), 'b'.repeat(140))

  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(home, { recursive: true })

  return { root, home }
}

test('a home too long for Windows is reached by a short link, the same one each time', (t) => {
  const { root, home } = place(t)
  const { USERPROFILE: link } = windowsShortHome(home, root, 'win32')

  assert.ok(link.length < home.length - 200)
  writeFileSync(join(link, 'kept'), 'yes')
  assert.equal(readFileSync(join(home, 'kept'), 'utf8'), 'yes')
  assert.deepEqual(windowsShortHome(home, root, 'win32'), { USERPROFILE: link })
  assert.notDeepEqual(windowsShortHome(`${home}c`, root, 'win32'), { USERPROFILE: link })
})

test('a home Windows can name, and any home elsewhere, stay as they are', (t) => {
  const { root, home } = place(t)

  assert.deepEqual(windowsShortHome(root, root, 'win32'), {})
  assert.deepEqual(windowsShortHome(home, root, 'linux'), {})
  assert.deepEqual(windowsShortHome(undefined, root, 'win32'), {})
})

test('on Windows, Node finds the home behind the link and not the long one', (t) => {
  if (process.platform !== 'win32') return t.skip('only Windows has the limit')
  const { root, home } = place(t)
  const found = (USERPROFILE) =>
    execFileSync(process.execPath, ['-p', 'require("node:os").homedir()'], {
      env: { ...process.env, USERPROFILE },
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim()
  const { USERPROFILE } = windowsShortHome(home, root)

  assert.throws(() => found(home))
  assert.equal(found(USERPROFILE), USERPROFILE)
})
