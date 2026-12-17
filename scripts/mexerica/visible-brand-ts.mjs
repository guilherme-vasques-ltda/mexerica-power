import ts from 'typescript'

import { isPresentationField } from './visible-brand-policy.mjs'
import {
  backendBrand,
  brandBackendText,
  callName,
  embeddedMarkup,
  isInternalField,
  isParsingBase,
  record,
} from './visible-brand-ts-values.mjs'

const copyCallNames =
  'alert confirm notify showErrorBox showMessageBox showOpenDialog showSaveDialog Notification sendEmail sendMail html text json Response postMessage postEphemeral updateMessage sendNotification setTitle setTooltip setToolTip setLabel setError toast'
const copyCalls = new Set(copyCallNames.split(' '))
const destinationCalls =
  /^(?:openExternal|openUrl|openURL|openLink|loadURL|loadUrl|navigate|redirect|fetch|Image|URL)$/
const explicitFields =
  // eslint-disable-next-line sonarjs/regex-complexity -- The alternatives match specific presentation contexts.
  /^(?:accessibilityLabel|alt|aria-label|body|buttonText|caption|contentDescription|displayName|fallback|helperText|href|html|icon|label|message|placeholder|poster|senderName|src|srcset|subject|subtitle|title|tooltip)$/
const assetFields = /^(?:icon|poster|src|srcset|image)$/
const comparisonCalls =
  /^(?:endsWith|startsWith|includes|has|test|match|replace|replaceAll|split|indexOf)$/
const labelVariable = /(?:subject|displayName|senderName|title|html|emailBody|notificationText)$/i

const signIn = 'apps/desktop/src/views/settings/signInSessionsPresentation.ts'
const protectedHostLists = new Map([
  ['apps/desktop/src/mexerica/origin-host-guard.ts', 'ORIGIN_HOST'],
  ['apps/desktop/electron/main/mexerica/origin-host-block.ts', 'ORIGIN_HOST_PATTERNS'],
])

function kindOf(expression) {
  if (!expression) return ''
  if (ts.isIdentifier(expression) || ts.isStringLiteral(expression)) return expression.text

  return ''
}

function contextName(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (ts.isFunctionDeclaration(p) && p.name) return p.name.text
    if (ts.isMethodDeclaration(p)) return kindOf(p.name)
    if (ts.isArrowFunction(p) && ts.isVariableDeclaration(p.parent)) return kindOf(p.parent.name)
  }

  return ''
}

function comparison(node) {
  const parent = node.parent

  if (ts.isBinaryExpression(parent) && /^(?:===?|!==?)$/.test(parent.operatorToken.getText()))
    return true
  if (
    ts.isCallExpression(parent) &&
    comparisonCalls.test(callName(parent.expression)) &&
    parent.arguments[0] === node
  )
    return true
  if (
    ts.isVariableDeclaration(parent) &&
    kindOf(parent.name) === protectedHostLists.get(node.getSourceFile().fileName)
  )
    return true
  if (ts.isArrayLiteralExpression(parent) && ts.isVariableDeclaration(parent.parent)) {
    return kindOf(parent.parent.name) === protectedHostLists.get(node.getSourceFile().fileName)
  }

  return false
}

function payload(expression, context, state, flags, depth = 0) {
  if (!expression || depth > 10) return
  let node = state.reader.unwrap(expression)
  const wrapper = node && ts.isCallExpression(node) ? state.reader.helper(node.expression) : null

  if (
    wrapper?.name === 'brandPayload' &&
    wrapper.target === backendBrand &&
    state.contracts.payload
  ) {
    const argument = node.arguments[0]

    node = state.reader.unwrap(argument)
    flags = { ...flags, transform: brandBackendText }
  }
  if (node && ts.isObjectLiteralExpression(node)) {
    for (const item of node.properties) {
      if (ts.isSpreadAssignment(item)) payload(item.expression, context, state, flags, depth + 1)
      const field = kindOf(item.name)

      if (ts.isPropertyAssignment(item) || ts.isShorthandPropertyAssignment(item)) {
        const child = ts.isPropertyAssignment(item) ? item.initializer : item.name
        const options = {
          ...flags,
          copy: flags.allFields || isPresentationField(field),
          asset: assetFields.test(field),
          directIdentifier: /^(?:title|displayName|senderName)$/.test(field),
        }

        payload(child, `${context}.${field}`, state, options, depth + 1)
      }
    }
  } else if (node && ts.isArrayLiteralExpression(node)) {
    for (const child of node.elements) payload(child, `${context}.item`, state, flags, depth + 1)
  } else if (
    node &&
    ts.isBinaryExpression(node) &&
    /^(?:&&|\|\||\?\?)$/.test(node.operatorToken.getText())
  ) {
    if (node.operatorToken.getText() !== '&&') payload(node.left, context, state, flags, depth + 1)
    payload(node.right, context, state, flags, depth + 1)
  } else if (node && ts.isConditionalExpression(node)) {
    payload(node.whenTrue, context, state, flags, depth + 1)
    payload(node.whenFalse, context, state, flags, depth + 1)
  } else {
    record(expression, context, state, flags)
  }
}

const toastMethod = (node) =>
  ts.isPropertyAccessExpression(node) &&
  ts.isIdentifier(node.expression) &&
  node.expression.text === 'toast'

function inspectCall(node, state) {
  const name = toastMethod(node.expression) ? 'toast' : callName(node.expression)
  const args = node.arguments ?? []
  const wrapper = state.reader.helper(node.expression)
  const applyBrand = state.reader.transform(wrapper)

  if (applyBrand && args[0]) {
    const safeSignIn =
      state.contracts.signIn &&
      state.path === signIn &&
      args[0].getText() === "'Web sign-in (nuphos.ai)'" &&
      ts.isPropertyAccessExpression(node.parent) &&
      node.parent.name.text === 'replace'

    const starterCode =
      state.path === 'apps/desktop/src/dashboards/PanelEditorModal.tsx' &&
      ts.isPropertyAssignment(node.parent) &&
      kindOf(node.parent.name) === 'chart'
    const transform = starterCode
      ? (value) =>
          applyBrand(value).replace('Globals: params, nuphos (calls', 'Globals: params, (calls')
      : applyBrand

    if (!safeSignIn)
      record(args[0], `${name}.argument[0]`, state, { copy: true, destination: true, transform })
    if (wrapper.name === 't' && args[1])
      payload(args[1], 't.interpolation', state, { destination: true, copy: true, allFields: true })

    return
  }
  if (name === 'systemSender' && args[1]) {
    const sender =
      state.contracts.sender &&
      wrapper?.name === 'systemSender' &&
      /^apps\/backend\/src\/lib\/agent\/message-(?:system-sender|metadata)\.ts$/.test(
        wrapper.target,
      )
    const transform = sender ? (value) => (value === 'Nuphos' ? 'Mexerica' : value) : undefined

    record(args[1], 'systemSender.argument[1]', state, {
      copy: true,
      destination: true,
      directIdentifier: true,
      transform,
    })
  } else if (name === 'AppError' && args[2] && !ts.isPropertyAccessExpression(node.parent)) {
    const trusted =
      state.reader.helper(node.expression)?.target === 'apps/backend/src/lib/errors.ts'
    const handled = ts.isThrowStatement(node.parent) || ts.isReturnStatement(node.parent)
    const transform = state.contracts.errors && trusted && handled ? brandBackendText : undefined

    record(args[2], 'AppError.argument[2]', state, { copy: true, destination: true, transform })
  } else if ((name === 't' || name === 'brandText') && !state.backend && args[0]) {
    record(args[0], `${name}.argument[0]`, state, { copy: true, destination: true })
  } else if (copyCalls.has(name)) {
    if (args[0]) payload(args[0], `${name}.argument[0]`, state, { copy: true, destination: true })
    if (
      args[1] &&
      /^(?:showErrorBox|showMessageBox|postMessage|postEphemeral|updateMessage|sendEmail|sendMail)$/.test(
        name,
      )
    ) {
      payload(args[1], `${name}.argument[1]`, state, { copy: true, destination: true })
    }
  } else if (name === 'URL') {
    if (args[0]) record(args[0], 'URL.argument[0]', state, { destination: true })
    if (args[1] && !isParsingBase(node, args[1], state.path))
      record(args[1], 'URL.argument[1]', state, { destination: true })
  } else if (destinationCalls.test(name) && args[0]) {
    record(args[0], `${name}.destination`, state, { destination: true })
  }
}

function inspectNode(node, state) {
  if (ts.isCallExpression(node) || ts.isNewExpression(node)) inspectCall(node, state)
  if (ts.isJsxText(node))
    record(node, `JSX.${node.parent.openingElement?.tagName.getText() ?? 'fragment'}.text`, state, {
      copy: true,
      destination: true,
      directIdentifier: true,
    })
  if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent)) {
    payload(
      node.expression,
      `JSX.${node.parent.openingElement?.tagName.getText() ?? 'fragment'}.expression`,
      state,
      {
        copy: true,
        destination: true,
        directIdentifier: true,
      },
    )
  }
  if (ts.isJsxAttribute(node) && node.initializer) {
    const name = kindOf(node.name)
    const expression = ts.isJsxExpression(node.initializer)
      ? node.initializer.expression
      : node.initializer

    if (isPresentationField(name))
      payload(expression, `JSX.${node.parent.parent.tagName.getText()}.@${name}`, state, {
        copy: true,
        destination: true,
        asset: assetFields.test(name),
        directIdentifier: /^(?:title|alt|label)$/.test(name),
      })
  }
  if (ts.isPropertyAssignment(node)) {
    const name = kindOf(node.name)

    if (explicitFields.test(name) && !isInternalField(node, state.path))
      record(node.initializer, `property.${name}`, state, {
        copy: true,
        destination: true,
        asset: assetFields.test(name),
      })
  }
  if (ts.isVariableDeclaration(node) && node.initializer && labelVariable.test(kindOf(node.name))) {
    record(node.initializer, `variable.${kindOf(node.name)}`, state, {
      copy: true,
      destination: true,
      directIdentifier: true,
    })
  }
  if ((ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) && !comparison(node)) {
    const value = state.reader.staticValue(node)

    if (value !== null && embeddedMarkup.test(value)) record(node, 'embedded.html', state)
    if (
      state.path.endsWith('/bot-import/first-turn.ts') &&
      contextName(node) === 'firstTurnPrompt'
    ) {
      record(node, 'firstTurnPrompt', state, { copy: true, destination: true })
    }
    if (
      value !== null &&
      /^(?:https?:\/\/|\/\/|mailto:)/i.test(value) &&
      !ts.isImportDeclaration(node.parent) &&
      !(ts.isNewExpression(node.parent) && callName(node.parent.expression) === 'URL')
    ) {
      record(node, 'destination.literal', state, { destination: true })
    }
  }
}

export function extractTypeScript(source, path, reader, contracts, interesting) {
  const candidates = []
  const state = {
    backend: path.startsWith('apps/backend/'),
    candidates,
    contracts,
    interesting,
    path,
    reader,
  }

  function visit(node) {
    inspectNode(node, state)
    ts.forEachChild(node, visit)
  }
  if (source) visit(reader.parse(path))

  // A direct sink takes precedence over a property or standalone literal in it.
  const seen = new Map()

  for (const candidate of candidates) {
    const id = JSON.stringify([candidate.offset, candidate.innerOffset, candidate.value])

    if (!seen.has(id)) seen.set(id, candidate)
  }

  return [...seen.values()]
}
