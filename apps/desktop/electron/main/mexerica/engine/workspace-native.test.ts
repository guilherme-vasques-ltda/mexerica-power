import assert from 'node:assert/strict'
import { test } from 'node:test'

import { workspaceRead } from './workspace-read.ts'

import type { NativeReader } from './workspace-native.ts'

function native(): NativeReader {
  return {
    kind: (_root, at) => {
      if (at === 'junction') return 'skip'
      if (at === '.' || at === 'src') return 'directory'
      assert.equal(at, 'src/file')

      return 'file'
    },
    read: (_root, at) => {
      assert.equal(at, 'src/file')

      return Buffer.from('checked')
    },
    list: (_root, at) => {
      const names = at === '.' ? ['src', 'junction', '.ssh'] : ['file']

      return { names, visited: names.length }
    },
  }
}

test('native inspection reuses limits and skips private names before resolving entries', async () => {
  for (const root of ['/Users/test/work', 'C:\\Users\\test\\work']) {
    const api = native()

    assert.equal(await workspaceRead(root, 'read', { path: 'src/file' }, api), 'checked')
    assert.equal(await workspaceRead(root, 'ls', { path: '.' }, api), 'src/')
    assert.equal(
      await workspaceRead(root, 'find', { path: '.', pattern: '**/*' }, api),
      'src/\nsrc/file',
    )
    assert.equal(
      await workspaceRead(root, 'grep', { path: '.', pattern: 'check' }, api),
      'src/file:1:checked',
    )
    for (const path of ['../file', 'junction', '.ssh/key', '/etc', 'C:\\file', 'file:stream'])
      await assert.rejects(workspaceRead(root, 'read', { path }, api))
  }
})

test('a native bridge cannot widen the scope by returning a path instead of a name', async () => {
  const api = native()

  api.list = () => ({ names: ['../file', 'dir/file', 'file:stream', '.mexerica'], visited: 4 })
  assert.equal(await workspaceRead('/Users/test/work', 'ls', { path: '.' }, api), '')
  await assert.rejects(workspaceRead('C:\\Users\\test\\.ssh', 'ls', { path: '.' }, api))
  await assert.rejects(workspaceRead('\\\\share\\dir', 'ls', { path: '.' }, api))
})
