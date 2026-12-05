import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

import { expect, test } from 'bun:test'

import { MEXERICA_TEAM_DATA } from './registry'

const SRC = join(import.meta.dir, '../..')
const COLLECTION = /\.collection(?:<[^()]*?>)?\(\s*['"`](mexerica_[a-z0-9_]+)['"`]/gs

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)

    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sources(path)

    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : []
  })
}

function collectionsInCode() {
  const found = new Map<string, string>()

  for (const path of sources(SRC))
    for (const match of readFileSync(path, 'utf8').matchAll(COLLECTION))
      found.set(match[1]!, relative(SRC, path))

  return found
}

test('every collection Mexerica creates says what happens to it on export and deletion', () => {
  const listed = new Set(MEXERICA_TEAM_DATA.map((entry) => entry.collection))
  const missing = [...collectionsInCode()].filter(([name]) => !listed.has(name))

  expect(missing.map(([name, path]) => `${name} (${path})`)).toEqual([])
})

test('the list names only collections the code uses, once each', () => {
  const inCode = collectionsInCode()
  const names = MEXERICA_TEAM_DATA.map((entry) => entry.collection)

  expect(names.filter((name) => !inCode.has(name))).toEqual([])
  expect(new Set(names).size).toBe(names.length)
})

test('every collection goes on deletion, expires on its own, or says why it stays', () => {
  const unaccounted = MEXERICA_TEAM_DATA.filter(
    (entry) =>
      !entry.eraseTeam && !entry.eraseAccount && !entry.expiresWithin && !entry.keptBecause,
  )

  expect(unaccounted.map((entry) => entry.collection)).toEqual([])
})
