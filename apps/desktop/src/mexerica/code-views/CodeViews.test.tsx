import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ComponentProps, ReactNode } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { MessageResponse } = await import('../../components/agent/MessageResponse')
const { FILE_PREVIEW_SANDBOX } = await import('../../components/agent/artifacts/filePreviewSandbox')
const { setActivityFindQuery } = await import('../activity-detail/find')
const { useCodeFences } = await import('../code-detect/preference')
const { liftLongFences } = await import('./longFences')
const { drawingIn, inertPage } = await import('./inertPage')
const { parseYaml } = await import('./documents')

let unmount = () => {}
const settle = () => new Promise((resolve) => setTimeout(resolve, 80))

type Limits = Pick<ComponentProps<typeof MessageResponse>, 'disableRawHtml' | 'renderLink'>

function Message({
  text,
  streaming,
  limits,
}: {
  text: string
  streaming: boolean
  limits?: Limits
}) {
  return createElement(MessageResponse, {
    ...limits,
    streaming,
    children: useCodeFences()(text, streaming),
  })
}

async function show(text: string, streaming = false, limits?: Limits) {
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)

  await act(async () => {
    root.render(createElement(Message, { text, streaming, limits }))
    await settle()
  })
  unmount = () => {
    act(() => root.unmount())
    container.remove()
  }

  return container
}

const option = (container: HTMLElement, name: string) =>
  [...container.querySelectorAll<HTMLElement>('[role=radio]')].find(
    (item) => item.textContent === name,
  )

async function preview(text: string, limits?: Limits) {
  const container = await show(text, false, limits)
  const button = option(container, 'Visualize')

  assert.ok(button, text)
  await act(async () => {
    button.click()
    await settle()
  })

  return container
}

afterEach(() => {
  act(() => setActivityFindQuery(''))
  unmount()
})

test('a list of similar items is a table, in a fence or found in the message', async () => {
  const json = '[{"id":12345678901234567890,"nome":"Ana"},{"id":1.10,"nome":"Bia"}]'

  for (const text of [`\`\`\`json\n${json}\n\`\`\``, json]) {
    const container = await preview(text)

    assert.deepEqual(
      [...container.querySelectorAll('th, td')].map((cell) => cell.textContent),
      ['id', 'nome', '12345678901234567890', 'Ana', '1.10', 'Bia'],
    )
    unmount()
  }
})

test('groups open and close, and a repeated name keeps both values', async () => {
  const container = await preview('```json\n{"a":{"b":{"c":{"d":"fundo"}}},"x":1,"x":2}\n```')
  const closed = container.querySelector<HTMLElement>('[aria-expanded=false]')

  assert.match(container.textContent ?? '', /x1x2/)
  assert.doesNotMatch(container.textContent ?? '', /fundo/)
  assert.ok(closed)
  await act(async () => closed.click())
  assert.match(container.textContent ?? '', /fundo/)
})

test('YAML shows its values as written', async () => {
  const container = await preview(
    '```yaml\npedido:\n  numero: 00123456789012345678901\n  aberto: yes\n```',
  )

  assert.match(container.textContent ?? '', /numero00123456789012345678901/)
  assert.match(container.textContent ?? '', /abertoyes/)
})

test('a long table is drawn a part at a time', async () => {
  const rows = Array.from({ length: 5000 }, (_, i) => `n${String(i)},${String(i)}`)
  const container = await preview(`\`\`\`csv\nnome,total\n${rows.join('\n')}\n\`\`\``)

  assert.equal(container.querySelectorAll('tbody tr').length, 100)
  const more = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Show more')

  assert.ok(more)
  await act(async () => more.click())
  assert.equal(container.querySelectorAll('tbody tr').length, 300)
})

test('a wide table is drawn a part at a time, and says how many columns are left', async () => {
  const row = Array.from({ length: 130 }, (_, i) => `c${String(i)}`).join(',')
  const container = await preview(`\`\`\`csv\n${row}\n${row}\n\`\`\``)
  const more = [...container.querySelectorAll('button')].find((b) =>
    b.textContent?.startsWith('Show more columns'),
  )

  assert.equal(container.querySelectorAll('th').length, 50)
  assert.equal(more?.textContent, 'Show more columns (80 left)')
  await act(async () => more?.click())
  assert.equal(container.querySelectorAll('td').length, 130)
})

test('a very long block goes around Markdown and arrives whole', () => {
  const body = `nome,total\n${'Ana,1\n'.repeat(12_000)}x \`\`\`\nfim,2`
  const text = `Antes **a**\n\n\`\`\`csv\n${body}\n\`\`\`\n\nDepois\n\n\`\`\`ts\nconst a = 1\n\`\`\`\n`
  const { markdown, bodies } = liftLongFences(text)
  const [[name, kept] = []] = [...bodies]

  assert.equal(kept, body)
  assert.ok(markdown.length < 200)
  assert.equal(
    markdown.replace(name ?? '', () => body),
    text,
  )
  assert.equal(liftLongFences('x'.repeat(70_000)).bodies.size, 0)
})

test('a page is drawn in the frame that runs, loads and opens nothing', async () => {
  const container = await preview('```html\n<h1>Olá</h1><a href="https://x.test">ir</a>\n```')
  const frame = container.querySelector('iframe')

  assert.equal(frame?.getAttribute('sandbox'), FILE_PREVIEW_SANDBOX)
  assert.match(frame?.getAttribute('srcdoc') ?? '', /default-src 'none'/)
  assert.doesNotMatch(frame?.getAttribute('srcdoc') ?? '', /x\.test/)
})

test('nothing in a page can run, load or lead away', () => {
  const page = inertPage(
    '<meta http-equiv="refresh" content="0;url=https://x.test/1"><base href="https://x.test/2">' +
      '<script>x</script><link rel="dns-prefetch" href="https://x.test/3">' +
      '<a href="https://x.test/4" ping="https://x.test/5">a</a>' +
      '<form action="https://x.test/6"><button formaction="https://x.test/7">b</button></form>' +
      '<iframe src="https://x.test/8"></iframe><object data="https://x.test/9"></object>' +
      '<svg><a xlink:href="https://x.test/10"><text>c</text></a></svg><p>fica</p>',
    'aviso',
  )

  assert.doesNotMatch(page, /x\.test|<script/)
  assert.match(page, /<p>fica<\/p>/)
})

test('a picture from outside gives its place to a notice, and one in the page stays', () => {
  const inside = 'data:image/png;base64,AAAA'
  const page = inertPage(
    `<img src="https://x.test/1.png" srcset="https://x.test/2.png 2x">` +
      `<picture><source srcset="https://x.test/3.png"><img src="${inside}"></picture>` +
      `<img src="https://x.test/4.gif" width="1" height="1">` +
      `<svg><image href="https://x.test/5.png"></image><rect></rect></svg>`,
    'aviso <b>',
  )

  assert.doesNotMatch(page, /x\.test/)
  assert.equal(page.match(/aviso &lt;b&gt;/g)?.length, 2)
  assert.ok(page.includes(inside))
})

test('a hostile block is told from its code without a pause', async () => {
  const began = process.hrtime.bigint()

  assert.equal(drawingIn('<!-- a -->\n<!DOCTYPE svg>\n<svg></svg>'), '<svg></svg>')
  for (const opening of ['<!--', '<?xml', '<!doctype'])
    assert.equal(drawingIn(`${opening.repeat(30_000)}<svg></svg>`), undefined)
  for (const mark of [',', '&a ']) assert.equal(await parseYaml(`[${mark.repeat(90_000)}`), null)
  assert.ok(process.hrtime.bigint() - began < 3_000_000_000n)
})

test('a Markdown block keeps the limits of the message it is in', async () => {
  const container = await preview('```markdown\n<b>a</b> [b](tel:1)\n```', {
    disableRawHtml: true,
    renderLink: (href: string, children: ReactNode) =>
      href.startsWith('https:') ? null : createElement('i', null, children),
  })

  assert.ok(container.querySelector('i'))
  assert.equal(container.querySelector('b, a'), null)
})

test('only what helps has the switch', async () => {
  for (const text of [
    '```sql\nselect 1;\n```',
    '```bash\ngit pull\n```',
    '```ts\nconst a = 1\n```',
    '```json\n{"a":\n```',
    '```yaml\nsó um texto\n```',
    '```yaml\na: &x 1\nb: *x\n```',
    '```csv\numa coluna\n```',
  ]) {
    const container = await show(text)

    assert.equal(container.querySelector('[role=radio]'), null, text)
    assert.ok(container.querySelector('[data-streamdown=code-block]'), text)
    unmount()
  }
})

test('the choice stays with its block, and the find bar goes back to the code', async () => {
  const text = '```csv\nnome,total\nAna,1\nBia,2\n```'

  await preview(text)
  unmount()
  const container = await show(text)

  assert.ok(container.querySelector('table'))
  await act(async () => {
    setActivityFindQuery('ana')
    await settle()
  })
  assert.equal(container.querySelector('table'), null)
  assert.match(container.querySelector('code')?.textContent ?? '', /Ana,1/)
})
