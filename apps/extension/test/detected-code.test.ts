import { beforeEach, expect, test } from 'bun:test'

import cases from '../../../packages/code-detect/src/cases.json'
import { setDetectCode, withDetectedCode } from '../src/mexerica/detected-code'
import { setLocale } from '../src/shared/i18n'

/** Only what the block uses of a page. */
class FakeNode {
  className = ''
  type = ''
  innerHTML = ''
  children: FakeNode[] = []
  private own = ''
  private attributes: Record<string, string> = {}
  private listeners: Record<string, () => void> = {}

  constructor(readonly tag: string) {}

  get textContent(): string {
    return this.own + this.children.map((child) => child.textContent).join('')
  }
  set textContent(value: string) {
    this.children = []
    this.own = value
  }
  append(...nodes: (FakeNode | string)[]) {
    for (const node of nodes) this.children.push(typeof node === 'string' ? textNode(node) : node)
  }
  replaceChildren(...nodes: FakeNode[]) {
    this.children = []
    this.append(...nodes)
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value
  }
  addEventListener(name: string, listener: () => void) {
    this.listeners[name] = listener
  }
  click() {
    this.listeners.click?.()
  }
  all(tag: string): FakeNode[] {
    return this.children.flatMap((child) => [
      ...(child.tag === tag ? [child] : []),
      ...child.all(tag),
    ])
  }
}

function textNode(text: string) {
  const node = new FakeNode('#text')

  node.textContent = text

  return node
}

globalThis.document = {
  createElement: (tag: string) => new FakeNode(tag),
  createTextNode: textNode,
  createDocumentFragment: () => new FakeNode('#fragment'),
} as unknown as Document

const words = (text: string) => {
  const p = new FakeNode('p')

  p.textContent = text

  return p as unknown as Node
}
const show = (text: string) => withDetectedCode(text, words) as unknown as FakeNode

beforeEach(() => {
  setLocale('en')
  setDetectCode(true)
})

test('the shared examples show their code in blocks, and ordinary messages stay text', () => {
  for (const { text, parts } of cases.code) {
    const blocks = show(text).all('pre')
    const expected = parts.flatMap((part) => ('shown' in part && part.shown ? [part.shown] : []))

    expect(blocks.length).toBe(expected.length)
    for (const [i, block] of blocks.entries())
      expect(expected[i]?.startsWith(block.textContent)).toBe(true)
  }
  for (const text of cases.plain) expect(show(text).tag).toBe('p')
})

test('a long block opens whole and stays open when the list is drawn again', () => {
  const text = `/editar ${JSON.stringify({ rows: Array.from({ length: 9 }, (_, id) => ({ id })) })}`
  const toggle = (node: FakeNode) =>
    node.all('button').find((item) => item.className === 'code-toggle')
  const first = show(text)

  expect(first.all('p')[0]?.textContent).toBe('/editar')
  expect(first.all('pre')[0]?.textContent).not.toContain('"id": 8')
  expect(toggle(first)?.textContent).toBe('Show all')
  toggle(first)?.click()
  expect(first.all('pre')[0]?.textContent).toContain('"id": 8')
  expect(toggle(show(text))?.textContent).toBe('Show less')
})

test('the switch brings the plain text back', () => {
  setDetectCode(false)
  expect(show('{"a":1,"b":2}').textContent).toBe('{"a":1,"b":2}')
})
