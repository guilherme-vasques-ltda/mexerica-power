import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import path from 'node:path'
import { mock, test } from 'node:test'

let calls = 0
const gone = async (folder: string): Promise<string> => {
  // A search that never ends would hold the process: cut it, and let the count tell.
  if (++calls > 1000) throw new Error('never ends')
  throw Object.assign(new Error(folder), { code: 'ENOENT' })
}
const there = (folder: string) =>
  folder.startsWith('C:\\') ? Promise.resolve(folder) : gone(folder)

mock.module('node:fs/promises', { namedExports: { ...fs, realpath: there, readlink: gone } })
mock.module('node:path', { defaultExport: path.win32, namedExports: { ...path.win32 } })

const { standsApart } = await import('./apart.ts')

test('a reserved Bot’s folder on a drive or a network share that is off is still told apart', async () => {
  for (const reserved of ['Z:\\loja', '\\\\server\\share\\loja'])
    assert.equal(await standsApart('C:\\loja', [reserved], []), true, reserved)
  assert.ok(calls < 20, String(calls))
})
