import { posix } from 'node:path'

import ts from 'typescript'

import { extractMarkup } from './visible-brand-markup.mjs'
import { desktopBrand, historicalWord } from './visible-brand-policy.mjs'

const supported = /\.[cm]?[jt]sx?$/
const renderer = 'apps/desktop/src/'
const electron = 'apps/desktop/electron/'
const backend = 'apps/backend/src/'

export const backendBrand = `${backend}mexerica/brand.ts`
export const desktopBrandModule = `${renderer}mexerica/brand.ts`
export const rendererI18n = `${renderer}i18n/index.ts`
export const electronI18n = `${electron}main/i18n.ts`

export function moduleTarget(path, specifier, sources) {
  let target

  if (specifier.startsWith('.')) target = posix.join(posix.dirname(path), specifier)
  if (specifier.startsWith('@/'))
    target = (path.startsWith(backend) ? backend : renderer) + specifier.slice(2)
  if (!target) return null
  const stem = target.replace(/\.[cm]?jsx?$/, '')

  return (
    [target, `${stem}.ts`, `${stem}.tsx`, `${stem}.js`, `${stem}/index.ts`].find((item) =>
      sources.has(item),
    ) ?? null
  )
}

const isConst = (declaration) =>
  ts.isVariableDeclarationList(declaration.parent) &&
  Boolean(declaration.parent.flags & ts.NodeFlags.Const)
const named = (node) =>
  node && (ts.isIdentifier(node) || ts.isStringLiteral(node)) ? node.text : ''

export const callName = (node) => named(ts.isPropertyAccessExpression(node) ? node.name : node)

function declarationIn(statements, name) {
  for (const statement of statements) {
    if (ts.isVariableStatement(statement)) {
      const match = statement.declarationList.declarations.find((item) => named(item.name) === name)

      if (match) return match
    }
    if (ts.isFunctionDeclaration(statement) && named(statement.name) === name) return statement
  }

  return null
}

function imported(source, ref, sources) {
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue
    const bindings = statement.importClause?.namedBindings

    if (!bindings || !ts.isNamedImports(bindings)) continue
    const binding = bindings.elements.find((element) => element.name.text === ref)

    if (!binding || statement.importClause.isTypeOnly || binding.isTypeOnly) continue
    const specifier = named(statement.moduleSpecifier)
    const target = moduleTarget(source.fileName, specifier, sources)

    if (target) return { target, name: (binding.propertyName ?? binding.name).text }
  }

  return null
}

function localBinding(node, name) {
  for (let cursor = node.parent; cursor; cursor = cursor.parent) {
    if (
      ts.isFunctionLike(cursor) &&
      cursor.parameters.some((parameter) => named(parameter.name) === name)
    )
      return cursor
    if (ts.isCatchClause(cursor) && named(cursor.variableDeclaration?.name) === name) return cursor
    if (!ts.isBlock(cursor) && !ts.isSourceFile(cursor)) continue
    const binding = declarationIn(cursor.statements, name)

    if (binding) return binding
  }

  return null
}

export function tsReader(sources, contracts) {
  const modules = new Map()
  const parse = (path) => ts.createSourceFile(path, sources.get(path), ts.ScriptTarget.Latest, true)
  const module = (path) => {
    if (!modules.has(path) && supported.test(path)) modules.set(path, parse(path))

    return modules.get(path)
  }

  function helper(node) {
    if (!ts.isIdentifier(node)) return null
    const binding = imported(node.getSourceFile(), node.text, sources)

    return binding && !localBinding(node, node.text) ? binding : null
  }

  function targetBinding(node, name) {
    const local = localBinding(node, name)

    if (local) return local
    const target = imported(node.getSourceFile(), name, sources)
    const file = target && module(target.target)

    return file && declarationIn(file.statements, target.name)
  }

  function unwrap(node, depth = 0) {
    if (!node || depth > 16) return null
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node)
    ) {
      return unwrap(node.expression, depth + 1)
    }
    if (ts.isIdentifier(node)) {
      const binding = targetBinding(node, node.text)

      return binding && ts.isVariableDeclaration(binding) && isConst(binding)
        ? unwrap(binding.initializer, depth + 1)
        : null
    }

    return node
  }

  function transform(ref) {
    if (!ref) return null
    if (ref.name === 't' && ref.target === rendererI18n && contracts.renderer) return desktopBrand
    if (ref.name === 't' && ref.target === electronI18n && contracts.electron) return desktopBrand
    if (ref.name === 'brandText' && ref.target === desktopBrandModule && contracts.desktop)
      return desktopBrand
    if (ref.name === 'brandText' && ref.target === backendBrand && contracts.backend)
      return brandBackendText

    return null
  }

  function staticCall(node, depth) {
    const applyBrand = transform(helper(node.expression))
    const argument = node.arguments[0]

    if (applyBrand && argument) {
      const value = staticValue(argument, depth + 1)

      return value === null ? null : applyBrand(value)
    }
    if (node.arguments.length || !ts.isIdentifier(node.expression)) return null
    const binding = targetBinding(node.expression, node.expression.text)
    const statements =
      binding && ts.isFunctionDeclaration(binding) ? binding.body?.statements : null

    return statements?.length === 1 && ts.isReturnStatement(statements[0])
      ? staticValue(statements[0].expression, depth + 1)
      : null
  }

  function staticValue(node, depth = 0) {
    if (depth > 16) return null
    const expression = unwrap(node, depth)

    if (!expression) return null
    if (ts.isStringLiteralLike(expression) || ts.isJsxText(expression)) return expression.text
    if (ts.isTemplateExpression(expression)) {
      return (
        expression.head.text +
        expression.templateSpans
          .map(
            ({ expression: part, literal }) =>
              (staticValue(part, depth + 1) ?? '{}') + literal.text,
          )
          .join('')
      )
    }
    if (
      ts.isBinaryExpression(expression) &&
      expression.operatorToken.kind === ts.SyntaxKind.PlusToken
    ) {
      const left = staticValue(expression.left, depth + 1)
      const right = staticValue(expression.right, depth + 1)

      return left === null || right === null ? null : left + right
    }
    if (ts.isCallExpression(expression)) return staticCall(expression, depth)
    if (ts.isPropertyAccessExpression(expression) && expression.name.text === 'message') {
      const error = unwrap(expression.expression, depth + 1)

      if (error && ts.isNewExpression(error) && callName(error.expression) === 'AppError') {
        return staticValue(error.arguments?.[2], depth + 1)
      }
    }

    return null
  }

  return { parse, helper, transform, unwrap, staticValue }
}

export function brandBackendText(value) {
  return value.replace(historicalWord, 'Mexerica')
}

export function isParsingBase(node, base, path) {
  if (base.getText() !== "'https://nuphos.ai'") return false
  if (ts.isPropertyAccessExpression(node.parent) && node.parent.name.text === 'pathname')
    return true

  return (
    /^apps\/backend\/src\/(?:routes\/agent\/team-scope|lib\/claude-code-preview\/preview-prompt)\.ts$/.test(
      path,
    ) &&
    ts.isVariableDeclaration(node.parent) &&
    named(node.parent.name) === 'url'
  )
}

export const embeddedMarkup =
  // eslint-disable-next-line sonarjs/regex-complexity -- The alternatives match specific presentation contexts.
  /<(?:!doctype|html|head|body|title|meta|main|section|div|span|p|a|form|input|img|svg|style|table|h[1-6]|button|mjml|strong|em)(?:\s|>|\/)/i

export function record(expression, context, state, flags = {}) {
  const value = state.reader.staticValue(expression)

  if (value === null || !state.interesting.test(value)) return
  const offset = expression.getStart()
  const common = { offset, context, backend: state.backend, ...flags }

  if (embeddedMarkup.test(value) && flags.markup !== false) {
    for (const item of extractMarkup(value, 'embedded.html')) {
      state.candidates.push({
        ...common,
        ...item,
        context: `${context}.${item.context}`,
        offset,
        innerOffset: item.offset,
      })
    }

    return
  }
  state.candidates.push({ ...common, value })
}

export function isInternalField(node, path) {
  if (
    path === 'apps/backend/src/lib/agent/memory-slots/native.ts' &&
    node.getText() === "displayName: 'Nuphos Memory'" &&
    node.parent.parent.getText().startsWith('meta:')
  )
    return true

  for (
    let parent = node.parent;
    parent && ts.isObjectLiteralExpression(parent);
    parent = parent.parent
  ) {
    if (
      ts.isCallExpression(parent.parent) &&
      /^(?:logEvent|logError|logWarn|captureException)$/.test(callName(parent.parent.expression))
    )
      return true
  }

  return false
}
