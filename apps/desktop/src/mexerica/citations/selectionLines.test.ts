// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'

import { computeToolbarPosition, resolveViewerSelection } from './selectionLines.ts'

const dom = new Window({ url: 'https://citations.test/' })
const globals: Record<string, unknown> = {
  window: dom,
  document: dom.document,
  Node: dom.Node,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
}

for (const [key, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

function mockRangeRect(
  range: Range,
  rect = { left: 100, top: 200, right: 260, bottom: 224, width: 160, height: 24 },
) {
  Object.defineProperty(range, 'getBoundingClientRect', {
    configurable: true,
    value: () => rect,
  })
}

test('resolveViewerSelection extracts line ranges from [data-line] elements', () => {
  const root = dom.document.createElement('div')

  root.innerHTML = [
    '<div data-line="10">alpha</div>',
    '<div data-line="11">beta</div>',
    '<div data-line="12">gamma</div>',
  ].join('')
  dom.document.body.appendChild(root)

  const lines = root.querySelectorAll('[data-line]')
  const range = dom.document.createRange()

  range.setStart(lines[0].firstChild!, 0)
  range.setEnd(lines[1].firstChild!, 4)
  mockRangeRect(range)

  const sel = dom.getSelection()!

  sel.removeAllRanges()
  sel.addRange(range)

  const resolved = resolveViewerSelection(
    root as unknown as HTMLElement,
    sel as unknown as Selection,
    { kind: 'diff', filePath: 'src/index.ts', side: 'new' },
    { width: 1280, height: 720 },
  )

  assert.ok(resolved)
  assert.deepEqual(resolved.source, {
    kind: 'diff',
    filePath: 'src/index.ts',
    startLine: 10,
    endLine: 11,
    side: 'new',
  })
  assert.equal(resolved.excerpt, 'alphabeta')

  root.remove()
})

test('resolveViewerSelection extracts line ranges from pre/code text offsets', () => {
  const root = dom.document.createElement('pre')
  const code = dom.document.createElement('code')

  code.textContent = 'line one\nline two\nline three\nline four'
  root.appendChild(code)
  dom.document.body.appendChild(root)

  const textNode = code.firstChild!
  const range = dom.document.createRange()

  range.setStart(textNode, 9) // start of "line two"
  range.setEnd(textNode, 28) // end of "line three"
  mockRangeRect(range)

  const sel = dom.getSelection()!

  sel.removeAllRanges()
  sel.addRange(range)

  const resolved = resolveViewerSelection(
    root as unknown as HTMLElement,
    sel as unknown as Selection,
    { kind: 'file', filePath: 'src/file.ts', sourceText: code.textContent },
    { width: 1280, height: 720 },
  )

  assert.ok(resolved)
  assert.deepEqual(resolved.source, {
    kind: 'file',
    filePath: 'src/file.ts',
    startLine: 2,
    endLine: 3,
  })
  assert.equal(resolved.excerpt, 'line two\nline three')

  root.remove()
})

test('resolveViewerSelection extracts plan section from heading or data-plan-section', () => {
  const root = dom.document.createElement('div')

  root.innerHTML = '<h2>Deployment</h2><p>Roll out to canary first.</p>'
  dom.document.body.appendChild(root)

  const p = root.querySelector('p')!
  const range = dom.document.createRange()

  range.setStart(p.firstChild!, 0)
  range.setEnd(p.firstChild!, 18)
  mockRangeRect(range)

  const sel = dom.getSelection()!

  sel.removeAllRanges()
  sel.addRange(range)

  const resolved = resolveViewerSelection(
    root as unknown as HTMLElement,
    sel as unknown as Selection,
    { kind: 'plan', planTitle: 'Launch Plan' },
    { width: 1280, height: 720 },
  )

  assert.ok(resolved)
  assert.deepEqual(resolved.source, {
    kind: 'plan',
    planTitle: 'Launch Plan',
    section: 'Deployment',
  })

  root.remove()
})

test('resolveViewerSelection rejects outside, ignored, empty, and off-viewport selections', () => {
  const root = dom.document.createElement('div')

  root.innerHTML =
    '<div id="ok">hello world</div><div data-citation-ignore=""><span id="ign">skip</span></div><button id="btn">act</button>'
  const outside = dom.document.createElement('div')

  outside.textContent = 'outside'
  dom.document.body.append(root, outside)

  const sel = dom.getSelection()!

  // Outside root
  let range = dom.document.createRange()

  range.selectNodeContents(outside)
  mockRangeRect(range)
  sel.removeAllRanges()
  sel.addRange(range)
  assert.equal(
    resolveViewerSelection(root as unknown as HTMLElement, sel as unknown as Selection, {
      kind: 'plan',
      planTitle: 'P',
    }),
    null,
  )

  // Inside data-citation-ignore
  range = dom.document.createRange()
  range.selectNodeContents(root.querySelector('#ign')!)
  mockRangeRect(range)
  sel.removeAllRanges()
  sel.addRange(range)
  assert.equal(
    resolveViewerSelection(root as unknown as HTMLElement, sel as unknown as Selection, {
      kind: 'plan',
      planTitle: 'P',
    }),
    null,
  )

  // Zero-area rect
  range = dom.document.createRange()
  range.selectNodeContents(root.querySelector('#ok')!)
  mockRangeRect(range, { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 })
  sel.removeAllRanges()
  sel.addRange(range)
  assert.equal(
    resolveViewerSelection(root as unknown as HTMLElement, sel as unknown as Selection, {
      kind: 'plan',
      planTitle: 'P',
    }),
    null,
  )

  root.remove()
  outside.remove()
})

test('computeToolbarPosition places above by default, flips below near top, and clamps horizontally', () => {
  const above = computeToolbarPosition(
    { left: 300, top: 200, right: 400, bottom: 220, width: 100 },
    { width: 200, height: 36 },
    { width: 1000, height: 600 },
  )

  assert.equal(above.placement, 'above')
  assert.equal(above.top, 156)
  assert.equal(above.left, 250)

  const below = computeToolbarPosition(
    { left: 0, top: 10, right: 80, bottom: 30, width: 80 },
    { width: 200, height: 36 },
    { width: 1000, height: 600 },
  )

  assert.equal(below.placement, 'below')
  assert.equal(below.top, 38)
  assert.equal(below.left, 8)
})

test('resolveViewerSelection omits fake line numbers in rendered markdown document mode', () => {
  const root = dom.document.createElement('article')

  root.innerHTML =
    '<h2>Overview</h2><p>Inline <code>snippet()</code></p><p id="target">Deploy carefully</p>'
  dom.document.body.appendChild(root)

  const range = dom.document.createRange()

  range.selectNodeContents(root.querySelector('#target')!)
  mockRangeRect(range)
  const sel = dom.getSelection()!

  sel.removeAllRanges()
  sel.addRange(range)

  const res = resolveViewerSelection(root as unknown as HTMLElement, sel as unknown as Selection, {
    kind: 'file',
    filePath: 'docs/deploy.md',
    mode: 'document',
  })

  assert.ok(res)
  assert.deepEqual(res.source, {
    kind: 'file',
    filePath: 'docs/deploy.md',
    section: 'Overview',
  })
  assert.equal(res.excerpt, 'Deploy carefully')
  root.remove()
})
