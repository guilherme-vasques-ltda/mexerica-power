import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'

import ts from 'typescript'

// Modal draws the frame and the header only: its body and footer have no
// margin of their own. A dialog that puts a field, a list or a row of buttons
// straight into either one renders glued to the edges (DESIGN.md 5.10), so the
// content goes through ModalBody / ModalFooter or a wrapper that pads itself.

const SRC = join(import.meta.dirname, '../..')

/** Full-bleed bodies on purpose: a page rendered edge to edge inside the dialog. */
const FULL_BLEED = new Set(['components/WhatsNewReader.tsx'])

/** Controls that never pad themselves, so they cannot sit straight in the body or footer. */
const BARE = new Set(['Button', 'AppSelect', 'Checkbox', 'Switch', 'IconButton'])

const PAD_X = /(?:^|[\s"'`{(])(?:p|px|pl)-(?!0\b)[\d[]/
const PAD_Y = /(?:^|[\s"'`{(])(?:p|py|pt|pb)-(?!0\b)[\d[]/

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)

    if (entry.isDirectory()) return sourceFiles(path)
    if (!entry.name.endsWith('.tsx') || entry.name.includes('.test.')) return []

    return [path]
  })
}

type Jsx = ts.JsxElement | ts.JsxSelfClosingElement

function opening(el: Jsx) {
  return ts.isJsxElement(el) ? el.openingElement : el
}

function tagName(el: Jsx): string {
  return opening(el).tagName.getText()
}

function className(el: Jsx): string {
  const attr = opening(el).attributes.properties.find(
    (p) => ts.isJsxAttribute(p) && p.name.getText() === 'className',
  )

  return attr && ts.isJsxAttribute(attr) && attr.initializer ? attr.initializer.getText() : ''
}

/** The JSX elements an expression can render: both sides of a condition, fragments unwrapped. */
function rendered(node: ts.Node | undefined): Jsx[] {
  if (!node) return []
  if (ts.isJsxText(node)) return []
  if (ts.isJsxExpression(node)) return rendered(node.expression)
  if (ts.isParenthesizedExpression(node)) return rendered(node.expression)
  if (ts.isConditionalExpression(node))
    return [...rendered(node.whenTrue), ...rendered(node.whenFalse)]
  if (ts.isBinaryExpression(node)) return rendered(node.right)
  if (ts.isCallExpression(node)) {
    const fn = node.arguments.find((a) => ts.isArrowFunction(a))

    return fn && ts.isArrowFunction(fn) ? rendered(fn.body) : []
  }
  if (ts.isJsxFragment(node)) return node.children.flatMap(rendered)
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
    return tagName(node).endsWith('.Provider') && ts.isJsxElement(node)
      ? node.children.flatMap(rendered)
      : [node]
  }

  return []
}

/** Text or a bare control straight in the body: it would touch the dialog's edge. */
function bareText(node: ts.Node): boolean {
  if (ts.isJsxText(node)) return node.getText().trim() !== ''
  if (ts.isJsxExpression(node) && node.expression) {
    const e = node.expression

    return (
      ts.isStringLiteral(e) ||
      ts.isTemplateExpression(e) ||
      (ts.isCallExpression(e) && e.expression.getText() === 't')
    )
  }

  return false
}

/** Pads itself, or every element inside it does (a form around a padded block). */
function padded(el: Jsx, depth = 0): boolean {
  const tag = tagName(el)

  if (tag === 'ModalBody' || tag === 'ModalFooter') return true
  if (/^[A-Z]/.test(tag)) return !BARE.has(tag.split('.')[0] ?? tag)
  if (PAD_X.test(className(el))) return true
  if (depth > 2 || !ts.isJsxElement(el)) return false
  if (el.children.some(bareText)) return false
  const inner = el.children.flatMap(rendered)

  return inner.length > 0 && inner.every((child) => padded(child, depth + 1))
}

function footerPadded(el: Jsx): boolean {
  const tag = tagName(el)

  if (tag === 'ModalFooter') return true
  if (/^[A-Z]/.test(tag)) return !BARE.has(tag)
  const cls = className(el)

  return PAD_X.test(cls) && PAD_Y.test(cls)
}

function problems(): string[] {
  const found: string[] = []

  for (const file of sourceFiles(SRC)) {
    const source = readFileSync(file, 'utf8')

    if (!source.includes('<Modal')) continue
    const name = relative(SRC, file).replaceAll('\\', '/')
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const visit = (node: ts.Node) => {
      if (ts.isJsxElement(node) && tagName(node) === 'Modal') {
        const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1
        const footer = node.openingElement.attributes.properties.find(
          (p) => ts.isJsxAttribute(p) && p.name.getText() === 'footer',
        )

        if (footer && ts.isJsxAttribute(footer)) {
          for (const el of rendered(footer.initializer)) {
            if (!footerPadded(el)) found.push(`${name}:${String(line)} footer <${tagName(el)}>`)
          }
        }
        if (!FULL_BLEED.has(name)) {
          if (node.children.some(bareText)) found.push(`${name}:${String(line)} body text`)
          for (const el of node.children.flatMap(rendered)) {
            if (!padded(el)) found.push(`${name}:${String(line)} body <${tagName(el)}>`)
          }
        }
      }
      ts.forEachChild(node, visit)
    }

    visit(sf)
  }

  return found
}

test('every Modal body and footer keeps its content off the edges', () => {
  assert.deepEqual(problems(), [])
})

/**
 * Dialogs built straight on Base UI before the rule. They share the Modal frame
 * (scrim, surface, shadow); a new one uses Modal or AppAlertDialog instead.
 */
const BASE_UI_DIALOGS = new Set([
  'components/agent/panel/FallbackSetupDialog.tsx',
  'components/agent/panel/ImageLightbox.tsx',
  'components/agent/panel/homeCardGallery.tsx',
  'components/agent/panel/homeGalleryParts.tsx',
  'components/session-search/SessionSearchDialog.tsx',
  'components/sidebar/full-history-dialog.tsx',
  'components/ui/alert-dialog.tsx',
  'dashboards/AlertModal.tsx',
  'dashboards/PanelEditorModal.tsx',
  'mexerica/paste-secret/usePastedSecretGuard.tsx',
  'views/monitoring/WatchDestinationDialog.tsx',
  'views/onboarding/tour/PoweredByInstaBox.tsx',
  'views/settings/AddAgentDialog.tsx',
  'views/settings/AvatarCropDialog.tsx',
  'views/settings/BoxPaywallDialog.tsx',
])

test('new dialogs use Modal or AppAlertDialog, not a hand-built Base UI dialog', () => {
  const raw = sourceFiles(SRC)
    .filter((file) => /@base-ui\/react\/(?:alert-)?dialog'/.test(readFileSync(file, 'utf8')))
    .map((file) => relative(SRC, file).replaceAll('\\', '/'))

  assert.deepEqual(
    raw.filter((name) => !BASE_UI_DIALOGS.has(name)),
    [],
  )
})

/** A lightbox darkens the page for a photo, and a search palette keeps a lighter scrim. */
const OWN_SCRIM = new Set([
  'components/agent/panel/ImageLightbox.tsx',
  'components/agent/panel/homeCardGallery.tsx',
  'components/session-search/SessionSearchDialog.tsx',
  'components/sidebar/full-history-dialog.tsx',
])

test('hand-built dialogs keep the Modal scrim and shadow, without blur or a heavy shadow', () => {
  const off = [...BASE_UI_DIALOGS].filter(
    (name) =>
      !OWN_SCRIM.has(name) &&
      /backdrop-blur|shadow-2xl|z-modal bg-black\//.test(readFileSync(join(SRC, name), 'utf8')),
  )

  assert.deepEqual(off, [])
})
