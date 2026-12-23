import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import { withRealFolder } from './automation-folder.ts'

import type { HomeOperation } from '../../src/mexerica/home/contract.ts'

const root = await realpath(await mkdtemp(path.join(tmpdir(), 'automation-folder-')))
const real = path.join(root, 'Reports')
const link = path.join(root, 'shortcut')
const file = path.join(root, 'may.md')

await mkdir(real)
await symlink(real, link, 'junction')
await writeFile(file, 'x')
after(() => rm(root, { recursive: true, force: true }))

const allow = (target: string, more: object = {}) =>
  ({
    kind: 'allowAutomationAction',
    triggerId: 't',
    action: { kind: 'save_folder', target },
    onThisComputer: true,
    ...more,
  }) as HomeOperation

test('a shortcut is sent as the folder it leads to', async () => {
  for (const target of [link, `${link}${path.sep}`, path.join(link, '..', 'shortcut'), real])
    assert.deepEqual(await withRealFolder(allow(target)), allow(real))
})

test('a folder that is not here is said, never allowed', async () => {
  assert.equal(await withRealFolder(allow(path.join(root, 'missing'))), undefined)
  assert.equal(await withRealFolder(allow(file)), undefined)
})

test('another computer, a site, a relative path and other requests go as they are', async () => {
  for (const op of [
    allow(link, { onThisComputer: false }),
    allow('example.com', { action: { kind: 'open_site', target: 'example.com' } }),
    allow('Reports'),
    { kind: 'capabilities' } as HomeOperation,
  ])
    assert.equal(await withRealFolder(op), op)
})
