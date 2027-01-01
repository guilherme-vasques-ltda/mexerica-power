import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

import { fetchFfmpeg, ffmpegFolder, hasFetchedFfmpeg } from '../image/mexerica/ffmpeg.mjs'
import { fetchProgram } from '../image/mexerica/fetched-program.mjs'

const sha256 = (text) => createHash('sha256').update(text).digest('hex')

function computer(t, answer) {
  const root = mkdtempSync(join(tmpdir(), 'mexerica-fetched-'))
  const { fetch } = globalThis
  const asked = []
  globalThis.fetch = async (url, { signal }) => {
    asked.push(String(url))
    signal.throwIfAborted()
    return answer()
  }
  t.after(() => {
    globalThis.fetch = fetch
    rmSync(root, { recursive: true, force: true })
  })
  const program = (text, signal) =>
    fetchProgram({
      folder: join(root, 'tool', '1'),
      ready: 'tool',
      files: [
        {
          url: 'https://example.com/tool',
          sha256: sha256(text),
          unpack: async (archive, folder) =>
            writeFileSync(join(folder, 'tool'), readFileSync(archive)),
        },
      ],
      signal,
    })
  return { root, asked, program }
}

test('a program is downloaded once, and appears whole', async (t) => {
  const { root, asked, program } = computer(t, () => new Response('tool'))

  await program('tool')
  await program('tool')
  assert.equal(readFileSync(join(root, 'tool', '1', 'tool'), 'utf8'), 'tool')
  assert.deepEqual([asked.length, readdirSync(join(root, 'tool'))], [1, ['1']])
})

test('a program that unpacks itself beside its own file lands whole in its folder', async (t) => {
  const { root } = computer(t, () => new Response('tool'))

  await fetchProgram({
    folder: join(root, 'tool', '1'),
    ready: 'tool',
    files: [
      {
        url: 'https://example.com/tool',
        sha256: sha256('tool'),
        unpack: async (archive) => {
          const landed = join(dirname(archive), 'Portable')

          mkdirSync(landed)
          writeFileSync(join(landed, 'tool'), readFileSync(archive))

          return landed
        },
      },
    ],
  })
  assert.deepEqual(readdirSync(join(root, 'tool', '1')), ['tool'])
  assert.deepEqual(readdirSync(join(root, 'tool')), ['1'])
})

test('another file, a refused download and Stop leave nothing behind', async (t) => {
  const { root, program } = computer(t, () => new Response('other', { status: 200 }))

  await assert.rejects(program('tool'), /example\.com is not the one that was published/u)
  await assert.rejects(program('tool', AbortSignal.abort(new Error('stopped'))), /stopped/u)
  assert.equal(existsSync(join(root, 'tool', '1')), false)
  assert.deepEqual(readdirSync(join(root, 'tool')), [])
})

test('FFmpeg that is not the published file is never kept', async (t) => {
  const { root, asked } = computer(t, () => new Response('other'))

  await assert.rejects(fetchFfmpeg({ base: root }), /not the one that was published/u)
  assert.match(asked[0], /^https:\/\/(?:github\.com\/GyanD|ffmpeg\.martin-riedl\.de)\//u)
  assert.equal(hasFetchedFfmpeg(root), false)
  assert.equal(existsSync(ffmpegFolder(root)), false)
})
