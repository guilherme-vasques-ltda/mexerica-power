import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { textKey } from '../../../scripts/sync-mexeriquinhas.mjs'

const root = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root))
const source = read('packages/mexeriquinhas/src/catalog.json')
const catalog = JSON.parse(source.toString('utf8'))

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** The 29 upstream face names the server still accepts, read from where it lists them. */
const upstreamFaces = [
  ...read('apps/backend/src/lib/agent/bot-avatars.ts')
    .toString('utf8')
    .matchAll(/^\s*'(\d{2}-[a-z0-9-]+)',$/gm),
].map((m) => m[1])

test('the catalog has 119 roles, 12 categories, 22 art sets and 9 frames', () => {
  assert.equal(catalog.roles.length, 119)
  assert.equal(catalog.categories.length, 12)
  assert.equal(catalog.arts.length, 22)
  assert.equal(catalog.frames.length, 9)
  assert.deepEqual(catalog.sizes, [64, 128, 256])
})

test('ids are unique, lowercase and hyphenated', () => {
  for (const ids of [
    catalog.roles.map((role) => role.id),
    catalog.categories.map((category) => category.id),
    catalog.arts,
    catalog.frames,
  ]) {
    assert.equal(new Set(ids).size, ids.length)
    for (const id of ids) assert.match(id, ID)
  }
})

test('no role id is an upstream face name or base', () => {
  assert.equal(upstreamFaces.length, 29)
  const taken = new Set([...upstreamFaces, 'base'])

  for (const role of catalog.roles) assert.ok(!taken.has(role.id), role.id)
})

test('every role has a name and points at a category and a drawn art set that exist', () => {
  const categories = new Set(catalog.categories.map((category) => category.id))
  const arts = new Set(catalog.arts)

  for (const role of catalog.roles) {
    assert.ok(role.name.trim(), role.id)
    assert.ok(role.pt.trim(), role.id)
    assert.ok(categories.has(role.category), `${role.id}: ${role.category}`)
    assert.ok(arts.has(role.art), `${role.id}: ${role.art}`)
    assert.notEqual(role.art, 'base', role.id)
    for (const alias of role.aliases ?? []) assert.equal(typeof alias, 'string', role.id)
  }
})

test('every art set has every frame at every size', () => {
  const missing = catalog.arts.flatMap((art) =>
    catalog.sizes.flatMap((size) =>
      catalog.frames
        .map((frame) => `brand/assets/mexeriquinhas/${art}/${size}/${frame}.webp`)
        .filter((path) => !existsSync(new URL(path, root))),
    ),
  )

  assert.deepEqual(missing, [])
})

const STICKERS = ['comemorar', 'combinado', 'pensando', 'uau', 'acenar']

test('every art set has its five stickers, 512 px PNGs registered with their hash', () => {
  const registered = new Map(
    read('brand/ARTE-HASHES.tsv')
      .toString('utf8')
      .split('\n')
      .map((line) => line.split('\t'))
      .map((cols) => [cols[0], cols[8]]),
  )

  assert.deepEqual(
    readdirSync(new URL('brand/assets/figurinhas/', root)).sort(),
    [...catalog.arts].sort(),
  )
  for (const art of catalog.arts)
    for (const sticker of STICKERS) {
      const path = `brand/assets/figurinhas/${art}/${sticker}.png`
      const file = read(path)

      assert.equal(file.toString('latin1', 1, 4), 'PNG', path)
      assert.deepEqual([file.readUInt32BE(16), file.readUInt32BE(20)], [512, 512], path)
      assert.equal(registered.get(path), createHash('sha256').update(file).digest('hex'), path)
    }
})

test('defaults name 21 roles, one for each art set a role uses', () => {
  const byId = new Map(catalog.roles.map((role) => [role.id, role]))
  const usedArts = new Set(catalog.roles.map((role) => role.art))
  const defaultArts = catalog.defaults.map((id) => byId.get(id)?.art)

  assert.equal(catalog.defaults.length, 21)
  assert.equal(new Set(catalog.defaults).size, 21)
  assert.ok(!defaultArts.includes(undefined), 'every default is a role')
  assert.equal(new Set(defaultArts).size, 21)
  assert.deepEqual(new Set(defaultArts), usedArts)
})

test('the roles that show the professional notice exist', () => {
  const ids = new Set(catalog.roles.map((role) => role.id))

  assert.ok(catalog.notProfessional.length > 0)
  for (const id of catalog.notProfessional) assert.ok(ids.has(id), id)
})

test('the helper roles say what they help with, not a regulated profession', () => {
  const labels = Object.fromEntries(catalog.roles.map((role) => [role.id, [role.en, role.pt]]))

  assert.deepEqual(labels.bananafit, ['Workout partner', 'Parceiro de treino'])
  assert.deepEqual(labels.saladinha, ['Meals & menus', 'Comida e cardápio'])
  assert.deepEqual(labels.calmaca, ['Lighter week', 'Semana mais leve'])
  assert.deepEqual(labels.abracai, ['Emotional support', 'Apoio emocional'])
  for (const [id, texts] of Object.entries(labels))
    for (const text of texts)
      assert.doesNotMatch(
        text,
        /personal trainer|nutri(?:cionista|tionist)|psic[óo]log|psycholog|terapeuta|therapist/i,
        id,
      )
})

test('no English role text repeats, and none names an agent', () => {
  const texts = catalog.roles.map((role) => role.en)

  assert.equal(new Set(texts).size, texts.length)
  for (const text of [...texts, ...catalog.categories.map((category) => category.en)]) {
    assert.ok(text.trim(), 'empty text')
    assert.doesNotMatch(text, /\bagents?\b/i)
    assert.doesNotMatch(text, /\|/)
  }
})

test('the Desktop and server copies are byte for byte the source', () => {
  for (const copy of [
    'apps/desktop/src/mexerica/catalog.json',
    'apps/backend/src/lib/agent/mexeriquinhas.json',
  ]) {
    assert.ok(read(copy).equals(source), `${copy}: run node scripts/sync-mexeriquinhas.mjs`)
  }
})

/** `key: t('text')` entries of one exported object in catalogText.ts. */
function textEntries(file, name) {
  const body = file.match(new RegExp(`export const ${name}[^{]*\\{([^}]*)\\}`))?.[1]

  assert.ok(body, `${name} is in catalogText.ts`)

  return [...body.matchAll(/^\s*'?([a-z0-9-]+)'?: t\('((?:\\.|[^'\\])*)'\),$/gm)].map((m) => [
    m[1],
    m[2].replace(/\\(.)/g, '$1'),
  ])
}

test('catalogText.ts has one entry for each role and category, keyed by its text and context', () => {
  const file = read('apps/desktop/src/mexerica/catalogText.ts').toString('utf8')

  assert.deepEqual(
    textEntries(file, 'ROLE_TEXT'),
    catalog.roles.map((role) => [role.id, textKey(role)]),
  )
  assert.deepEqual(
    textEntries(file, 'CATEGORY_TEXT'),
    catalog.categories.map((category) => [category.id, textKey(category)]),
  )
})

test('a context is a lowercase word', () => {
  for (const item of [...catalog.roles, ...catalog.categories])
    if ('context' in item) assert.match(item.context, /^[a-z]+$/, item.id)
})

test('the Portuguese picker translates each searchable label with the catalog text', () => {
  const messages = JSON.parse(read('apps/desktop/src/i18n/locales/pt-BR.json'))

  for (const item of [...catalog.roles, ...catalog.categories]) {
    assert.equal(messages[textKey(item)], item.pt, item.id)
  }
})

/**
 * Catalog texts that are also app strings in the same sense, so one translation serves
 * both. Add one here only after checking every other use means the same thing.
 */
const SAME_SENSE = new Set(['Automation', 'Design', 'WhatsApp'])

/** Every literal passed to t() in the Desktop outside catalogText.ts, as i18n.test.ts reads them. */
function appKeys() {
  const desktop = fileURLToPath(new URL('apps/desktop/', root))
  const skip = new Set([
    join(desktop, 'src/mexerica/catalogText.ts'),
    join(desktop, 'src/i18n/index.ts'),
    join(desktop, 'electron/main/i18n.ts'),
  ])
  const call = /\bt\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g
  const keys = new Set()

  for (const dir of ['src', 'electron'])
    for (const entry of readdirSync(join(desktop, dir), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !/\.tsx?$/.test(entry.name) || entry.name.includes('.test.')) continue
      const path = join(entry.parentPath, entry.name)

      if (skip.has(path)) continue
      for (const m of readFileSync(path, 'utf8').matchAll(call))
        keys.add(m[2].replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c)))
    }

  return keys
}

test('a catalog text that is also an app string has a context, unless reviewed as the same sense', () => {
  const app = appKeys()
  const shared = [...catalog.roles, ...catalog.categories]
    .map(textKey)
    .filter((key) => !key.includes('|') && app.has(key) && !SAME_SENSE.has(key))

  assert.deepEqual(
    shared,
    [],
    'give these a "context" in catalog.json (another sense elsewhere) or list them in SAME_SENSE',
  )
  for (const key of SAME_SENSE) assert.ok(app.has(key), `${key} is no longer shared: drop it`)
})
