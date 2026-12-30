// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

test('simultaneous pastes keep the bytes of distinct files with the same name', async (t) => {
  const userData = await mkdtemp(join(tmpdir(), 'pasted-attachments-'))

  t.after(() => rm(userData, { recursive: true, force: true }))
  t.mock.module('electron', {
    namedExports: { app: { getPath: () => userData }, BrowserWindow: {}, dialog: {} },
  })
  const { savePastedAttachments } = await import('./dialogs.ts')
  const names = Array.from({ length: 5 }, (_, index) => ({
    name: 'imagem.png',
    type: 'image/png',
    bytes: Uint8Array.of(index),
  }))
  const paths = (
    await Promise.all(names.map((file) => savePastedAttachments({ files: [file] })))
  ).flat()

  assert.equal(new Set(paths).size, names.length)
  for (const [index, path] of paths.entries()) {
    assert.deepEqual(await readFile(path), Buffer.from(names[index]!.bytes))
  }
})
