// Reads the server's own source for the collections whose documents name a conversation or a Bot, so
// a new one cannot be left out of a Bot's deletion unnoticed (MEP-1606). For tests only.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import ts from 'typescript'

const ID_OF_ONE =
  /^(?:\w*(?:[sS]ession|[cC]onversation|[bB]ot)|channel|chat|task|subject|holder)Ids?$/
const namesOne = (field: string) => ID_OF_ONE.test(field) || field === 'bots' || field === 'channel'
/** A document kept under the id of a Bot or conversation says so where its `_id` is declared. */
const KEPT_UNDER_ONE = /\b(?:bot|conversation|session)\b|\$\{(?:bot|session)Id\}/i

type Source = {
  tree: ts.SourceFile
  types: Map<string, ts.Node>
  values: Map<string, ts.Expression>
  imports: Map<string, { from: string; name: string }>
  /** Files whose every export this one passes on. */
  passesOn: string[]
}

const plain = (node: ts.Expression): ts.Expression =>
  ts.isAsExpression(node) || ts.isSatisfiesExpression(node) ? plain(node.expression) : node

const filesIn = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)

    if (entry.isDirectory()) return filesIn(path)

    return /(?<!\.test|\.d)\.ts$/.test(entry.name) ? [path] : []
  })

function read(path: string): Source {
  const tree = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
  const source: Source = {
    tree,
    types: new Map(),
    values: new Map(),
    imports: new Map(),
    passesOn: [],
  }

  for (const node of tree.statements) {
    if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node))
      source.types.set(node.name.text, node)
    if (ts.isVariableStatement(node))
      for (const { name, initializer } of node.declarationList.declarations)
        if (initializer) source.values.set(name.getText(), plain(initializer))
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue
    if (!node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) continue
    const from = node.moduleSpecifier.text
    const names = ts.isImportDeclaration(node)
      ? node.importClause?.namedBindings
      : node.exportClause

    if (names && (ts.isNamedImports(names) || ts.isNamedExports(names)))
      for (const { name, propertyName } of names.elements)
        source.imports.set(name.text, { from, name: (propertyName ?? name).text })
    else if (ts.isExportDeclaration(node)) source.passesOn.push(from)
  }

  return source
}

/** `Collection<Row>`, when the function or constant around an untyped call says so. */
function declaredRow(call: ts.Node): ts.TypeNode | undefined {
  for (let node = call.parent; !ts.isSourceFile(node); node = node.parent) {
    const type =
      ts.isArrowFunction(node) || ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)
        ? node.type
        : undefined

    if (type) return type
  }

  return undefined
}

/**
 * Each collection opened by name anywhere under `root`, with the fields of its documents that name a
 * conversation or a Bot. One whose documents have no declared type is given as `untyped`.
 */
export function collectionsNamingOne(root: string): Map<string, string[]> {
  const sources = new Map<string, Source>()
  const sourceOf = (path: string) => {
    const source = sources.get(path) ?? read(path)

    sources.set(path, source)

    return source
  }
  const fileOf = (path: string, from: string) => {
    if (!from.startsWith('@/') && !from.startsWith('.')) return undefined
    const base = from.startsWith('@/') ? join(root, from.slice(2)) : join(dirname(path), from)

    return [`${base}.ts`, join(base, 'index.ts')].find((file) => existsSync(file))
  }
  const find = (
    path: string,
    name: string,
    kind: 'types' | 'values',
  ): { path: string; node: ts.Node } | undefined => {
    const source = sourceOf(path)
    const node = source[kind].get(name)

    if (node) return { path, node }
    const imported = source.imports.get(name)
    const next = imported && fileOf(path, imported.from)

    if (imported) return next ? find(next, imported.name, kind) : undefined
    for (const from of source.passesOn) {
      const file = fileOf(path, from)
      const passed = file && find(file, name, kind)

      if (passed) return passed
    }

    return undefined
  }

  /** The name itself, through as many constants as it passes. */
  const nameOf = (path: string, node: ts.Node): ts.Node | undefined => {
    if (!ts.isIdentifier(node)) return node
    const value = find(path, node.text, 'values')

    return value && nameOf(value.path, value.node)
  }

  const collect = (path: string, node: ts.Node, seen: Set<ts.Node>): string[] => {
    if (seen.has(node)) return []
    seen.add(node)
    const inside = () => {
      const fields: string[] = []

      ts.forEachChild(node, (child) => {
        fields.push(...collect(path, child, seen))
      })

      return fields
    }

    if (ts.isPropertySignature(node) || ts.isPropertyAssignment(node)) {
      const name = node.name.getText().replaceAll(/['"]/g, '')
      const says = ts.getJSDocCommentsAndTags(node).map((comment) => comment.getText())
      const one = namesOne(name) || (name === '_id' && KEPT_UNDER_ONE.test(says.join(' ')))

      return one ? [name, ...inside()] : inside()
    }
    if (ts.isTypeQueryNode(node)) {
      const value = find(path, node.exprName.getText(), 'values')

      return value ? collect(value.path, value.node, seen) : []
    }
    if (!ts.isTypeReferenceNode(node) && !ts.isExpressionWithTypeArguments(node)) return inside()
    const name = (ts.isTypeReferenceNode(node) ? node.typeName : node.expression).getText()
    const [of, keys] = node.typeArguments ?? []

    if (of && keys && (name === 'Pick' || name === 'Omit')) {
      const named = new Set(keys.getText().match(/\w+/g))

      return collect(path, of, new Set(seen)).filter((key) => named.has(key) === (name === 'Pick'))
    }
    const type = find(path, name, 'types')

    return [...(type ? collect(type.path, type.node, seen) : []), ...inside()]
  }

  const opened = new Map<string, { fields: Set<string>; typed: boolean }>()

  for (const path of filesIn(root)) {
    if (!readFileSync(path, 'utf8').includes('.collection')) continue
    const visit = (node: ts.Node): void => {
      ts.forEachChild(node, visit)
      if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return
      const [argument] = node.arguments

      if (node.expression.name.text !== 'collection' || !argument) return
      const value = nameOf(path, argument)

      if (!value || !ts.isStringLiteralLike(value)) return
      const entry = opened.get(value.text) ?? { fields: new Set(), typed: false }
      const row = node.typeArguments?.[0] ?? declaredRow(node)

      opened.set(value.text, entry)
      if (!row) return
      entry.typed = true
      for (const field of collect(path, row, new Set())) entry.fields.add(field)
    }

    visit(sourceOf(path).tree)
  }

  return new Map(
    [...opened].flatMap(([name, { fields, typed }]): [string, string[]][] => {
      if (!typed) return [[name, ['untyped']]]

      return fields.size ? [[name, [...fields].toSorted((a, b) => a.localeCompare(b, 'en'))]] : []
    }),
  )
}
