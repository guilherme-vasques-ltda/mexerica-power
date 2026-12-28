// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

import { expect, test } from 'bun:test'

import { ORIGIN_CATALOG, RETIRED_COLLECTIONS, fateOf, pendingCollections } from './catalog'
import { ORIGIN_DOMAINS } from './run'

const SRC = join(import.meta.dir, '../../..')
const COLLECTION = /\.collection(?:<[^()]*?>)?\(\s*(['"`]?)(\w+)\1\s*\)/gs
const CONSTANT = /const\s+([A-Z_][A-Z0-9_]*)\s*=\s*(['"]?)(\w+)\2\s*$/gm
const GRIDFS = /new GridFSBucket\([\s\S]{0,120}?bucketName:\s*['"](\w+)['"]/g
/** Code that reads the customer's own database, not this server's. */
const EXTERNAL = ['lib/database-catalog/']

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)

    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sources(path)

    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : []
  })
}

/** The inherited collections the code opens: by name, through a constant, or as a GridFS bucket. */
function collectionsInCode() {
  const files = sources(SRC).map(
    (path) => [relative(SRC, path), readFileSync(path, 'utf8')] as const,
  )
  const constants = new Map<string, Set<string>>()

  for (const [, text] of files)
    for (const [, name, quote, value] of text.matchAll(CONSTANT)) {
      const values = constants.get(name!) ?? new Set()

      values.add(quote ? value! : `@${value!}`)
      constants.set(name!, values)
    }
  const resolve = (name: string, seen = new Set<string>()): string[] =>
    seen.has(name)
      ? []
      : [...(constants.get(name) ?? [])].flatMap((value) =>
          value.startsWith('@') ? resolve(value.slice(1), seen.add(name)) : [value],
        )
  const found = new Map<string, { path: string; external: boolean }>()
  const add = (name: string, path: string) => {
    if (name.startsWith('mexerica_')) return
    const external = EXTERNAL.some((dir) => path.startsWith(dir))

    found.set(name, { path, external: external && (found.get(name)?.external ?? true) })
  }

  for (const [path, text] of files) {
    for (const [, quote, name] of text.matchAll(COLLECTION))
      for (const collection of quote ? [name!] : resolve(name!)) add(collection, path)
    for (const [, bucket] of text.matchAll(GRIDFS)) {
      add(`${bucket!}.files`, path)
      add(`${bucket!}.chunks`, path)
    }
  }

  return found
}

test('every inherited collection, GridFS buckets included, has a fate on erasure', () => {
  const missing = [...collectionsInCode()].filter(([name]) => !Object.hasOwn(ORIGIN_CATALOG, name))

  expect(missing.map(([name, { path }]) => `${name} (${path})`)).toEqual([])
})

test('the catalog names only collections the code uses', () => {
  const inCode = collectionsInCode()

  expect(
    Object.keys(ORIGIN_CATALOG).filter(
      (name) => !inCode.has(name) && !RETIRED_COLLECTIONS.has(name),
    ),
  ).toEqual([])
  // A retired collection that the code opens again is not retired.
  expect([...RETIRED_COLLECTIONS].filter((name) => inCode.has(name))).toEqual([])
})

test("a collection of the customer's own database is never this server's to erase", () => {
  for (const [name, { external }] of collectionsInCode()) {
    const fates = ORIGIN_CATALOG[name]!

    expect([name, fates.every((fate) => 'external' in fate)]).toEqual([name, external])
  }
})

test('a domain touches only the collections the catalog gives it', () => {
  for (const domain of ORIGIN_DOMAINS)
    for (const name of domain.collections) {
      const fate = fateOf(name, domain.kind)

      expect([domain.name, name, fate && 'by' in fate ? fate.by : fate]).toEqual([
        domain.name,
        name,
        domain.name,
      ])
    }
})

test('every collection the catalog gives a domain is one it erases', () => {
  for (const [name, [team, account]] of Object.entries(ORIGIN_CATALOG))
    for (const [kind, fate] of [
      ['team', team],
      ['account', account],
    ] as const) {
      if (!('by' in fate)) continue
      const domain = ORIGIN_DOMAINS.find((each) => each.name === fate.by && each.kind === kind)

      expect([name, kind, domain?.collections.includes(name)]).toEqual([name, kind, true])
    }
})

test('a collection with no eraser yet holds every job of its kind', () => {
  expect(pendingCollections('team')).not.toContain('agent_conversations')
  expect(pendingCollections('team')).toContain('team_byos_bindings')
  expect(pendingCollections('team')).toContain('agent_todos')
  expect(pendingCollections('team')).not.toContain('boards')
  expect(pendingCollections('account')).toContain('personal_credentials')
  expect(pendingCollections('account')).not.toContain('vault_items')
})
