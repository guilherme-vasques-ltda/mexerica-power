import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { LocalFileStream } from '../../local-runtime/file-stream.ts'

import { folderExistsReply } from './folder.ts'

test('says whether a folder exists, and nothing else', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'folder-check-'))
  const file = path.join(dir, 'note.txt')

  writeFileSync(file, 'x')
  try {
    assert.deepEqual(JSON.parse(await folderExistsReply(dir)), { exists: true })
    assert.deepEqual(JSON.parse(await folderExistsReply(path.join(dir, 'gone'))), {
      exists: false,
    })
    assert.deepEqual(JSON.parse(await folderExistsReply(file)), { exists: false })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('refuses a path that is not one absolute folder path', async () => {
  for (const bad of ['relative/dir', 42, null, '/a\0b', '/' + 'a'.repeat(5000)])
    assert.deepEqual(JSON.parse(await folderExistsReply(bad)), { error: 'invalid_path' })
})

test('the device file stream answers a folder check outside its workspace', async () => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'folder-ws-'))
  const project = mkdtempSync(path.join(tmpdir(), 'folder-project-'))
  const ask = (folder: string) => {
    const stream = new LocalFileStream(workspace)

    return new Promise<unknown>((resolve, reject) => {
      stream.addEventListener('open', () =>
        stream.send(JSON.stringify({ action: 'folder', path: folder })),
      )
      stream.addEventListener('message', ({ data }) => resolve(JSON.parse(String(data))))
      stream.addEventListener('close', () => reject(new Error('closed without a result')))
    })
  }

  try {
    assert.deepEqual(await ask(project), { exists: true })
    assert.deepEqual(await ask(path.join(project, 'gone')), { exists: false })
  } finally {
    rmSync(workspace, { recursive: true, force: true })
    rmSync(project, { recursive: true, force: true })
  }
})
