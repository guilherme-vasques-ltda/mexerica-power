// The API routes the page may ask its server for, read from the code the page is built from.
//   node web/routes.mjs            writes the list the server enforces
//   node web/routes.mjs --check    fails when the list and the code part; web:build runs it
//   node web/routes.mjs --report   also says what could not be read
// A list behind the code fails no test: what it does not name stays closed.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import ts from 'typescript'

import * as rulesOfList from './routes-rules.mjs'

import {
  called,
  fileOf,
  methodOf,
  namesOf,
  optionsFromOutside,
  routeOf,
  texts,
  written,
} from './routes-read.mjs'

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const backend = resolve(desktop, '../backend/src')
export const LIST = join(backend, 'mexerica/web-server/routes.json')
const ENTRIES = ['web/entry.ts', 'web/channels-more.ts', 'src/main.tsx', 'electron/preload.ts']

/** Every file the page's build reaches, with the stand-ins the build puts in. */
export function sources(swaps) {
  const seen = new Map()
  const queue = ENTRIES.map((entry) => join(desktop, entry))

  while (queue.length) {
    const file = queue.pop()

    if (seen.has(file)) continue
    const source = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    )

    seen.set(file, source)
    const visit = (node) => {
      let id = null

      if (
        (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) ||
        (ts.isExportDeclaration(node) && !node.isTypeOnly)
      )
        id = node.moduleSpecifier
      else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
        id = node.arguments[0]
      if (id && ts.isStringLiteralLike(id)) {
        const next = fileOf(file, id.text)

        if (next) queue.push(swaps.get(next.replace(/\.tsx?$/u, '')) ?? next)
      }
      ts.forEachChild(node, visit)
    }

    visit(source)
  }

  return seen
}

/** The functions that send a request; another call counts only when it names its method. */
const SENDS =
  /(?:^|\.)(?:call(?:Json|Text|Multipart|Api)?|fetch(?:WithRetry)?|\w*[Rr]equest|read|write|send)$/u
const READS = /(?:^|\.)(?:fetch|read|callText)$/u

/** How many functions of the page a route is followed through on its way to the one that sends. */
const STEPS = 3

/** Every route text in the page's code, with the method when the call says it. */
export function asked(files) {
  const found = []
  const namesIn = namesOf(files)
  const routesOf = (node, names) => texts(node, names).map(routeOf).filter(Boolean)

  const add = (node, names, methods) => {
    const source = node.getSourceFile()
    const line = source.getLineAndCharacterOfPosition(node.pos).line + 1
    const at = `${source.fileName.slice(desktop.length + 1)}:${String(line)}`

    for (const route of routesOf(node, names)) found.push({ route, methods, at })
  }
  const visit = (node, names, steps) => {
    const request = written(node, names)

    if (request) add(request.path, names, request.methods)
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const args = node.arguments ?? []
      const callee = node.expression.getText()
      const said = methodOf(node, names)
      const assumed = READS.test(callee) && !optionsFromOutside(node) ? ['GET'] : []

      if (said.length || SENDS.test(callee))
        for (const arg of args) add(arg, names, said.length ? said : assumed)
      if (steps && args.some((arg) => routesOf(arg, names).length))
        for (const { fn, names: inside } of called(node, names)) visit(fn.body, inside, steps - 1)
    }
    ts.forEachChild(node, (child) => visit(child, names, steps))
  }

  for (const [file, source] of files) visit(source, namesIn(file), STEPS)

  return found
}

const split = (path) => path.split('/')

/** `:` in the code only stands where the API also takes a value, never for a route's own words. */
const fits = (route, pattern) => {
  const a = split(route)
  const b = split(pattern)

  return (
    a.length === b.length && a.every((part, i) => (b[i].startsWith(':') ? true : part === b[i]))
  )
}

const under = (family) => (pattern) => {
  const a = split(family)
  const b = split(pattern)

  return (
    b.length >= a.length &&
    a.every((part, i) => (part === ':' ? b[i].startsWith(':') : part === b[i]))
  )
}

/** The families whose own word no string in the code has any more. */
export function stale(files, families) {
  const written = []

  for (const source of files.values()) {
    const visit = (node) => {
      if (
        ts.isStringLiteralLike(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddleOrTemplateTail(node)
      )
        written.push(node.text)
      ts.forEachChild(node, visit)
    }

    visit(source)
  }
  const all = written.join('\n')

  return families.filter((family) => !all.includes(split(family).at(-1)))
}

export function generate({ files, declared, refused, families, added }) {
  const list = new Set()
  const unmatched = []
  const patterns = declared.map((key) => key.split(' '))

  for (const { route, methods, at } of asked(files)) {
    const hits = patterns.filter(([, pattern]) => fits(route, pattern))
    // A call that does not say its method is read as any the API has for the path.
    const chosen = methods.length ? hits.filter(([method]) => methods.includes(method)) : hits

    if (!chosen.length) unmatched.push(`${methods.join('|') || '?'} ${route}  ${at}`)
    for (const [method, pattern] of chosen) list.add(`${method} ${pattern}`)
  }
  for (const [method, pattern] of patterns)
    if (families.some((family) => under(family)(pattern))) list.add(`${method} ${pattern}`)
  for (const key of added) list.add(key)
  const closed = {}

  for (const key of [...list].sort()) {
    if (added.includes(key)) continue
    const why = Object.keys(refused).find((reason) => refused[reason].some((r) => r.test(key)))

    if (!why) continue
    list.delete(key)
    ;(closed[why] ??= []).push(key)
  }

  return {
    list: { passed: [...list].sort(), refused: closed },
    unmatched: [...new Set(unmatched)].sort(),
  }
}

function pageSources() {
  return sources(
    new Map(rulesOfList.SWAPS.map(([from, to]) => [join(desktop, from), join(desktop, 'web', to)])),
  )
}

export function current() {
  const declared = Object.keys(
    JSON.parse(readFileSync(join(backend, 'routes/route-access.json'), 'utf8')),
  )
  const files = pageSources()
  const { REFUSED: refused, FAMILIES: families, ADDED: added } = rulesOfList

  return {
    ...generate({ files, declared, refused, families, added }),
    stale: stale(files, families),
  }
}

/** The `x-atlas-`, `x-mexerica-` and `x-nuphos-` headers the page's code names. */
export function ownHeaders() {
  const found = new Set()

  for (const source of pageSources().values()) {
    const visit = (node) => {
      if (ts.isStringLiteralLike(node) && /^x-(?:atlas|mexerica|nuphos)-[a-z-]+$/iu.test(node.text))
        found.add(node.text.toLowerCase())
      ts.forEachChild(node, visit)
    }

    visit(source)
  }

  return [...found].sort()
}

/** What the committed files are missing or keep too much, a line each. */
export function drift() {
  const { list, stale: gone } = current()
  const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
  const committed = read(LIST)
  const headers = read(join(dirname(LIST), 'passed-headers.json'))
  const known = new Set([...headers.sent, ...headers.back, ...headers.never])
  const flat = (of) => [
    ...of.passed.map((route) => `passed ${route}`),
    ...Object.values(of.refused).flatMap((routes) => routes.map((route) => `refused ${route}`)),
  ]
  const [wanted, kept] = [flat(list), flat(committed)]

  return [
    ...wanted.filter((line) => !kept.includes(line)).map((line) => `missing: ${line}`),
    ...kept.filter((line) => !wanted.includes(line)).map((line) => `left over: ${line}`),
    ...gone.map((family) => `family no longer named in the code: ${family}`),
    ...ownHeaders()
      .filter((name) => !known.has(name))
      .map((name) => `header not in passed-headers.json (sent, back or never): ${name}`),
  ]
}

function check() {
  const found = drift()

  if (!found.length) return
  console.error(
    [...found, 'Run `node web/routes.mjs` in apps/desktop and read what it adds.'].join('\n'),
  )
  process.exitCode = 1
}

function write() {
  const { list, unmatched, stale: gone } = current()

  if (gone.length) console.log(`families no longer named in the code: ${gone.join(', ')}`)

  writeFileSync(LIST, `${JSON.stringify(list, null, 2)}\n`)
  console.log(`${String(list.passed.length)} routes`)
  if (process.argv.includes('--report')) console.log(unmatched.join('\n'))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv.includes('--check')) check()
  else write()
}
