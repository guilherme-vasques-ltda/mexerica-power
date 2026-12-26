// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { strFromU8, unzipSync } from 'fflate'

import { MigrationZipLimitError, readMigrationZip, writeMigrationZip } from './zip.ts'

import type { MigrationBot, MigrationManifest } from '../../../shared/mexerica/bot-migration.ts'

function manifest(changes: Partial<MigrationBot> = {}): MigrationManifest {
  return {
    format: 'nuphos-bot-bundle',
    version: 1,
    source: {
      application: 'mexerica-migration',
      origin: 'openbot',
      exportedAt: '2026-01-02T03:04:05Z',
    },
    bots: [
      {
        key: 'research',
        name: 'Research',
        modelHint: 'Local model',
        instructions: 'Prepare a report.',
        memories: [],
        schedules: [],
        manualTasks: [],
        skills: [],
        files: [],
        ...changes,
      },
    ],
    chats: [],
    connections: ['Local account'],
  }
}

const path = 'files/doc.txt'
const file = { path, destination: 'doc.txt' }
const directory = 'skills/reports'
const skill = { key: 'reports', directory }
const entry = `${directory}/SKILL.md`
const guide = `${directory}/references/guide.md`

test('sends exactly the declared assets, including skill descendants, with a fresh manifest', () => {
  const avatar = Buffer.alloc(24)

  avatar.write('89504e470d0a1a0a', 0, 'hex')
  avatar.writeUInt32BE(32, 16)
  avatar.writeUInt32BE(32, 20)
  const value = manifest({ avatar: 'face.png', files: [file], skills: [skill] })
  const content = new Map([
    ['manifest.json', Buffer.from('old manifest')],
    ['openbot-transfer.json', Buffer.from('source manifest')],
    ['face.png', avatar],
    [path, Buffer.from('approved')],
    ['files/other.txt', Buffer.from('excluded')],
    [entry, Buffer.from('# Reports')],
    [guide, Buffer.from('Help')],
    ['skills/reports-old/SKILL.md', Buffer.from('excluded')],
  ])
  const bytes = writeMigrationZip(value, content)
  const extracted = unzipSync(bytes)

  assert.deepEqual(Object.keys(extracted), ['manifest.json', 'face.png', path, entry, guide])
  assert.ok(extracted[path] && extracted['face.png'] && extracted['manifest.json'])
  assert.equal(strFromU8(extracted[path]), 'approved')
  assert.deepEqual(Buffer.from(extracted['face.png']), avatar)
  assert.deepEqual([...readMigrationZip(bytes).keys()], Object.keys(extracted))
  assert.deepEqual(JSON.parse(strFromU8(extracted['manifest.json'])), {
    format: value.format,
    version: 1,
    source: { application: 'mexerica-migration', origin: 'openbot' },
    bots: value.bots.map(({ modelHint: _hint, ...bot }) => bot),
    chats: [],
  })
  assert.equal(content.get('manifest.json')?.toString(), 'old manifest')
})

test('retry bytes are independent of export date, local hints, file order and ZIP timestamps', () => {
  const original = manifest({ files: [file], skills: [skill] })
  const value = structuredClone(original)
  const files = new Map([
    [path, Buffer.from('text')],
    [entry, Buffer.from('skill')],
  ])
  const first = writeMigrationZip(value, files)

  assert.deepEqual(value, original)
  value.source.exportedAt = '2026-12-25T16:00:00Z'
  assert.ok(value.bots[0])
  value.bots[0].modelHint = 'Another hint'
  value.connections = []
  const retry = writeMigrationZip(value, new Map([...files].reverse()))

  assert.deepEqual(retry, first)
  assert.deepEqual(structuredClone(retry, { transfer: [retry.buffer] }), first)
  const bytes = Buffer.from(first)
  let at = bytes.readUInt32LE(bytes.length - 6)

  for (let i = 0; i < 3; i++) {
    const local = bytes.readUInt32LE(at + 42)

    // Fixed DOS date and time in both headers.
    assert.equal(bytes.readUInt32LE(at + 12), 0x28210000)
    assert.equal(bytes.readUInt32LE(local + 10), 0x28210000)
    at += 46 + bytes.readUInt16LE(at + 28)
  }
})

test('refuses missing assets, invalid avatars, ambiguous paths and colliding destinations', () => {
  const data = Buffer.from('example')
  const files = new Map([
    [path, data],
    [guide, data],
  ])

  for (const changes of [
    { avatar: 'missing.png' },
    { avatar: path },
    { files: [{ ...file, path: 'other' }] },
    { files: [{ ...file, path: 'manifest.json' }] },
    { files: [{ ...file, destination: '../doc.txt' }] },
    { files: [file, { ...file, destination: 'DOC.TXT' }] },
    { skills: [skill] },
  ]) {
    assert.throws(() => writeMigrationZip(manifest(changes), files))
  }
  files.set(entry, data)
  files.set(`${directory}/.env`, data)
  assert.throws(() => writeMigrationZip(manifest({ skills: [skill] }), files), /path/u)
  files.delete(`${directory}/.env`)
  files.set(`${directory}/references/Guide.md`, data)
  assert.throws(() => writeMigrationZip(manifest({ skills: [skill] }), files), /Duplicate/u)
})

test('keeps highly compressible files below the expansion ratio limit', () => {
  const bytes = Buffer.alloc(128 * 1024)
  const archive = writeMigrationZip(manifest({ files: [file] }), new Map([[path, bytes]]))

  assert.deepEqual(readMigrationZip(archive).get(path), bytes)
})

test('checks count, manifest and cumulative expanded bytes before compression', () => {
  const files = new Map([[entry, Buffer.alloc(0)]])

  for (let i = 0; i < 9999; i++) files.set(`${directory}/${String(i)}`, Buffer.alloc(0))
  assert.throws(
    () => writeMigrationZip(manifest({ skills: [skill] }), files),
    MigrationZipLimitError,
  )
  const large = manifest({ instructions: 'é'.repeat(3 * 1024 * 1024) })

  assert.throws(() => writeMigrationZip(large, new Map()), MigrationZipLimitError)
  const data = Buffer.alloc(25 * 1024 * 1024)
  const refs = Array.from({ length: 20 }, (_, i) => ({ path: String(i), destination: String(i) }))
  const repeated = new Map(refs.map((item) => [item.path, data] as const))

  assert.throws(
    () => writeMigrationZip(manifest({ files: refs }), repeated),
    MigrationZipLimitError,
  )
})
