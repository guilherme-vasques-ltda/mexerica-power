import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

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

test('catalogText.ts has one entry for each role and category, with its English text', () => {
  const file = read('apps/desktop/src/mexerica/catalogText.ts').toString('utf8')
  const english = (key) => key.replace(/\|\w+$/, '')

  assert.deepEqual(
    textEntries(file, 'ROLE_TEXT').map(([id, key]) => [id, english(key)]),
    catalog.roles.map((role) => [role.id, role.en]),
  )
  assert.deepEqual(
    textEntries(file, 'CATEGORY_TEXT').map(([id, key]) => [id, english(key)]),
    catalog.categories.map((category) => [category.id, category.en]),
  )
})

test('the generated files are what the sync script writes', () => {
  execFileSync(
    process.execPath,
    [new URL('scripts/sync-mexeriquinhas.mjs', root).pathname, '--check'],
    {
      stdio: 'pipe',
    },
  )
})
