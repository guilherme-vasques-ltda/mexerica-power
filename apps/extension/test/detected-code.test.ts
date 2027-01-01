import { beforeEach, expect, test } from 'bun:test'

import cases from '../../../packages/code-detect/src/cases.json'
import { parsePlainYaml } from '../src/mexerica/code-views/plain-yaml'
import { setDetectCode, startBlocks, withDetectedCode } from '../src/mexerica/detected-code'
import { renderSafeMarkdown } from '../src/panel/markdown'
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
  appendChild(node: FakeNode) {
    this.append(node)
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

// Reading XML needs a browser; here an XML block has only its code.
globalThis.DOMParser = class {
  parseFromString() {
    return { documentElement: null }
  }
} as unknown as typeof DOMParser

const words = (text: string) => {
  const p = new FakeNode('p')

  p.textContent = text

  return p as unknown as Node
}
const show = (text: string) => {
  startBlocks()

  return withDetectedCode(text, words) as unknown as FakeNode
}
const press = (node: FakeNode, label: string) => {
  const target = node.all('button').find((item) => item.textContent.startsWith(label))

  expect(target).toBeDefined()
  target?.click()
}
const cells = (node: FakeNode) => node.all('td').map((cell) => cell.textContent)

beforeEach(() => {
  setLocale('en')
  setDetectCode(true)
})

test('the shared examples show their code in blocks, and ordinary messages stay text', () => {
  for (const { text, parts } of [...cases.code, ...cases.table]) {
    const blocks = show(text).all('pre')
    const expected = parts.flatMap((part) => ('shown' in part && part.shown ? [part.shown] : []))

    expect(blocks.length).toBe(expected.length)
    for (const [i, block] of blocks.entries())
      expect(expected[i]?.startsWith(block.textContent)).toBe(true)
  }
  for (const text of [...cases.plain, ...cases.plainTable]) expect(show(text).tag).toBe('p')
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

test('a block opens in the code, shows its data and keeps the choice when drawn again', () => {
  const text = '{"pedido":12345678901234567890,"cliente":{"nome":"Ana"},"a":1.50,"a":""}'
  const first = show(text)

  expect(first.all('pre').length).toBe(1)
  press(first, 'Visualize')
  const again = show(text)

  expect(again.all('pre').length).toBe(0)
  for (const value of ['12345678901234567890', 'Ana', '1.50', '""'])
    expect(again.textContent).toContain(value)
  press(again, 'cliente')
  expect(show(text).textContent).not.toContain('Ana')
  press(again, 'Code')
  expect(show(text).all('pre').length).toBe(1)
})

test('two blocks with the same code keep their own choice', () => {
  const text = '{"a":1,"b":2}\n\nE de novo:\n\n{"a":1,"b":2}'

  press(show(text), 'Visualize')
  expect(show(text).all('pre').length).toBe(1)
})

test('a table is drawn a part at a time', () => {
  const rows = Array.from({ length: 60 }, (_, i) => `Pessoa ${String(i)},${String(i)},"a, b"`)
  const text = ['nome,total,dia', ...rows].join('\n')
  const node = show(text)

  press(node, 'Visualize')
  expect(cells(node).slice(0, 3)).toEqual(['Pessoa 0', '0', 'a, b'])
  expect(cells(node).length).toBe(150)
  press(node, 'Show more')
  expect(cells(show(text)).length).toBe(180)
})

test('a fence has the switch only when seeing it helps, and its Markdown stays inert', () => {
  const draw = (text: string) => {
    startBlocks()

    return renderSafeMarkdown(text) as unknown as FakeNode
  }
  const text = '```md\n# Lista\n\n- **Café**\n```'
  const node = draw(text)

  expect(node.all('pre')[0]?.textContent).toBe('# Lista\n\n- **Café**')
  press(node, 'Visualize')
  expect(node.all('h3')[0]?.textContent).toBe('Lista')
  expect(node.all('strong')[0]?.textContent).toBe('Café')
  for (const language of ['html', 'svg', 'sql', ''])
    expect(draw('```' + language + '\n<svg></svg>\n```').all('button').length).toBe(0)
})

test('YAML keeps its values, and what is not plain stays as code', () => {
  expect(
    parsePlainYaml('versao: 1.10 # nota\nitens:\n- 012\n- nome: web\n  porta: [80, 443]\n'),
  ).toEqual({
    kind: 'group',
    entries: [
      ['versao', { kind: 'value', text: '1.10', bare: true }],
      [
        'itens',
        {
          kind: 'list',
          items: [
            { kind: 'value', text: '012', bare: true },
            {
              kind: 'group',
              entries: [
                ['nome', { kind: 'value', text: 'web', bare: true }],
                [
                  'porta',
                  {
                    kind: 'list',
                    items: [
                      { kind: 'value', text: '80', bare: true },
                      { kind: 'value', text: '443', bare: true },
                    ],
                  },
                ],
              ],
            },
          ],
        },
      ],
    ],
  })
  for (const source of [
    'a: &x 1\nb: *x',
    'a: |\n  b',
    'a: 1\n  b: 2',
    'a: b\n  c',
    'a: {b: 1}',
    'só texto',
  ])
    expect(parsePlainYaml(source)).toBeNull()
  expect(parsePlainYaml('- '.repeat(50_000))).toBeNull()
})
