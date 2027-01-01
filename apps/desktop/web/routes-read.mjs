// How web/routes.mjs reads a route out of an expression of the code.
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import ts from 'typescript'

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])

export function fileOf(from, id) {
  if (!id.startsWith('.')) return null
  const base = resolve(dirname(from), id.split('?')[0])

  return (
    [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')].find(
      (file) => /\.tsx?$/u.test(file) && existsSync(file),
    ) ?? null
  )
}

/** Constants and functions of a file, by name, as what they can be worth. */
export function ownNames(source) {
  const names = new Map()
  const add = (name, value) => names.set(name, [...(names.get(name) ?? []), value])
  const returns = (body) => {
    const found = []
    const visit = (node) => {
      if (ts.isReturnStatement(node) && node.expression) found.push(node.expression)
      else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit)
    }

    visit(body)

    return found
  }
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      add(node.name.text, node.initializer)
    if (ts.isFunctionDeclaration(node) && node.name && node.body)
      for (const value of returns(node.body)) add(node.name.text, value)
    ts.forEachChild(node, visit)
  }

  visit(source)

  return names
}

/** A file's names, with what it imports by name from the other files of the page. */
export function namesOf(files) {
  const own = new Map([...files].map(([file, source]) => [file, ownNames(source)]))

  return (file) => {
    const names = new Map(own.get(file))

    for (const statement of files.get(file).statements) {
      const from = ts.isImportDeclaration(statement) && fileOf(file, statement.moduleSpecifier.text)
      const bound = from && statement.importClause?.namedBindings

      if (!bound || !ts.isNamedImports(bound)) continue
      for (const element of bound.elements) {
        const value = own.get(from)?.get((element.propertyName ?? element.name).text)

        if (value) names.set(element.name.text, value)
      }
    }

    return names
  }
}

/** The texts an expression can be; a part that cannot be read is `\0`. */
export function texts(node, names, depth = 0) {
  const HOLE = ['\0']

  if (!node || depth > 6) return HOLE
  if (ts.isStringLiteralLike(node)) return [node.text]
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node))
    return texts(node.expression, names, depth)
  const join2 = (a, b) => a.flatMap((x) => b.map((y) => x + y)).slice(0, 40)

  if (ts.isTemplateExpression(node))
    return node.templateSpans.reduce(
      (all, span) =>
        join2(join2(all, texts(span.expression, names, depth + 1)), [span.literal.text]),
      [node.head.text],
    )
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
    return join2(texts(node.left, names, depth + 1), texts(node.right, names, depth + 1))
  if (ts.isConditionalExpression(node))
    return [...texts(node.whenTrue, names, depth + 1), ...texts(node.whenFalse, names, depth + 1)]
  if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) return texts(node.body, names, depth + 1)
  const name = ts.isIdentifier(node)
    ? node.text
    : ts.isCallExpression(node) && ts.isIdentifier(node.expression)
      ? node.expression.text
      : null
  const values = name && names.get(name)

  return values ? values.flatMap((value) => texts(value, names, depth + 1)).slice(0, 40) : HOLE
}

/** A route as the API would see it: no origin, no query, `:` for a part only known at run time. */
export function routeOf(text) {
  const path = text.replace(/^\0(?=\/)/u, '').replace(/[?#].*$/su, '')

  if (!/^\/[A-Za-z]/u.test(path)) return null

  return path
    .split('/')
    .map((part) => {
      if (part === '\0') return ':'
      // A hole stuck to the end of a name is a query or nothing.
      const word = part.replace(/\0+$/u, '')

      return word.includes('\0') ? ':' : word
    })
    .join('/')
    .replace(/\/$/u, '')
}

export function methodOf(call, names) {
  for (const arg of call.arguments) {
    if (ts.isObjectLiteralExpression(arg)) {
      const property = arg.properties.find((p) => p.name?.getText() === 'method')

      if (property) {
        const value = ts.isPropertyAssignment(property) ? property.initializer : property.name

        return texts(value, names).filter((m) => METHODS.has(m))
      }
    } else {
      const found = texts(arg, names).filter((m) => METHODS.has(m))

      if (found.length) return found
    }
  }

  return []
}
