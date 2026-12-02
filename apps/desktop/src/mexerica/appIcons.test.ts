import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { APP_ICONS } from './appIcons.ts'

const desktop = path.join(import.meta.dirname, '..', '..')
const repo = path.join(desktop, '..', '..')
const icons = path.join(repo, 'brand', 'assets', 'logo', '05-icone-app')
const options = path.join(icons, 'opcoes')
const sha = (file: string) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const pngSize = (file: string) => {
  const head = fs.readFileSync(file).subarray(0, 24)

  assert.equal(head.toString('latin1', 12, 16), 'IHDR', file)

  return [head.readUInt32BE(16), head.readUInt32BE(20)]
}

test('the picker offers exactly the icons in brand/, each 256 px', () => {
  const files = fs.readdirSync(options).filter((f) => f.endsWith('.png'))

  assert.deepEqual([...APP_ICONS].sort(), files.map((f) => f.slice(0, -4)).sort())
  assert.equal(APP_ICONS.length, 20)
  for (const id of APP_ICONS) assert.deepEqual(pngSize(path.join(options, `${id}.png`)), [256, 256])
})

test('every icon is registered in brand/ARTE-HASHES.tsv with its hash', () => {
  const rows = new Map(
    fs
      .readFileSync(path.join(repo, 'brand', 'ARTE-HASHES.tsv'), 'utf8')
      .split('\n')
      .map((line) => line.split('\t'))
      .map((cols) => [cols[0], cols[8]]),
  )
  const art = [
    ...APP_ICONS.map((id) => path.join(options, `${id}.png`)),
    path.join(icons, 'macos', 'AppIcon.icon', 'Assets', 'image 9.png'),
  ]

  for (const file of art)
    assert.equal(rows.get(path.relative(repo, file).split(path.sep).join('/')), sha(file), file)
})

test('the packaged app uses the Mexerica icon on every system', () => {
  const { build } = JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8')) as {
    build: Record<string, { icon?: string } & Record<string, unknown>> & {
      extraResources: { from: string; to: string }[]
    }
  }

  assert.equal(build.mac.icon, 'build/AppIcon.icon')
  assert.equal(build.win.icon, 'build/icon.png')
  assert.equal(build.linux.icon, 'build/icon.png')
  assert.equal(
    sha(path.join(desktop, 'build', 'icon.png')),
    sha(path.join(icons, 'macos', 'icone-macos-1024.png')),
  )
  assert.deepEqual(pngSize(path.join(desktop, 'build', 'icon.png')), [1024, 1024])
  for (const file of ['icon.json', 'Assets/image 9.png']) {
    assert.equal(
      sha(path.join(desktop, 'build', 'AppIcon.icon', file)),
      sha(path.join(icons, 'macos', 'AppIcon.icon', file)),
      file,
    )
  }
  assert.ok(
    build.extraResources.some(
      (r) => path.resolve(desktop, r.from) === options && r.to === 'app-icons',
    ),
  )
})
