// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { zipSync } from 'fflate'

import { MigrationZipLimitError, readMigrationZip } from './zip.ts'

const root = 'openbot-transfer.json'
const data = Buffer.from('{}')
const MiB = 1024 * 1024

function example(level: 0 | 9 = 0) {
  return Buffer.from(zipSync({ [root]: data }, { level }))
}

function central(bytes: Buffer) {
  return bytes.readUInt32LE(bytes.length - 6)
}

test('reads folders, metadata, UTF-8, stored and deflated entries from a bounded view', () => {
  const bytes = Buffer.from(
    zipSync({
      'openbot-import.json': [data, { level: 0 }],
      'dir/': [Buffer.alloc(0), { os: 3, attrs: 0x41ed0010 }],
      'dir/ação.txt': [
        Buffer.from('Olá!'),
        { level: 9, extra: { 0x5455: Buffer.alloc(5) }, comment: 'Olá!' },
      ],
      'dir/empty': [Buffer.alloc(0), { level: 0 }],
    }),
  )
  const comment = Buffer.from('Export PK\x05\x06 with a comment on the entire archive')

  bytes.writeUInt16LE(comment.length, bytes.length - 2)
  const view = Buffer.concat([data, bytes, comment, data]).subarray(data.length, -data.length)
  const files = readMigrationZip(view)

  assert.deepEqual([...files.keys()], ['openbot-import.json', 'dir/ação.txt', 'dir/empty'])
  assert.deepEqual(files.get('dir/ação.txt'), Buffer.from('Olá!'))
  assert.equal(files.get('dir/empty')?.length, 0)
})

test('requires one recognized root and rejects invalid names and collisions', () => {
  for (const names of [
    [],
    ['folder/manifest.json'],
    [root, 'manifest.json'],
    [root, root.toUpperCase()],
    [root, 'S/é.txt', 's/e\u0301.txt'],
    [root, 'folder/', 'Folder'],
    [root, 'a/b/c', 'A/b'],
    [root, 'd/', 'D/'],
  ]) {
    const zip = zipSync(Object.fromEntries(names.map((name) => [name, Buffer.alloc(0)])))

    assert.throws(() => readMigrationZip(zip))
  }
  for (const name of [
    '../bad',
    '/abs',
    'C:/x',
    'a\\b',
    'a//b',
    './x',
    'a/../x',
    'bad\0name',
    'name. ',
    'con.txt',
    'aux/a',
    'x/.env.local',
    'a/.git/x',
    'node_modules/pkg',
    'private-key',
    'nested.ZIP',
    'inner.tar.gz',
    'bad.pem',
    'bad.key',
    '../',
    'a'.repeat(513),
  ]) {
    const zip = zipSync({ [root]: data, [name]: Buffer.alloc(0) })

    assert.throws(() => readMigrationZip(zip), /path/iu, name)
  }
})

test('rejects links, special files, encryption, splits, bad offsets and conflicting headers', () => {
  const mutations: ((bytes: Buffer, at: number) => void)[] = [
    (b, at) => b.writeUInt32LE(0xa1ff0000, at + 38),
    (b, at) => b.writeUInt32LE(0x10000000, at + 38),
    (b, at) => b.writeUInt32LE(0x400, at + 38),
    (b, at) => b.writeUInt16LE(1, at + 8),
    (b, at) => b.writeUInt16LE(12, at + 10),
    (b, at) => b.writeUInt16LE(1, at + 34),
    (b) => b.writeUInt16LE(1, b.length - 18),
    (b, at) => b.writeUInt32LE(at, at + 42),
    (b, at) => b.writeUInt16LE(65535, at + 32),
    (b, at) => b.writeUInt8(255, at + 46),
    (b) => b.writeUInt8(65, 30),
    (b) => b.writeUInt16LE(8, 6),
    (b) => b.writeUInt16LE(8, 8),
    (b) => b.writeUInt32LE(0, 14),
    (b) => b.writeUInt32LE(0, 22),
    (b) => b.writeUInt16LE(1, 28),
  ]

  for (const mutate of mutations) {
    const bytes = example()

    mutate(bytes, central(bytes))
    assert.throws(() => readMigrationZip(bytes))
  }
  assert.throws(() => readMigrationZip(example().subarray(0, -1)))
  assert.throws(() => readMigrationZip(zipSync({ [root]: data, 'dir/': data })), /directory/u)
  const bytes = Buffer.from(zipSync({ [root]: data, 'second.txt': data }))

  bytes.writeUInt32LE(0, central(bytes) + 46 + root.length + 42)
  assert.throws(() => readMigrationZip(bytes), /header/u)
})

test('verifies content CRC and the exact deflate input and output lengths', () => {
  const damaged = example()

  damaged[30 + root.length] = 0
  assert.throws(() => readMigrationZip(damaged), /integrity/u)
  const small = example(9)

  small.writeUInt32LE(1, 22)
  small.writeUInt32LE(1, central(small) + 24)
  assert.throws(() => readMigrationZip(small), { code: 'ERR_BUFFER_TOO_LARGE' })
  const zipped = example(9)
  const at = central(zipped)
  const padded = Buffer.concat([zipped.subarray(0, at), data, zipped.subarray(at)])
  const size = zipped.readUInt32LE(18) + data.length

  padded.writeUInt32LE(at + data.length, padded.length - 6)
  padded.writeUInt32LE(size, 18)
  padded.writeUInt32LE(size, central(padded) + 20)
  assert.throws(() => readMigrationZip(padded), /Trailing/u)
})

test('accepts and validates streaming descriptors with or without a signature', () => {
  for (const signature of [true, false]) {
    const source = example()
    const at = central(source)
    const descriptor = Buffer.alloc(signature ? 16 : 12)

    if (signature) descriptor.writeUInt32LE(0x08074b50)
    source.copy(descriptor, descriptor.length - 12, 14, 26)
    source.writeUInt16LE(8, 6)
    source.fill(0, 14, 26)
    source.writeUInt16LE(8, at + 8)
    source.writeUInt32LE(at + descriptor.length, source.length - 6)
    const bytes = Buffer.concat([source.subarray(0, at), descriptor, source.subarray(at)])

    assert.deepEqual(readMigrationZip(bytes).get(root), data)
    bytes[at] = 0
    assert.throws(() => readMigrationZip(bytes), /descriptor/u)
  }
})

test('limits are identifiable before expanding payloads, including aggregate limits', () => {
  const count = example()

  count.writeUInt16LE(10001, count.length - 12)
  assert.throws(() => readMigrationZip(count), { code: 'MIGRATION_ZIP_LIMIT' })
  const compressible = zipSync({ [root]: Buffer.alloc(100_000) })

  assert.throws(() => readMigrationZip(compressible), MigrationZipLimitError)
  for (const [name, size, copies] of [
    ['manifest.json', 5 * MiB + 1, 1],
    ['file', 25 * MiB + 1, 1],
    ['file', 25 * MiB, 21],
  ] as const) {
    const entries = Array.from({ length: copies }, (_, i) => [i ? name + String(i) : name, data])
    const bytes = Buffer.from(zipSync(Object.fromEntries(entries), { level: 9 }))
    let at = central(bytes)

    for (let i = 0; i < copies; i++) {
      bytes.writeUInt32LE(MiB, at + 20)
      bytes.writeUInt32LE(size, at + 24)
      at += 46 + bytes.readUInt16LE(at + 28)
    }
    assert.throws(() => readMigrationZip(bytes), MigrationZipLimitError)
  }
})
