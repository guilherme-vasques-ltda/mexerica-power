// The runtime import graph of a set of source folders: each file, and the repository files it
// loads. What `import type` and `export type` name is erased, so it is not an edge.
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import ts from 'typescript'

const CODE = /\.[cm]?[jt]sx?$/
const DECLARATION = /\.d\.([cm]?)ts$/

const existing = (file) => (ts.sys.fileExists(file) ? file : undefined)

function filesUnder(root, extensions) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && extensions.includes(path.extname(entry.name).slice(1)))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => !file.includes('node_modules'))
}

const allTypes = (clause) =>
  clause !== undefined &&
  (ts.isNamedImports(clause) || ts.isNamedExports(clause)) &&
  clause.elements.length > 0 &&
  clause.elements.every((element) => element.isTypeOnly)

const erased = (node) =>
  ts.isImportDeclaration(node)
    ? node.importClause?.isTypeOnly ||
      (!node.importClause?.name && allTypes(node.importClause?.namedBindings))
    : node.isTypeOnly || allTypes(node.exportClause)

/** The modules a source file loads when it runs, in the order it names them. */
export function runtimeImports(text, file) {
  const kind = /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const dynamic = text.includes('import(')
  // A scan finds where the last import ends, so most files are parsed only that far.
  const end = dynamic ? text.length : (ts.preProcessFile(text).importedFiles.at(-1)?.end ?? 0) + 1
  const source = ts.createSourceFile(file, text.slice(0, end), ts.ScriptTarget.Latest, false, kind)
  const found = []

  function visit(node) {
    const [argument] = node.arguments ?? []

    if (node.expression?.kind === ts.SyntaxKind.ImportKeyword && argument)
      if (ts.isStringLiteralLike(argument)) found.push(argument.text)
    ts.forEachChild(node, visit)
  }

  for (const node of source.statements)
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      if (!erased(node)) found.push(node.moduleSpecifier.text)
    } else if (dynamic) visit(node)

  return found
}

/** Reads the `compilerOptions` that decide where an import leads, without listing the project. */
export function compilerOptionsOf(tsConfig) {
  const { config, error } = ts.readConfigFile(tsConfig, ts.sys.readFile)

  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'))
  const host = { ...ts.sys, readDirectory: () => [] }

  return ts.parseJsonConfigFileContent(config, host, path.dirname(tsConfig)).options
}

/** Absolute path → the absolute paths it loads, for the roots' files and all they reach. */
export function importGraph({ roots, extensions, tsConfig }) {
  const options = compilerOptionsOf(tsConfig)
  const cache = ts.createModuleResolutionCache(path.dirname(tsConfig), (name) => name, options)
  const resolve = (name, file) => {
    const found = ts.resolveModuleName(name, file, options, ts.sys, cache).resolvedModule
      ?.resolvedFileName

    // TypeScript answers with the declarations of a script, and with nothing for a stylesheet.
    if (found) return existing(found.replace(DECLARATION, '.$1js')) ?? found

    return name.startsWith('.') ? existing(path.resolve(path.dirname(file), name)) : undefined
  }
  const graph = new Map()
  const queue = roots.flatMap((root) => filesUnder(root, extensions))

  // An array visits what is added while it is being walked.
  for (const file of queue) {
    if (graph.has(file)) continue
    const targets = CODE.test(file)
      ? runtimeImports(readFileSync(file, 'utf8'), file)
          .map((name) => resolve(name, file))
          .filter((target) => target && !target.includes('node_modules'))
      : []

    graph.set(file, [...new Set(targets)])
    queue.push(...targets)
  }

  return graph
}
