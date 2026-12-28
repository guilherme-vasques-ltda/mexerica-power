#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import ts from 'typescript'

const REPO_ROOT = path.resolve(import.meta.dirname, '..')
const BASELINE_PATH = path.join(import.meta.dirname, 'layer-imports.baseline.json')

const SCAN_ROOTS = ['apps/backend/src', 'apps/desktop/src', 'apps/desktop/electron', 'packages']

const SOURCE_EXTENSIONS = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u
const TEST_FILE_PATTERN = /(?:\.(?:test|spec)\.[^/]+$|\/__tests__\/|\/test-fixtures\/|\/testing\/)/u

export const LAYER_RULES = [
  { id: 'packages->apps', from: 'packages/', to: 'apps/', kind: 'any' },
  { id: 'backend->desktop', from: 'apps/backend/', to: 'apps/desktop/', kind: 'any' },
  { id: 'desktop->backend', from: 'apps/desktop/', to: 'apps/backend/', kind: 'any' },
  {
    id: 'desktop/electron->desktop/src',
    from: 'apps/desktop/electron/',
    to: 'apps/desktop/src/',
    kind: 'any',
  },
  {
    id: 'desktop/src->desktop/electron:runtime',
    from: 'apps/desktop/src/',
    to: 'apps/desktop/electron/',
    kind: 'runtime',
  },
  {
    id: 'desktop/src->desktop/electron:type',
    from: 'apps/desktop/src/',
    to: 'apps/desktop/electron/',
    kind: 'type',
  },
  {
    id: 'backend/mexerica->backend/routes',
    from: 'apps/backend/src/mexerica/',
    to: 'apps/backend/src/routes/',
    kind: 'any',
  },
  {
    id: 'backend/mexerica->backend/middleware',
    from: 'apps/backend/src/mexerica/',
    to: 'apps/backend/src/middleware/',
    kind: 'any',
  },
]

function scriptKindFor(filePath) {
  if (filePath.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (filePath.endsWith('.jsx')) return ts.ScriptKind.JSX
  if (/\.(?:js|mjs|cjs)$/u.test(filePath)) return ts.ScriptKind.JS

  return ts.ScriptKind.TS
}

function isTypeOnlyImportClause(clause) {
  if (!clause) return false
  if (clause.isTypeOnly) return true
  if (clause.name) return false
  const bindings = clause.namedBindings

  if (!bindings || !ts.isNamedImports(bindings)) return false

  return bindings.elements.length > 0 && bindings.elements.every((el) => el.isTypeOnly)
}

function isTypeOnlyExport(node) {
  if (node.isTypeOnly) return true
  const clause = node.exportClause

  if (!clause || !ts.isNamedExports(clause)) return false

  return clause.elements.length > 0 && clause.elements.every((el) => el.isTypeOnly)
}

export function extractImports(sourceText, filePath = 'file.ts') {
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    false,
    scriptKindFor(filePath),
  )
  const found = []

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      found.push({
        specifier: node.moduleSpecifier.text,
        typeOnly: isTypeOnlyImportClause(node.importClause),
      })

      return
    }
    if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      found.push({
        specifier: node.moduleSpecifier.text,
        typeOnly: isTypeOnlyExport(node),
      })

      return
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0
    ) {
      const first = node.arguments[0]

      if (first && ts.isStringLiteralLike(first)) {
        found.push({ specifier: first.text, typeOnly: false })
      }
    }
    ts.forEachChild(node, visit)
  }

  visit(sourceFile)

  return found
}

export function resolveSpecifier(fromFile, specifier) {
  const normalizedFrom = fromFile.replaceAll('\\', '/')

  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    return path.posix.normalize(path.posix.join(path.posix.dirname(normalizedFrom), specifier))
  }
  if (specifier.startsWith('@/') && normalizedFrom.startsWith('apps/backend/src/')) {
    return path.posix.normalize(`apps/backend/src/${specifier.slice(2)}`)
  }

  return null
}

function matchesKind(ruleKind, typeOnly) {
  if (ruleKind === 'any') return true
  if (ruleKind === 'type') return typeOnly

  return !typeOnly
}

export function classifyEdge(fromFile, resolvedTarget, typeOnly, rules = LAYER_RULES) {
  const matched = []

  for (const rule of rules) {
    if (
      fromFile.startsWith(rule.from) &&
      resolvedTarget.startsWith(rule.to) &&
      matchesKind(rule.kind, typeOnly)
    ) {
      matched.push(rule.id)
    }
  }

  return matched
}

const LOCAL_SPECIFIER = /['"`]((?:\.\.?|@)\/[^'"`\n]*)/gu

/** Parsing is the slow part, so only a file that names some path across a layer is parsed. */
function namesAnotherLayer(file, text, rules) {
  const from = rules.filter((rule) => file.startsWith(rule.from))

  return [...text.matchAll(LOCAL_SPECIFIER)].some(([, specifier]) => {
    const target = resolveSpecifier(file, specifier)

    return target !== null && from.some((rule) => target.startsWith(rule.to))
  })
}

export function scanFiles(files, readSource, rules = LAYER_RULES) {
  const edges = Object.fromEntries(rules.map((rule) => [rule.id, []]))

  for (const file of files) {
    const normalizedFile = file.replaceAll('\\', '/')
    const text = readSource(normalizedFile)

    if (!namesAnotherLayer(normalizedFile, text, rules)) continue
    for (const { specifier, typeOnly } of extractImports(text, normalizedFile)) {
      const resolved = resolveSpecifier(normalizedFile, specifier)

      if (!resolved) continue
      for (const ruleId of classifyEdge(normalizedFile, resolved, typeOnly, rules)) {
        edges[ruleId].push(`${normalizedFile} -> ${resolved}`)
      }
    }
  }

  for (const list of Object.values(edges)) list.sort()

  const counts = Object.fromEntries(Object.entries(edges).map(([id, list]) => [id, list.length]))

  return { counts, edges }
}

export function evaluateRatchet(counts, ceilings, rules = LAYER_RULES) {
  const failures = []
  const tightenable = []

  for (const rule of rules) {
    const actual = counts[rule.id] ?? 0
    const ceiling = ceilings[rule.id]

    if (typeof ceiling !== 'number') {
      failures.push({ id: rule.id, actual, ceiling: null, reason: 'missing baseline ceiling' })
      continue
    }
    if (actual > ceiling) {
      failures.push({ id: rule.id, actual, ceiling, reason: 'exceeded ceiling' })
    } else if (actual < ceiling) {
      tightenable.push({ id: rule.id, actual, ceiling })
    }
  }

  return { failures, tightenable }
}

/** New files count before they are added to git, or the guard passes here and fails in CI. */
function listSourceFiles(root = REPO_ROOT) {
  const listed = ['ls-files', '--cached', '--others', '--exclude-standard', '--', ...SCAN_ROOTS]
  const out = execFileSync('git', listed, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })

  return out
    .split('\n')
    .filter(Boolean)
    .filter((file) => SOURCE_EXTENSIONS.test(file))
    .filter((file) => !TEST_FILE_PATTERN.test(file) && existsSync(path.join(root, file)))
}

function main() {
  const update = process.argv.includes('--update')
  const files = listSourceFiles()
  const { counts, edges } = scanFiles(files, (rel) =>
    readFileSync(path.join(REPO_ROOT, rel), 'utf8'),
  )

  if (update) {
    writeFileSync(BASELINE_PATH, `${JSON.stringify(counts, null, 2)}\n`)
    for (const rule of LAYER_RULES) console.log(`${rule.id}: ${counts[rule.id]}`)
    console.log(`baseline updated: ${path.relative(REPO_ROOT, BASELINE_PATH)}`)

    return
  }

  const ceilings = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'))
  const { failures, tightenable } = evaluateRatchet(counts, ceilings)

  for (const rule of LAYER_RULES) {
    const actual = counts[rule.id]
    const ceiling = ceilings[rule.id]

    if (typeof ceiling === 'number' && actual <= ceiling) {
      const hint =
        actual < ceiling
          ? ` (can tighten to ${actual} with \`bun run check:layers -- --update\`)`
          : ''

      console.log(`ok   ${rule.id}: ${actual}/${ceiling}${hint}`)
    }
  }

  if (failures.length > 0) {
    for (const failure of failures) {
      const ceilingText = failure.ceiling === null ? 'unset' : String(failure.ceiling)

      console.error(`FAIL ${failure.id}: ${failure.actual} (ceiling ${ceilingText})`)
      for (const edge of edges[failure.id] ?? []) console.error(`  ${edge}`)
    }
    console.error(
      '\nA layer boundary grew beyond its ceiling. Move shared contracts to a lower layer rather than raising the ceiling.',
    )
    process.exit(1)
  }

  if (tightenable.length > 0) {
    console.log(
      `\n${tightenable.length} rule(s) dropped below their ceiling — run \`bun run check:layers -- --update\` to lock in the progress.`,
    )
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main()
}
