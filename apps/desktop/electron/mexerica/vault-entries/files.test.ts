import assert from 'node:assert/strict'
import { test } from 'node:test'

import { FileRefused, downloadFile, sniffMime, uploadFile, withExtension } from './files.ts'

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(100, 7)])
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(20),
])
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)])

test('a file is what its first bytes say, never its name', () => {
  assert.equal(sniffMime(PDF), 'application/pdf')
  assert.equal(sniffMime(PNG), 'image/png')
  assert.equal(sniffMime(JPEG), 'image/jpeg')
  for (const other of [Buffer.from('<html>'), Buffer.from('GIF89a'), Buffer.alloc(0)])
    assert.equal(sniffMime(other), null)
})

test('a file goes up sealed and comes back whole; the server never sees it plain', async () => {
  const store = new Map<string, Uint8Array>()
  const ref = await uploadFile('u1', 'passaporte.pdf', PDF, async (route, sealed) => {
    store.set(route, sealed)
  })

  assert.equal(ref.mime, 'application/pdf')
  assert.equal(ref.size, PDF.length)
  assert.match(ref.object, /^[0-9a-f-]{36}$/)
  const sealed = Buffer.from(store.get(`/mexerica-vault/files/${ref.object}`)!)

  assert.ok(!sealed.includes(Buffer.from('%PDF')))
  const back = await downloadFile('u1', ref, async (route) => Buffer.from(store.get(route)!))

  assert.deepEqual(back, PDF)
  // Another person, or the file served under another id, does not open.
  await assert.rejects(downloadFile('u2', ref, async (route) => Buffer.from(store.get(route)!)))
  await assert.rejects(
    downloadFile(
      'u1',
      { ...ref, object: '00000000-0000-4000-8000-000000000000' },
      async () => sealed,
    ),
  )
})

test('an empty, oversized or other kind of file is refused before anything is sent', async () => {
  let sent = 0
  const upload = async () => {
    sent++
  }

  for (const [bytes, code] of [
    [Buffer.alloc(0), 'too_large'],
    [Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]), 'too_large'],
    [Buffer.from('<script>alert(1)</script>'), 'unsupported'],
  ] as const)
    await assert.rejects(
      uploadFile('u1', 'x', bytes, upload),
      (error) => error instanceof FileRefused && error.code === code,
    )
  assert.equal(sent, 0)
})

test('a saved copy ends in the extension of the kind its bytes were checked to be', () => {
  assert.equal(withExtension('rg.png', 'image/png'), 'rg.png')
  assert.equal(withExtension('foto.JPEG', 'image/jpeg'), 'foto.JPEG')
  assert.equal(withExtension('setup.exe', 'application/pdf'), 'setup.pdf')
  assert.equal(withExtension('sem-extensao', 'image/png'), 'sem-extensao.png')
  assert.equal(withExtension('.bashrc', 'application/pdf'), 'file.pdf')
})
