#!/usr/bin/env node
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

// madge depends on typescript, so it is always present alongside it.
import ts from 'typescript'

import { importGraph } from './mexerica/import-graph.mjs'

// The graph leaves out the `import type` edges that TypeScript erases, so the
// tally reflects real cycles. The baseline is a ratchet: known cycles are
// recorded, new ones fail.

const REPO_ROOT = path.resolve(import.meta.dirname, '..')
const BASELINE = path.join(import.meta.dirname, 'import-cycles.baseline.json')

const TARGETS = [
  {
    name: 'backend',
    base: 'apps/backend/src',
    roots: ['apps/backend/src'],
    extensions: ['ts'],
    tsConfig: 'apps/backend/tsconfig.json',
  },
  {
    name: 'desktop',
    base: 'apps/desktop',
    roots: ['apps/desktop/src', 'apps/desktop/electron'],
    extensions: ['ts', 'tsx'],
    tsConfig: 'apps/desktop/tsconfig.app.json',
  },
]

/** Same cycle, same string: rotate to the smallest member, then compare. */
export function canonicalCycle(cycle) {
  let best = 0

  for (let i = 1; i < cycle.length; i++) if (cycle[i] < cycle[best]) best = i

  return [...cycle.slice(best), ...cycle.slice(0, best)]
}

export function canonicalCycles(cycles) {
  return cycles.map((cycle) => canonicalCycle(cycle).join(' -> ')).sort()
}

export function compareToBaseline(found, recorded) {
  const before = new Set(recorded)
  const now = new Set(found)

  return {
    added: found.filter((cycle) => !before.has(cycle)),
    removed: recorded.filter((cycle) => !now.has(cycle)),
  }
}

/** tsconfig is JSONC (comments, trailing commas), so plain JSON.parse chokes on it. */
export function parseTsConfig(file, text) {
  const { config, error } = ts.parseConfigFileTextToJson(file, text)

  if (error) throw new Error(`${file}: ${ts.flattenDiagnosticMessageText(error.messageText, '\n')}`)

  return config
}

// Split targets into measurable and absent. A target can be legitimately absent
// from this tree, and madge then returns nothing, which the ratchet would read
// as every recorded cycle having been resolved.
export function partitionTargets(targets, rootExists) {
  const present = []
  const skipped = []

  for (const target of targets) {
    const found = target.roots.filter((root) => rootExists(root))

    if (found.length === target.roots.length) {
      present.push(target)
      continue
    }
    // All roots gone is a different tree; some roots gone is a mistake.
    if (found.length > 0) {
      const missing = target.roots.filter((root) => !found.includes(root))

      throw new Error(
        `${target.name}: roots missing from an otherwise present target: ${missing.join(', ')}`,
      )
    }
    skipped.push(target.name)
  }

  return { present, skipped }
}

/** The graph with each file named from `base`, in the one order that makes the cycles repeatable. */
function namedFrom(base, graph) {
  const name = (file) => path.relative(base, file).replaceAll('\\', '/')

  return Object.fromEntries(
    [...graph]
      .map(([file, targets]) => [name(file), targets.map(name).sort()])
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  )
}

async function analyze(name) {
  const target = TARGETS.find((entry) => entry.name === name)

  if (!target) throw new Error(`unknown target ${name}`)

  const { default: madge } = await import('madge')
  const graph = importGraph({
    roots: target.roots.map((root) => path.join(REPO_ROOT, root)),
    extensions: target.extensions,
    tsConfig: path.join(REPO_ROOT, target.tsConfig),
  })
  const result = await madge(namedFrom(path.join(REPO_ROOT, target.base), graph))

  return canonicalCycles(result.circular())
}

/** One child per target, so that they are measured at the same time. */
async function analyzeInChild(name) {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [import.meta.filename, '--analyze', name],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    },
  )

  return JSON.parse(stdout)
}

function report(name, { added, removed }) {
  for (const cycle of added) console.error(`  NEW    ${name}: ${cycle}`)
  for (const cycle of removed) console.error(`  GONE   ${name}: ${cycle}`)
}

async function main() {
  const args = process.argv.slice(2)

  const analyzeIndex = args.indexOf('--analyze')

  if (analyzeIndex !== -1) {
    process.stdout.write(JSON.stringify(await analyze(args[analyzeIndex + 1])))

    return
  }

  const update = args.includes('--update')
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'))
  const { present: targets, skipped } = partitionTargets(TARGETS, (root) =>
    existsSync(path.join(REPO_ROOT, root)),
  )

  for (const name of skipped) console.log(`skip ${name}: none of its roots exist here`)
  const found = Object.fromEntries(
    await Promise.all(targets.map(async ({ name }) => [name, await analyzeInChild(name)])),
  )

  if (update) {
    // TARGETS decides which keys exist; the tree only decides which can be
    // measured now. Drops a target removed from TARGETS, carries one that is
    // merely absent from this checkout.
    const next = {}

    for (const target of TARGETS)
      next[target.name] = found[target.name] ?? baseline[target.name] ?? []
    writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`)
    for (const target of targets) console.log(`${target.name}: ${found[target.name].length} cycles`)
    console.log(`baseline updated: ${path.relative(REPO_ROOT, BASELINE)}`)

    return
  }

  let drifted = false

  for (const target of targets) {
    const diff = compareToBaseline(found[target.name], baseline[target.name] ?? [])

    if (diff.added.length === 0 && diff.removed.length === 0) {
      console.log(`ok  ${target.name}: ${found[target.name].length} cycles, all known`)
      continue
    }
    drifted = true
    console.error(`FAIL ${target.name}: ${diff.added.length} new, ${diff.removed.length} resolved`)
    report(target.name, diff)
  }

  if (drifted) {
    console.error(
      '\nA NEW cycle means two modules now depend on each other — break it rather than record it.' +
        '\nA GONE cycle means the baseline is stale: run `bun run check:cycles -- --update`.',
    )
    process.exit(1)
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main()
}
