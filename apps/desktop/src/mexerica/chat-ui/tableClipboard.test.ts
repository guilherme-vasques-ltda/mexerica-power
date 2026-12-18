import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mexericaLight } from '../theme/lightPalette.ts'

import {
  canWriteClipboardItems,
  serializeTableElementForChat,
  serializeTableElementToHtml,
  writeRichTableToClipboard,
} from './tableClipboard.ts'

type MockNode = {
  nodeType: number
  textContent: string | null
  childNodes: MockNode[]
}

type MockElement = MockNode & {
  tagName: string
  children: MockElement[]
  style: { textAlign?: string }
  ownerDocument: {
    defaultView?: { getComputedStyle: (el: Element) => { direction: string } }
  }
  getAttribute: (name: string) => string | null
  closest: (selector: string) => MockElement | null
}

function textNode(value: string): MockNode {
  return { nodeType: 3, textContent: value, childNodes: [] }
}

function el(
  tag: string,
  children: (MockNode | string)[] = [],
  attrs: Record<string, string> = {},
  options: { textAlign?: string; direction?: string } = {},
): MockElement {
  const element: MockElement = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    textContent: null,
    childNodes: [],
    children: [],
    style: options.textAlign ? { textAlign: options.textAlign } : {},
    ownerDocument: options.direction
      ? {
          defaultView: {
            getComputedStyle: () => ({ direction: options.direction ?? 'ltr' }),
          },
        }
      : {},
    getAttribute: (name) => attrs[name] ?? null,
    closest: () => null,
  }

  for (const child of children) {
    const node = typeof child === 'string' ? textNode(child) : child

    element.childNodes.push(node)
    if (node.nodeType === 1) {
      const childEl = node as MockElement

      element.children.push(childEl)
      const prevClosest = childEl.closest

      childEl.closest = (selector: string) => {
        if (element.tagName === selector.toUpperCase()) return element

        return prevClosest(selector) ?? element.closest(selector)
      }
    }
  }
  element.textContent = element.childNodes.map((child) => child.textContent ?? '').join('')

  return element
}

function buildSortableTableFixture(): Element {
  const sortIcon = el('svg', [el('path')], { 'aria-hidden': 'true' })
  const headerButton = el('button', [el('span', ['Item']), sortIcon], { type: 'button' })
  const thead = el('thead', [
    el('tr', [
      el('th', [headerButton]),
      el('th', ['Qty'], {}, { textAlign: 'right' }),
      el('th', ['Note'], { align: 'center' }),
    ]),
  ])
  const tbody = el('tbody', [
    el('tr', [
      el('td', ['A & B ', el('br'), el('code', ['x  <  y'])]),
      el('td', ['10'], {}, { textAlign: 'right' }),
      el('td', [el('pre', ['line 1\nline 2\n'])]),
    ]),
  ])
  const tfoot = el('tfoot', [el('tr', [el('td', ['Total'], { colspan: '2' }), el('td', ['"10"'])])])

  return el('table', [thead, tbody, tfoot]) as unknown as Element
}

test('serializeTableElementToHtml preserves sections, spans, alignment, breaks, code and escapes', () => {
  const table = buildSortableTableFixture()
  const html = serializeTableElementToHtml(table)

  assert.ok(html.startsWith('<table dir="ltr" style="border-collapse:collapse">'))
  assert.ok(html.includes('<thead>'))
  assert.ok(html.includes('<tbody>'))
  assert.ok(html.includes('<tfoot>'))
  assert.ok(html.includes(`border:1px solid ${mexericaLight['line.control']}`))
  assert.ok(html.includes(`background-color:${mexericaLight['surface.panel']}`))
  assert.ok(html.includes(`color:${mexericaLight['text.primary']}`))
  assert.ok(html.includes('text-align:left'))
  assert.ok(html.includes('text-align:right'))
  assert.ok(html.includes('text-align:center'))
  assert.ok(html.includes('colspan="2"'))
  assert.ok(html.includes('Item'))
  assert.ok(!html.includes('<svg'))
  assert.ok(html.includes('A &amp; B<br>x&nbsp;&nbsp;&lt;&nbsp;&nbsp;y'))
  assert.ok(html.includes('line&nbsp;1<br>line&nbsp;2'))
  assert.ok(html.includes('&quot;10&quot;'))
  assert.ok(html.endsWith('</table>'))
})

test('serializeTableElementToHtml respects RTL direction and rowspan', () => {
  const table = el(
    'table',
    [
      el('thead', [
        el('tr', [el('th', ['Header']), el('th', ['Value'], {}, { textAlign: 'end' })]),
      ]),
      el('tbody', [
        el('tr', [el('td', ['Row'], { rowspan: '2' }), el('td', ['1'])]),
        el('tr', [el('td', ['2'])]),
      ]),
    ],
    { dir: 'rtl' },
  ) as unknown as Element

  const html = serializeTableElementToHtml(table)

  assert.ok(html.startsWith('<table dir="rtl" style="border-collapse:collapse">'))
  assert.ok(html.includes('text-align:right'))
  assert.ok(html.includes('text-align:left'))
  assert.ok(html.includes('rowspan="2"'))
})

test('serializeTableElementForChat aligns columns, handles spans and widens code fence', () => {
  const table = el('table', [
    el('thead', [
      el('tr', [
        el('th', [el('button', [el('span', ['Name']), el('svg', [], { 'aria-hidden': 'true' })])]),
        el('th', ['Qty'], {}, { textAlign: 'right' }),
        el('th', ['Snippet']),
      ]),
    ]),
    el('tbody', [
      el('tr', [el('td', ['Alpha']), el('td', ['2']), el('td', ['```code```'])]),
      el('tr', [el('td', ['Span'], { colspan: '2' }), el('td', ['ok'])]),
    ]),
  ]) as unknown as Element

  const { text, html } = serializeTableElementForChat(table)

  assert.ok(text.startsWith('````\n'))
  assert.ok(text.endsWith('\n````'))
  const lines = text.split('\n').slice(1, -1)

  assert.deepEqual(lines, [
    'Name   Qty  Snippet',
    '-----  ---  ----------',
    'Alpha    2  ```code```',
    'Span        ok',
  ])
  assert.ok(html.startsWith('<meta charset="utf-8"><pre>'))
  assert.ok(html.endsWith('</pre>'))
  assert.ok(html.includes('```code```'))
})

test('serializeTableElementForChat returns empty payload for empty table', () => {
  const table = el('table', []) as unknown as Element

  assert.deepEqual(serializeTableElementForChat(table), { text: '', html: '' })
})

test('writeRichTableToClipboard uses ClipboardItem when available and falls back to writeText', async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const originalClipboardItem = Object.getOwnPropertyDescriptor(globalThis, 'ClipboardItem')

  try {
    let writtenText: string | null = null
    let writtenItems: unknown[] | null = null

    class FakeClipboardItem {
      data: Record<string, Blob>
      constructor(data: Record<string, Blob>) {
        this.data = data
      }
    }

    Object.defineProperty(globalThis, 'ClipboardItem', {
      configurable: true,
      value: FakeClipboardItem,
    })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        clipboard: {
          write: async (items: unknown[]) => {
            writtenItems = items
          },
          writeText: async (text: string) => {
            writtenText = text
          },
        },
      },
    })

    assert.equal(canWriteClipboardItems(), true)
    await writeRichTableToClipboard('plain', '<pre>plain</pre>')
    assert.equal(writtenText, null)
    assert.equal(writtenItems?.length, 1)

    Reflect.deleteProperty(globalThis, 'ClipboardItem')
    assert.equal(canWriteClipboardItems(), false)
    await writeRichTableToClipboard('fallback', '<pre>fallback</pre>')
    assert.equal(writtenText, 'fallback')
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
    else Reflect.deleteProperty(globalThis, 'navigator')
    if (originalClipboardItem) {
      Object.defineProperty(globalThis, 'ClipboardItem', originalClipboardItem)
    } else {
      Reflect.deleteProperty(globalThis, 'ClipboardItem')
    }
  }
})
