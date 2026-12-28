import assert from 'node:assert/strict'
import { test } from 'node:test'

import { strToU8, unzipSync, zipSync } from 'fflate'

import { games } from './examples.ts'
import { changeAsset, fileLimit, gameArchive, isGameMedia, readGameFile } from './media.ts'
import { loadGameMedia } from './mediaRuntime.js'

const game = games[0]
const json = JSON.stringify(game)
const manifest = { 'project.json': strToU8(json) }
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const hero = `data:image/png;base64,${btoa(String.fromCharCode(...png))}`
const voice = `data:audio/mpeg;base64,${btoa('ID3')}`

test('An editable game without assets still opens as JSON or a ZIP', async () => {
  const zip = new File([gameArchive(game, {})], 'game.zip')
  const expected = { game, media: {} }

  assert.deepEqual(await readGameFile(zip), expected)
  assert.deepEqual(await readGameFile(new File([json], 'game.json')), expected)
  await assert.rejects(readGameFile(new File(['{"speed":1}'], 'game.json')))
  await assert.rejects(readGameFile(new File([json, ' '.repeat(32768)], 'game.json')))
})

test('Stored game media must consist of bounded local data URLs in the correct slots', () => {
  assert.ok(isGameMedia({ hero, voice }))
  for (const value of [
    null,
    [],
    { voice: hero },
    { hero: voice },
    { other: hero },
    { hero: 'https://example.org/image' },
    { hero: 'data:image/svg+xml;base64,PGcvPg==' },
    { hero: `${hero}!` },
    { voice: `${voice}=` },
    { voice: `data:audio/mpeg;base64,${'A'.repeat(4 * Math.ceil(fileLimit / 3))}` },
  ])
    assert.equal(isGameMedia(value), false)
})

test('The archive carries only raw bytes under fixed names. Removing one keeps the rest', async () => {
  const media = { hero, voice }
  const archive = unzipSync(gameArchive(game, media))

  assert.deepEqual(archive, {
    ...manifest,
    'media/hero.png': png,
    'media/voice.mp3': strToU8('ID3'),
  })
  assert.deepEqual(await changeAsset(media, 'hero'), { voice })
  assert.deepEqual(media, { hero, voice })
  assert.throws(() => gameArchive(game, { hero: `data:image/jpeg;base64,${btoa('ID3')}` }))
})

test('Refuse disguised, mismatched, empty and oversized files before decoding', async () => {
  await assert.rejects(
    changeAsset({}, 'hero', new Blob(['<svg/>'], { type: 'image/png' })),
    /Unsupported media/,
  )
  await assert.rejects(changeAsset({}, 'voice', new Blob([png])), /Invalid game media/)
  await assert.rejects(
    changeAsset({}, 'hero', new Blob([png], { type: 'image/jpeg' })),
    /Invalid game media/,
  )
  await assert.rejects(changeAsset({}, 'voice', new Blob()), /size limit/)
  await assert.rejects(
    changeAsset({}, 'hero', new Blob([new Uint8Array(fileLimit + 1)])),
    /size limit/,
  )
})

test('Reject unsupported archives, unexpected entries and duplicate slots before decoding', async () => {
  for (const bytes of [
    zipSync(manifest, { level: 6 }),
    zipSync({ 'media/hero.png': png }, { level: 0 }),
    zipSync({ ...manifest, '../hero.png': png }, { level: 0 }),
    zipSync({ ...manifest, 'media/hero.svg': png }, { level: 0 }),
    zipSync({ ...manifest, 'media/other.png': png }, { level: 0 }),
    zipSync({ ...manifest, 'media/hero.png': png, 'media/hero.jpg': png }, { level: 0 }),
    zipSync({ ...manifest, 'media/voice.png': png }, { level: 0 }),
  ])
    await assert.rejects(
      readGameFile(new File([new Uint8Array(bytes)], 'game.zip')),
      /Unexpected|Missing|Invalid/,
    )
})

test('Offline playback ignores remote content and falls back to built-in drawings and sounds', () => {
  const assets = loadGameMedia({ hero: 'https://example.org/hero', voice: 'blob:external' })

  assert.deepEqual(assets.images, {})
  assert.equal(assets.play('voice', {}), false)
  assert.equal(assets.play('complete', null), false)
  assets.stop()
})
