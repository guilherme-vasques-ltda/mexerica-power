// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { convertMigration } from './convert.ts'

const encoder = new TextEncoder()
const markdown = encoder.encode('---\ndescription: A useful helper\n---\nBody')
const main = 'a/SKILL.md'

function run(bots: object[], files: Record<string, Uint8Array> = {}) {
  const root = {
    format: 'nuphos-bot-bundle',
    version: 1,
    source: { application: 'grok-bot' },
    bots: bots.map((fields, i) => ({ key: `b${String(i)}`, name: 'Test', ...fields })),
  }
  const map = new Map(Object.entries(files))

  map.set('manifest.json', encoder.encode(JSON.stringify(root)))
  const result = convertMigration(map)

  assert.ok(result)

  return result
}

const skills = (directory: string) => [{ directory, key: 'notes' }]

test('keeps attachments with the same skill name in separate bots', () => {
  const files = {
    [main]: markdown,
    'b/SKILL.md': markdown,
    'a/sub/guide.md': encoder.encode('First'),
    'b/sub/guide.md': encoder.encode('Second'),
  }
  const { manifest, files: contents } = run(
    [{ skills: skills('a') }, { skills: skills('b') }],
    files,
  )

  assert.deepEqual(
    manifest.bots.map((bot) => bot.skills),
    [skills('a'), skills('b')],
  )
  assert.deepEqual(Object.fromEntries(contents), files)
})

test('overlapping declarations omit conflicting skills, including case and NFC variants', () => {
  for (const [left, right] of [
    ['a', 'A'],
    ['a', 'a/b'],
    ['café', 'cafe\u0301'],
  ]) {
    const { manifest, notes, files } = run([{ skills: skills(left) }, { skills: skills(right) }], {
      [`${left}/SKILL.md`]: markdown,
    })

    assert.deepEqual(
      manifest.bots.flatMap((bot) => bot.skills),
      [],
    )
    assert.equal(files.size, 0)
    assert.equal(notes.find((note) => note.name === 'conflict')?.count, 2)
  }
  const file = { path: 'a/read.md', destination: 'read.md' }
  const result = run([{ skills: skills('a'), files: [file] }], {
    [main]: markdown,
    [file.path]: encoder.encode('Read'),
  })

  assert.deepEqual([...result.files.keys()], [file.path])
})

test('unreadable or incomplete skills never leave a partial folder', () => {
  const cases: Record<string, Uint8Array>[] = [
    { 'a/sub/SKILL.md': markdown },
    { [main]: encoder.encode('---\ndescription: true\n---\nBody') },
    { [main]: encoder.encode('---\ndescription: [\n---\nBody') },
    { [main]: encoder.encode('---\nname: Other\n---\nBody') },
    { [main]: markdown, 'a/doc': Uint8Array.of(255) },
    { [main]: markdown, 'a/doc': new Uint8Array(256 * 1024 + 1) },
  ]

  for (const files of cases) {
    const result = run([{ skills: skills('a') }], files)

    assert.equal(result.files.size, 0)
    assert.ok(result.notes.some((note) => note.kind === 'skill'))
  }
})

test('enforces the skill budget per bot, file count per skill and max skills per bot', () => {
  const bytes = new Uint8Array(256 * 1024).fill(65)
  const assets: Record<string, Uint8Array> = { [main]: markdown, 'b/SKILL.md': markdown }
  const items = [...skills('a'), ...skills('b')]

  for (let i = 0; i < 8; i++) assets[`b/${String(i)}`] = bytes
  assert.deepEqual([...run([{ skills: items }], assets).files.keys()], [main])
  const tiny: Record<string, Uint8Array> = { [main]: markdown }

  for (let i = 0; i < 1000; i++) tiny[`a/${String(i)}`] = Uint8Array.of(65)
  assert.equal(run([{ skills: skills('a') }], tiny).files.size, 0)
  const many = Array.from({ length: 65 }, (_, i) => ({ key: String(i), directory: String(i) }))
  const files = Object.fromEntries(many.map(({ directory }) => [`${directory}/SKILL.md`, markdown]))

  assert.equal(run([{ skills: many }], files).files.size, 64)
})

test('selection keeps oversized lists and reports all omissions without clipping text', () => {
  const memories = Array.from({ length: 101 }, (_, i) => String(i))
  const bot = {
    avatar: 'picture.jpg',
    memories: [...memories, 'a'.repeat(501)],
    instructions: 'a'.repeat(8001),
  }
  const { manifest, notes, files } = run([bot], { 'picture.jpg': Uint8Array.of(1, 2) })

  assert.deepEqual(manifest.bots[0]?.memories, memories)
  assert.equal(manifest.bots[0]?.instructions, '')
  assert.equal(manifest.bots[0]?.avatar, undefined)
  assert.equal(files.size, 0)
  assert.ok(notes.some((note) => note.kind === 'avatar' && note.name === 'invalid'))
  assert.ok(notes.some((note) => note.kind === 'instructions' && note.name === 'limit'))
  assert.ok(notes.some((note) => note.kind === 'memory' && note.count === 2))
})
