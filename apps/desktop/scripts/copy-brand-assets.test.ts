import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import {
  Dirent,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { copyBrandAssets } from './copy-brand-assets.ts'

const BRAND = fileURLToPath(new URL('../../../brand', import.meta.url))
let folder = ''
let output = ''

// A folder of its own for each test, so none depends on what another one copied. The copy goes
// one level down, as `public/mexerica` does, so a test can see what is left beside it.
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'mexerica-brand-'))
  output = path.join(folder, 'mexerica')
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const listing = (dir = output) => (readdirSync(dir, { recursive: true }) as string[]).sort()

// Four processes copy into the same folder from the same instant, as test files that each start
// a Vite server do.
const COPY_AT = `
  const { copyBrandAssets } = await import(process.argv[1])
  const [brand, target, start] = process.argv.slice(2)
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, start - Date.now()))
  for (let round = 0; round < 3; round++) copyBrandAssets(brand, target)
`
const copyFromFourProcesses = () => {
  const start = String(Date.now() + 1000)

  return Promise.all(
    Array.from({ length: 4 }, () =>
      promisify(execFile)(process.execPath, [
        '--experimental-strip-types',
        '--input-type=module',
        '--eval',
        COPY_AT,
        new URL('./copy-brand-assets.ts', import.meta.url).href,
        BRAND,
        output,
        start,
      ]),
    ),
  )
}

test('the logos and the app icon are copied under logo/', () => {
  copyBrandAssets(BRAND, output)

  for (const file of [
    'mexerica-logo-claro.svg',
    'mexerica-logo-escuro.svg',
    'mexerica-simbolo.svg',
    'mexerica-icone.png',
  ])
    assert.ok(existsSync(path.join(output, 'logo', file)), file)
})

test('the sign-in illustration is copied under login/', () => {
  copyBrandAssets(BRAND, output)

  assert.ok(existsSync(path.join(output, 'login', 'ilustracao-entrada.png')))
  for (const mood of ['feliz', 'pensativo', 'preocupado'])
    assert.ok(existsSync(path.join(output, 'login', `mexeriquinha-${mood}.png`)), mood)
})

test('every mexeriquinha set is copied with its three sizes of frames', () => {
  copyBrandAssets(BRAND, output)
  const root = path.join(output, 'mexeriquinhas')

  assert.ok(existsSync(path.join(root, 'developer/128/trabalhando-1.webp')))
  const sets = readdirSync(root)

  assert.equal(sets.length, 22)
  for (const set of sets) {
    const files = ['64', '128', '256'].flatMap((size) => readdirSync(path.join(root, set, size)))

    assert.equal(files.length, 27, set)
    assert.deepEqual(readdirSync(path.join(root, set)).sort(), ['128', '256', '64'], set)
  }
})

test('the five stickers of every mexeriquinha set are copied under figurinhas/', () => {
  copyBrandAssets(BRAND, output)
  const root = path.join(output, 'figurinhas')
  const sets = readdirSync(root)

  assert.deepEqual(sets.sort(), readdirSync(path.join(output, 'mexeriquinhas')).sort())
  for (const set of sets)
    assert.deepEqual(
      readdirSync(path.join(root, set)).sort(),
      ['acenar.png', 'combinado.png', 'comemorar.png', 'pensando.png', 'uau.png'],
      set,
    )
})

test('copying twice leaves the same files as copying once', () => {
  copyBrandAssets(BRAND, output)
  const once = listing()

  copyBrandAssets(BRAND, output)

  assert.deepEqual(listing(), once)
})

test('a file left over from an earlier copy is cleared', () => {
  copyBrandAssets(BRAND, output)
  writeFileSync(path.join(output, 'logo', 'retired.svg'), '<svg/>')

  copyBrandAssets(BRAND, output)

  assert.ok(!existsSync(path.join(output, 'logo', 'retired.svg')))
})

test('an image that differs from the one in brand/ is copied again', () => {
  copyBrandAssets(BRAND, output)
  const logo = path.join(output, 'logo', 'mexerica-simbolo.svg')
  const fresh = readFileSync(logo)

  // Same length, so only the contents tell the two apart.
  writeFileSync(logo, Buffer.alloc(fresh.length, ' '))
  copyBrandAssets(BRAND, output)

  assert.deepEqual(readFileSync(logo), fresh)
})

test('a copy that already matches brand/ is left in place', () => {
  copyBrandAssets(BRAND, output)
  const before = statSync(output, { bigint: true })

  copyBrandAssets(BRAND, output)
  const after = statSync(output, { bigint: true })

  assert.equal(after.ino, before.ino)
  assert.equal(after.mtimeNs, before.mtimeNs)
})

test('replacing old files leaves the folder and the files that did not change where they are', () => {
  copyBrandAssets(BRAND, output)
  const logos = path.join(output, 'logo')
  const kept = path.join(logos, 'mexerica-icone.png')
  const before = [output, logos, kept].map((entry) => statSync(entry, { bigint: true }).ino)

  writeFileSync(path.join(logos, 'retired.svg'), '<svg/>')
  writeFileSync(path.join(logos, 'mexerica-simbolo.svg'), '<svg/>')
  copyBrandAssets(BRAND, output)

  // A folder moved away and put back, even for an instant, is one another process fails to read.
  assert.deepEqual(
    [output, logos, kept].map((entry) => statSync(entry, { bigint: true }).ino),
    before,
  )
})

test('a folder left over from an earlier copy is cleared, whatever is in it', () => {
  copyBrandAssets(BRAND, output)
  const once = listing()

  mkdirSync(path.join(output, 'mexeriquinhas/retired/64'), { recursive: true })
  writeFileSync(path.join(output, 'mexeriquinhas/retired/64/parado-1.webp'), 'old')
  mkdirSync(path.join(output, 'logo/empty'))
  copyBrandAssets(BRAND, output)

  assert.deepEqual(listing(), once)
})

test('a folder where a file belongs, and a file where a folder belongs, are replaced', () => {
  copyBrandAssets(BRAND, output)
  const once = listing()
  const logo = path.join(output, 'logo', 'mexerica-simbolo.svg')
  const set = path.join(output, 'mexeriquinhas', 'developer')

  rmSync(logo)
  mkdirSync(logo)
  rmSync(set, { recursive: true })
  writeFileSync(set, 'old')
  copyBrandAssets(BRAND, output)

  assert.deepEqual(listing(), once)
  assert.ok(statSync(logo).isFile())
})

test('a delayed directory listing does not retire a type correction another copy published', (t) => {
  const logo = path.join(output, 'logo', 'mexerica-simbolo.svg')
  const isDirectory = Dirent.prototype.isDirectory

  copyBrandAssets(BRAND, output)
  for (const stale of [path.dirname(logo), logo]) {
    rmSync(stale, { recursive: true })
    if (stale === logo) mkdirSync(stale)
    else writeFileSync(stale, 'old')
    const published = path.join(folder, 'published')
    let pending = true
    const hook = t.mock.method(Dirent.prototype, 'isDirectory', function (this: Dirent) {
      if (pending && this.name === path.basename(stale)) {
        pending = false
        copyBrandAssets(BRAND, output)
        linkSync(logo, published)
      }

      return isDirectory.call(this)
    })

    try {
      copyBrandAssets(BRAND, output)
      assert.equal(statSync(logo, { bigint: true }).ino, statSync(published, { bigint: true }).ino)
    } finally {
      hook.mock.restore()
      rmSync(published, { force: true })
    }
  }
})

test('a copy leaves nothing beside the folder it fills', () => {
  copyBrandAssets(BRAND, output)
  writeFileSync(path.join(output, 'logo', 'retired.svg'), '<svg/>')
  copyBrandAssets(BRAND, output)

  assert.deepEqual(readdirSync(folder), ['mexerica'])
})

test('copies that overlap all finish and leave one complete copy', async () => {
  await copyFromFourProcesses()

  const alone = path.join(folder, 'alone')

  copyBrandAssets(BRAND, alone)
  assert.deepEqual(listing(), listing(alone))
  assert.deepEqual(readdirSync(folder).sort(), ['alone', 'mexerica'])
})

test('copies that overlap still clear a file left over from an earlier copy', async () => {
  copyBrandAssets(BRAND, output)
  const once = listing()

  writeFileSync(path.join(output, 'logo', 'retired.svg'), '<svg/>')
  mkdirSync(path.join(output, 'mexeriquinhas/retired/64'), { recursive: true })
  for (let frame = 0; frame < 50; frame++)
    writeFileSync(path.join(output, `mexeriquinhas/retired/64/parado-${frame}.webp`), 'old')
  writeFileSync(path.join(output, 'logo', 'mexerica-simbolo.svg'), '<svg/>')
  await copyFromFourProcesses()

  assert.deepEqual(listing(), once)
  assert.deepEqual(readdirSync(folder), ['mexerica'])
})

test('a missing brand folder says where it looked', () => {
  assert.throws(() => copyBrandAssets(path.join(output, 'nowhere'), output), /brand\/ not found at/)
})

test('files outside the list are not copied', () => {
  copyBrandAssets(BRAND, output)

  assert.ok(!existsSync(path.join(output, 'logo', 'LEIA-ME.txt')))
  assert.ok(!existsSync(path.join(output, 'LEIA-ME.txt')))
  assert.ok(!existsSync(path.join(output, 'mexeriquinhas/base/referencia.png')))
  assert.deepEqual(readdirSync(output).sort(), ['figurinhas', 'login', 'logo', 'mexeriquinhas'])
  assert.equal(readdirSync(path.join(output, 'logo')).length, 4)
  assert.deepEqual(readdirSync(path.join(output, 'login')).sort(), [
    'ilustracao-entrada.png',
    'mexeriquinha-feliz.png',
    'mexeriquinha-pensativo.png',
    'mexeriquinha-preocupado.png',
  ])
})
