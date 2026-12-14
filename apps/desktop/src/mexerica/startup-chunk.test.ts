import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { test } from 'node:test'

import ts from 'typescript'

// The workspace renders only after sign-in resolves, so App.tsx loads it with
// lazy(): the window paints before its code is parsed. A static import of it
// anywhere the entry reaches puts it back in the first chunk.

const SRC = join(import.meta.dirname, '..')
const ENTRY = join(SRC, 'main.tsx')
const WORKSPACE = join(SRC, 'app/workspace/Workspace.tsx')

function resolveImport(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null
  const base = join(dirname(from), spec.split('?')[0])
  const candidates = [base, ...['.ts', '.tsx', '/index.ts', '/index.tsx'].map((ext) => base + ext)]

  if (/\.js$/.test(base))
    candidates.push(base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'))

  return candidates.find((path) => existsSync(path) && statSync(path).isFile()) ?? null
}

function typeOnly(node: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isExportDeclaration(node)) return node.isTypeOnly
  const clause = node.importClause

  if (!clause) return false
  if (clause.isTypeOnly) return true
  const named = clause.namedBindings

  return (
    !clause.name &&
    named !== undefined &&
    ts.isNamedImports(named) &&
    named.elements.length > 0 &&
    named.elements.every((element) => element.isTypeOnly)
  )
}

// Every module the entry reaches through static imports, with the chain that
// first reached it. Dynamic import() calls start chunks of their own.
function staticGraph(entry: string): Map<string, string | null> {
  const parent = new Map<string, string | null>([[entry, null]])
  const queue = [entry]

  for (let file = queue.shift(); file; file = queue.shift()) {
    if (!/\.tsx?$/.test(file)) continue
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)

    for (const node of source.statements) {
      if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue
      if (!node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier) || typeOnly(node))
        continue
      const target = resolveImport(file, node.moduleSpecifier.text)

      if (!target || parent.has(target)) continue
      parent.set(target, file)
      queue.push(target)
    }
  }

  return parent
}

function chain(graph: Map<string, string | null>, file: string): string {
  const path: string[] = []

  for (let at: string | null | undefined = file; at; at = graph.get(at))
    path.unshift(relative(SRC, at))

  return path.join(' -> ')
}

test('the workspace stays out of the entry chunk', () => {
  const graph = staticGraph(ENTRY)

  assert.ok(graph.size > 20, 'the entry graph resolves its imports')
  assert.ok(existsSync(WORKSPACE), 'the workspace module is where this guard looks')
  assert.equal(
    graph.has(WORKSPACE),
    false,
    `Workspace is statically imported from the entry: ${graph.has(WORKSPACE) ? chain(graph, WORKSPACE) : ''}`,
  )
})
