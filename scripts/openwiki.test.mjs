import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { checkWiki } from './mexerica/openwiki.mjs'

const hash = (data) => `sha256:${createHash('sha256').update(data).digest('hex')}`

test('wiki checks distinguish changed evidence, broken navigation and stale pages', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'wiki-'))

  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'openwiki/.claims'), { recursive: true })
  const write = (path, data) => writeFileSync(join(root, path), data)
  const page = '    resource: repo://source.md\n# Example\n'
  const pageVersion = hash(page)
  const evidence = [
    { resource: 'repo://source.md#L1-L1', version: `repo-lines-v1:${hash('first\n')}:context` },
    { resource: 'repo://source.md', version: `repo-file-v1:${hash('first\nsecond\n')}` },
  ]

  write('openwiki/.claims/page.json', JSON.stringify({ pageVersion, claims: [{ evidence }] }))
  write(
    'openwiki/.page-manifest.json',
    JSON.stringify({ pages: { '/openwiki/page.md': { pageVersion } } }),
  )
  write('openwiki/index.md', '[Read](page.md#example)')
  write('openwiki/page.md', page)
  write('source.md', 'first\nsecond\n')
  assert.deepEqual(checkWiki(root), { pages: 2, concepts: 1, evidence: 2 })
  write('source.md', 'first\nchanged\n')
  assert.throws(() => checkWiki(root), /Review changed evidence.*source\.md$/u)
  write('source.md', 'other\nsecond\n')
  assert.throws(() => checkWiki(root), /Review changed evidence.*#L1-L1/u)
  write('openwiki/page.md', `${page}More`)
  assert.throws(() => checkWiki(root), /Page metadata out of date/u)
  write('openwiki/index.md', '[Read](page.md#absent)')
  assert.throws(() => checkWiki(root), /Missing heading/u)
  write('openwiki/index.md', '')
  assert.throws(() => checkWiki(root), /Unreachable/u)
  write('openwiki/index.md', '[Read](../..)')
  assert.throws(() => checkWiki(root), /outside repository/u)
})
