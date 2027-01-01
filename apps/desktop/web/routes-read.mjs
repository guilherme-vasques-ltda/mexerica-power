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

/** What a function can answer: the expressions it returns. */
function returnsOf(fn) {
  if (!fn.body) return []
  if (!ts.isBlock(fn.body)) return [fn.body]
  const found = []
  const visit = (node) => {
    if (ts.isReturnStatement(node) && node.expression) found.push(node.expression)
    else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit)
  }

  visit(fn.body)

  return found
}

/** Constants and functions of a file, by name, each with the names it was written among. */
function ownNames(source, names) {
  const add = (name, node) => names.set(name, [...(names.get(name) ?? []), { node, names }])
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      add(node.name.text, node.initializer)
    if (ts.isFunctionDeclaration(node) && node.name && node.body) add(node.name.text, node)
    ts.forEachChild(node, visit)
  }

  visit(source)

  return names
}

/** A file's names, with what it imports by name from the other files of the page. */
export function namesOf(files) {
  const all = new Map([...files].map(([file, source]) => [file, ownNames(source, new Map())]))
  const own = new Map([...all].map(([file, names]) => [file, new Map(names)]))

  for (const [file, source] of files)
    for (const statement of source.statements) {
      const from = ts.isImportDeclaration(statement) && fileOf(file, statement.moduleSpecifier.text)
      const bound = from && statement.importClause?.namedBindings

      if (!bound || !ts.isNamedImports(bound)) continue
      for (const element of bound.elements) {
        const value = own.get(from)?.get((element.propertyName ?? element.name).text)

        if (value) all.get(file).set(element.name.text, value)
      }
    }

  return (file) => all.get(file)
}

/** The functions of the page a call runs, each with its parameters worth what the call gives. */
export function called(call, names) {
  if (!ts.isIdentifier(call.expression)) return []

  return (names.get(call.expression.text) ?? [])
    .filter(({ node }) => node && ts.isFunctionLike(node))
    .map(({ node: fn, names: around }) => {
      const inside = new Map(around)

      for (const [index, { name }] of fn.parameters.entries())
        if (ts.isIdentifier(name)) {
          const given = call.arguments?.[index]

          inside.set(name.text, given ? [{ node: given, names }] : [])
        }

      return { fn, names: inside }
    })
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
  if (ts.isCallExpression(node)) {
    const answers = called(node, names).flatMap(({ fn, names: inside }) =>
      returnsOf(fn).flatMap((value) => texts(value, inside, depth + 1)),
    )

    return answers.length ? answers.slice(0, 40) : HOLE
  }
  const values = ts.isIdentifier(node) ? names.get(node.text) : null

  return values?.length
    ? values.flatMap((value) => texts(value.node, value.names, depth + 1)).slice(0, 40)
    : HOLE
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

/**
 * A request written down to be sent elsewhere: `{ method, path }`, `['POST', path]` or, with the
 * method said only where it is sent, `{ path, body }`.
 */
export function written(node, names) {
  let method = null
  let path = null

  if (ts.isObjectLiteralExpression(node)) {
    const of = (name) => {
      const property = node.properties.find((p) => p.name?.getText() === name)

      return property && (ts.isPropertyAssignment(property) ? property.initializer : property.name)
    }

    method = of('method')
    path = of('path')
    if (!method && path && of('body')) return { methods: [], path }
  } else if (ts.isArrayLiteralExpression(node)) [method, path] = node.elements
  if (!method || !path) return null
  const methods = texts(method, names).filter((m) => METHODS.has(m))

  return methods.length ? { methods, path } : null
}

/** Whether a request takes options, its method maybe among them, that are written somewhere else. */
export function optionsFromOutside(call) {
  const options = call.arguments?.[1]

  return Boolean(
    options &&
    (!ts.isObjectLiteralExpression(options) || options.properties.some(ts.isSpreadAssignment)),
  )
}
