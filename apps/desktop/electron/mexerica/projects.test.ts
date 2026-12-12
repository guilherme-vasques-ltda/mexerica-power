import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'

import { localProjectFolder } from './projects.ts'

test("a project's folder is under this computer's home, and nowhere else", () => {
  assert.equal(
    localProjectFolder('Mexerica/loja', '/Users/ana'),
    path.join('/Users/ana', 'Mexerica', 'loja'),
  )
  for (const bad of ['Mexerica/../x', '../Mexerica/x', '/etc', 'Mexerica/a/b', 'Mexerica/', 'x', 1])
    assert.throws(() => localProjectFolder(bad, '/Users/ana'))
})
