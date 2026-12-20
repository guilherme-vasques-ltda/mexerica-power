import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useLayoutEffect, useRef } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  ResizeObserver: dom.ResizeObserver,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const name of Object.getOwnPropertyNames(dom))
  if (!(name in globalThis)) browser[name] = Reflect.get(dom, name)
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })

Object.defineProperty(dom, 'matchMedia', {
  configurable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => false,
    removeListener: () => false,
    addEventListener: () => false,
    removeEventListener: () => false,
    dispatchEvent: () => false,
  }),
})

const { ContentMinimap } = await import('./ContentMinimap')
const { CONTENT_MINIMAP_KEY, setContentMinimapEnabled } = await import('./preference')
const { createRoot } = await import('react-dom/client')

const MARKDOWN = '# Um\n\nTexto\n\n## Dois\n\nMais\n\n### Três\n'
const HEADINGS = [
  { level: 1 as const, text: 'Um' },
  { level: 2 as const, text: 'Dois' },
  { level: 3 as const, text: 'Três' },
]
const TOPS = [-120, 80, 240, 420]

const rect = (top: number, bottom: number) => ({
  top,
  bottom,
  height: bottom - top,
  left: 0,
  right: 400,
  width: 400,
  x: 0,
  y: top,
  toJSON: () => ({}),
})

let root: ReturnType<typeof createRoot> | null = null
let host: HTMLElement | null = null

function titleOf(item: Element) {
  return item.textContent?.replace(/\s+/g, ' ').trim()
}

type DocumentOptions = {
  markdown?: string
  headings?: { level: 1 | 2 | 3; text: string }[]
  scrollTop?: number
}

function DocumentHarness({
  markdown = MARKDOWN,
  headings = HEADINGS,
  scrollTop = 0,
}: DocumentOptions) {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const pane = ref.current

    if (!pane) return
    pane.getBoundingClientRect = () => rect(0, 400) as unknown as DOMRect
    pane.scrollTop = scrollTop
    Object.defineProperty(pane, 'scrollTo', {
      configurable: true,
      value: (options: ScrollToOptions) => {
        pane.scrollTop = options.top ?? pane.scrollTop
      },
    })
    pane
      .querySelectorAll<HTMLElement>('article h1, article h2, article h3')
      .forEach((node, index) => {
        const top = TOPS[index] ?? 0

        node.getBoundingClientRect = () => rect(top, top + 100) as unknown as DOMRect
      })
  }, [scrollTop, markdown, headings])

  return (
    <div ref={ref} data-testid="pane" style={{ overflowY: 'auto', height: 400 }}>
      <ContentMinimap content={markdown} />
      <article>
        {headings.map((heading) => {
          const Tag = `h${String(heading.level)}` as 'h1' | 'h2' | 'h3'

          return <Tag key={heading.text}>{heading.text}</Tag>
        })}
      </article>
    </div>
  )
}

async function mountDocument(options: DocumentOptions = {}) {
  host = dom.document.createElement('div')
  dom.document.body.append(host)
  root = createRoot(host as unknown as HTMLElement)
  await act(async () => root?.render(<DocumentHarness {...options} />))

  const pane = host.querySelector<HTMLElement>('[data-testid="pane"]')

  assert.ok(pane, 'Missing document pane')

  return pane
}

function trigger() {
  return dom.document.querySelector<HTMLElement>('[data-minimap-trigger]')
}

function card() {
  return dom.document.querySelector<HTMLElement>('[data-minimap-card]')
}

function items() {
  return [...dom.document.querySelectorAll<HTMLElement>('[data-minimap-item]')]
}

async function openCard() {
  const button = trigger()

  assert.ok(button, 'Missing minimap trigger')
  await act(async () => button.click())
  await act(async () => {
    await Promise.resolve()
  })
}

async function key(keyName: string, target: Element | null = dom.document.activeElement) {
  assert.ok(target, `Missing target for ${keyName}`)
  await act(async () => {
    target.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true }) as never,
    )
  })
}

test('the map stays hidden while there are fewer than three headings', async () => {
  await mountDocument({
    markdown: '# Um\n\n## Dois\n',
    headings: [
      { level: 1, text: 'Um' },
      { level: 2, text: 'Dois' },
    ],
  })

  assert.equal(trigger(), null)
  assert.equal(card(), null)
})

test('the button opens the list with the active heading highlighted', async () => {
  await mountDocument()

  assert.ok(trigger())
  assert.equal(card(), null)
  await openCard()

  assert.ok(card())
  assert.deepEqual(items().map(titleOf), ['Um', 'Dois', 'Três'])
  assert.equal(items()[1]?.getAttribute('aria-current'), 'location')
  assert.equal(items()[0]?.getAttribute('aria-current'), null)
})

test('the keyboard moves through the map, Enter jumps and Esc returns focus', async () => {
  const pane = await mountDocument()
  const scrolls: ScrollToOptions[] = []
  const third = TOPS[2]

  assert.ok(third !== undefined)
  Object.defineProperty(pane, 'scrollTo', {
    configurable: true,
    value: (options: ScrollToOptions) => {
      scrolls.push(options)
    },
  })
  await openCard()
  assert.equal(dom.document.activeElement, items()[1])

  await key('ArrowDown')
  assert.equal(dom.document.activeElement, items()[2])
  await key('ArrowUp')
  assert.equal(dom.document.activeElement, items()[1])
  await key('ArrowUp')
  assert.equal(dom.document.activeElement, items()[0])

  await key('ArrowDown')
  await key('ArrowDown')
  await key('Enter')
  assert.equal(scrolls.length, 1)
  assert.equal(scrolls[0]?.behavior, 'smooth')
  assert.equal(scrolls[0]?.top, third - 16)
  assert.equal(trigger()?.getAttribute('aria-expanded'), 'false')
  assert.equal(dom.document.activeElement, trigger())

  await openCard()
  await key('Escape')
  assert.equal(trigger()?.getAttribute('aria-expanded'), 'false')
  assert.equal(dom.document.activeElement, trigger())
})

test('clicking a section jumps to its heading', async () => {
  const pane = await mountDocument()
  const scrolls: ScrollToOptions[] = []
  const third = TOPS[2]

  assert.ok(third !== undefined)

  Object.defineProperty(pane, 'scrollTo', {
    configurable: true,
    value: (options: ScrollToOptions) => {
      scrolls.push(options)
    },
  })
  await openCard()
  await act(async () => items()[2]?.click())

  assert.equal(scrolls.length, 1)
  assert.equal(scrolls[0]?.behavior, 'smooth')
  assert.equal(scrolls[0]?.top, third - 16)
  assert.equal(trigger()?.getAttribute('aria-expanded'), 'false')
})

test('adding a section does not pull the document or the open map scroll', async () => {
  await mountDocument({ scrollTop: 120 })
  await openCard()
  const list = dom.document.querySelector<HTMLElement>('[data-minimap-list]')

  assert.ok(list, 'Missing minimap list')
  list.scrollTop = 40
  await act(async () => {
    root?.render(
      <DocumentHarness
        markdown={`${MARKDOWN}\n## Quatro\n`}
        headings={[...HEADINGS, { level: 2, text: 'Quatro' }]}
        scrollTop={120}
      />,
    )
  })
  await act(async () => {
    await Promise.resolve()
  })
  const pane = host?.querySelector<HTMLElement>('[data-testid="pane"]')

  assert.equal(pane?.scrollTop, 120)
  assert.equal(list.scrollTop, 40)
  assert.equal(items().length, 4)
})

test('the local switch hides the map everywhere', async () => {
  dom.localStorage.setItem(CONTENT_MINIMAP_KEY, 'off')
  setContentMinimapEnabled(false)
  await mountDocument()

  assert.equal(trigger(), null)
})

afterEach(async () => {
  const mounted = root

  root = null
  if (mounted) await act(async () => mounted.unmount())
  host?.remove()
  host = null
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setContentMinimapEnabled(true)
})
