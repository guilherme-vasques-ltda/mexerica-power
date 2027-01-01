import assert from 'node:assert/strict'
import test from 'node:test'

import { Window } from 'happy-dom'

import { maskBroadcastText } from './broadcastMask.ts'

function createDoc(html: string) {
  const win = new Window()

  win.document.body.innerHTML = html

  return { win, doc: win.document as unknown as Document }
}

type RangeInit = {
  startContainer: Node
  startOffset: number
  endContainer: Node
  endOffset: number
}

/** Gives a window the CSS Custom Highlight API; `store` holds the highlights shown now. */
function withHighlights(win: Window) {
  const store = new Map<string, Set<RangeInit>>()

  Object.defineProperty(win, 'CSS', {
    configurable: true,
    value: {
      highlights: {
        set: (name: string, val: Set<RangeInit>) => store.set(name, val),
        delete: (name: string) => store.delete(name),
      },
    },
  })
  Object.defineProperty(win, 'Highlight', {
    configurable: true,
    value: class FakeHighlight extends Set<RangeInit> {
      constructor(...ranges: RangeInit[]) {
        super(ranges)
      }
    },
  })
  Object.defineProperty(win, 'StaticRange', {
    configurable: true,
    value: function FakeStaticRange(init: RangeInit) {
      return init
    },
  })

  return store
}

/** The text of a node's own masked ranges. */
const maskedIn = (store: Map<string, Set<RangeInit>>, node: Node) =>
  [...(store.get('broadcast') ?? [])]
    .filter((range) => range.startContainer === node && range.endContainer === node)
    .map((range) => (node.nodeValue ?? '').slice(range.startOffset, range.endOffset))

async function waitFor(check: () => boolean, what: string) {
  const until = Date.now() + 5000

  while (!check()) {
    if (Date.now() > until) assert.fail(`timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

test('joins split text nodes across spans and maps ranges via CSS highlights', () => {
  const { win, doc } = createDoc(
    '<pre><code><span>ali</span><span>ce@ex</span><span>ample.com</span></code></pre>',
  )
  const store = withHighlights(win)
  const cleanup = maskBroadcastText(doc, { cssText: '::highlight(broadcast){}', debounceMs: 10 })

  assert.equal(doc.documentElement.getAttribute('data-broadcast-mode'), 'on')
  assert.equal(doc.documentElement.hasAttribute('data-broadcast-highlight'), true)
  assert.equal(store.has('broadcast'), true)
  const createdRanges = [...store.get('broadcast')!]

  assert.equal(createdRanges.length, 1)
  assert.equal(createdRanges[0].startContainer.nodeValue, 'ali')
  assert.equal(createdRanges[0].startOffset, 0)
  assert.equal(createdRanges[0].endContainer.nodeValue, 'ample.com')
  assert.equal(createdRanges[0].endOffset, 9)

  cleanup()
  assert.equal(store.has('broadcast'), false)
  assert.equal(doc.documentElement.hasAttribute('data-broadcast-mode'), false)
  assert.equal(doc.documentElement.hasAttribute('data-broadcast-highlight'), false)
  assert.equal(doc.querySelectorAll('style[data-broadcast-style]').length, 0)
})

test('custom terms mask rich text and form fields while keeping selections and message values', () => {
  const { win, doc } = createDoc(
    '<p>Show <em>Aster</em> <b>North</b></p><textarea name="message">Ask ASTER NORTH</textarea>',
  )
  const store = withHighlights(win)
  const paragraph = doc.querySelector('p')!
  const composer = doc.querySelector('textarea')!
  const selection = doc.getSelection()!
  const range = doc.createRange()

  range.selectNodeContents(paragraph)
  selection.addRange(range)
  const cleanup = maskBroadcastText(doc, { terms: ['Aster North'] })

  assert.equal(store.get('broadcast')?.size, 1)
  assert.equal(composer.hasAttribute('data-broadcast-mask'), true)
  assert.equal(selection.toString(), 'Show Aster North')
  assert.equal(composer.value, 'Ask ASTER NORTH')
  cleanup()
  assert.equal(store.has('broadcast'), false)
  assert.equal(composer.hasAttribute('data-broadcast-mask'), false)
  assert.equal(selection.toString(), 'Show Aster North')
})

test('custom terms cover blocks beyond the initial batch until their masks are ready', async () => {
  const { doc } = createDoc(
    '<p id="first">Public</p><div id="client"><span>As</span><strong>ter North</strong></div>',
  )
  const cleanup = maskBroadcastText(doc, {
    terms: ['Aster North'],
    maxNodesPerFlush: 1,
    debounceMs: 20,
  })
  const first = doc.getElementById('first')!
  const client = doc.getElementById('client')!

  assert.equal(first.hasAttribute('data-broadcast-pending'), false)
  assert.equal(client.hasAttribute('data-broadcast-pending'), true)
  await waitFor(() => !client.hasAttribute('data-broadcast-pending'), 'client mask')
  assert.equal(client.querySelector('span')!.hasAttribute('data-broadcast-mask'), true)
  assert.equal(client.querySelector('strong')!.hasAttribute('data-broadcast-mask'), true)
  assert.equal(client.textContent, 'Aster North')
  cleanup()
})

test('joining spans for custom terms preserves the built-in masks within a span', () => {
  const address = ['10', '0', '0', '1'].join('.')
  const { win, doc } = createDoc(
    `<div><span id="host">node ${address}</span><span>connected</span></div>`,
  )
  const highlights = withHighlights(win)
  const cleanup = maskBroadcastText(doc, { terms: ['Aster North'] })

  assert.deepEqual(maskedIn(highlights, doc.getElementById('host')!.firstChild!), [address])
  cleanup()
})

test('changed inline text stays covered during the observer callback until it is rescanned', async () => {
  const { win, doc } = createDoc(
    '<div id="listing"><div id="name"><span>Aster </span><span id="revision">South</span></div><p id="public">Public</p></div>',
  )
  const cleanup = maskBroadcastText(doc, { terms: ['Aster North'], debounceMs: 20 })
  const name = doc.getElementById('name')!
  const publicLine = doc.getElementById('public')!
  const revision = doc.getElementById('revision')!
  const observed = new Promise<void>((resolve) => {
    const observer = new win.MutationObserver(() => {
      observer.disconnect()
      resolve()
    })

    observer.observe(win.document.getElementById('revision')!, {
      characterData: true,
      subtree: true,
    })
  })

  assert.equal(name.hasAttribute('data-broadcast-pending'), false)
  revision.firstChild!.nodeValue = 'North'
  await observed
  assert.equal(name.hasAttribute('data-broadcast-pending'), true)
  assert.equal(publicLine.hasAttribute('data-broadcast-pending'), false)
  await waitFor(() => !name.hasAttribute('data-broadcast-pending'), 'changed name mask')
  assert.equal(revision.hasAttribute('data-broadcast-mask'), true)
  cleanup()
})

test('a short term is covered beside other text, and a name across a line break', () => {
  const { win, doc } = createDoc(
    '<div><span id="chat">Ana</span><span>3</span></div>' +
      '<ul><li><b id="item">Ana</b><span>12:30</span></li></ul>' +
      '<table><tr><td><span id="cell">Ana</span><i>gestora</i></td></tr></table>' +
      '<p id="wrapped">Casa<br>Sol</p>',
  )
  const highlights = withHighlights(win)
  const cleanup = maskBroadcastText(doc, { terms: ['Ana', 'Casa Sol'] })

  for (const id of ['chat', 'item', 'cell'])
    assert.deepEqual(maskedIn(highlights, doc.getElementById(id)!.firstChild!), ['Ana'], id)
  const wrapped = doc.getElementById('wrapped')!
  const range = [...highlights.get('broadcast')!].find(
    (r) => r.startContainer.parentNode === wrapped,
  )!

  assert.deepEqual(
    [range.startOffset, range.endContainer.nodeValue, range.endOffset],
    [0, 'Sol', 3],
  )
  cleanup()
})

test('the mask paints above the highlights of the find bar', () => {
  const { win, doc } = createDoc('<p>Casa Sol</p>')
  const highlights = withHighlights(win)
  const cleanup = maskBroadcastText(doc, { terms: ['Casa Sol'] })

  assert.equal((highlights.get('broadcast') as unknown as { priority: number }).priority, 1)
  cleanup()
})

test('text that arrives in pieces is covered before the next frame and never left invisible', async () => {
  const { win, doc } = createDoc('<p id="reply">Oi</p>')
  const highlights = withHighlights(win)
  const cleanup = maskBroadcastText(doc, { terms: ['Casa Sol'] })
  const reply = doc.getElementById('reply')!
  const text = reply.firstChild as Text

  for (const piece of [', a Casa', ' Sol', ' confirmou']) {
    text.appendData(piece)
    // Observers run in microtasks; a frame can only paint after them.
    await Promise.resolve()
    await Promise.resolve()
    assert.equal(reply.hasAttribute('data-broadcast-pending'), false)
    assert.deepEqual(maskedIn(highlights, text), text.data.includes('Casa Sol') ? ['Casa Sol'] : [])
  }
  cleanup()
})

test('hides a term in the text of a drawing and in the hint of an empty field', async () => {
  const { win, doc } = createDoc(
    '<svg><text id="node"><tspan>Casa</tspan><tspan> Sol</tspan></text></svg><input id="field" placeholder="Falar com Casa Sol" />',
  )

  withHighlights(win)
  const cleanup = maskBroadcastText(doc, { terms: ['Casa Sol'] })
  const field = doc.getElementById('field') as HTMLInputElement
  const masked = (el: Element) => el.hasAttribute('data-broadcast-mask')

  assert.ok([...doc.querySelectorAll('tspan')].every(masked))
  assert.equal(masked(field), true)
  field.placeholder = 'Buscar'
  await waitFor(() => !masked(field), 'the new hint')
  cleanup()
  assert.equal(doc.querySelectorAll('[data-broadcast-mask]').length, 0)
})

test('masks sensitive input and textarea visually without altering .value', () => {
  const { doc } = createDoc('<input id="email" type="text" /><textarea id="notes"></textarea>')
  const input = doc.getElementById('email') as HTMLInputElement
  const textarea = doc.getElementById('notes') as HTMLTextAreaElement

  input.value = 'alice@example.com'
  textarea.value = 'safe text'

  const cleanup = maskBroadcastText(doc, {
    cssText: 'input[data-broadcast-mask]{}',
    debounceMs: 10,
  })

  assert.equal(input.hasAttribute('data-broadcast-mask'), true)
  assert.equal(input.value, 'alice@example.com')
  assert.equal(textarea.hasAttribute('data-broadcast-mask'), false)

  // Updating textarea value triggers mask via input event without mutating value.
  textarea.value = 'token=sk-proj-1234567890abcdefghij'
  textarea.dispatchEvent(new doc.defaultView!.Event('input', { bubbles: true }))
  assert.equal(textarea.hasAttribute('data-broadcast-mask'), true)
  assert.equal(textarea.value, 'token=sk-proj-1234567890abcdefghij')

  cleanup()
  assert.equal(input.hasAttribute('data-broadcast-mask'), false)
  assert.equal(textarea.hasAttribute('data-broadcast-mask'), false)
  assert.equal(input.value, 'alice@example.com')
})

test('falls back cleanly when CSS.highlights and adoptedStyleSheets are unavailable', () => {
  const { win, doc } = createDoc('<p><span id="s">user@example.com</span></p>')

  Object.defineProperty(win, 'CSSStyleSheet', { configurable: true, value: undefined })
  Object.defineProperty(doc, 'adoptedStyleSheets', { configurable: true, value: undefined })

  const cleanup = maskBroadcastText(doc, { cssText: '[data-broadcast-mask]{}', debounceMs: 10 })

  assert.equal(doc.documentElement.getAttribute('data-broadcast-mode'), 'on')
  assert.equal(doc.documentElement.hasAttribute('data-broadcast-highlight'), false)
  assert.equal(doc.getElementById('s')?.hasAttribute('data-broadcast-mask'), true)
  assert.equal(doc.querySelectorAll('style[data-broadcast-style]').length, 1)

  cleanup()
  assert.equal(doc.getElementById('s')?.hasAttribute('data-broadcast-mask'), false)
  assert.equal(doc.querySelectorAll('style[data-broadcast-style]').length, 0)
})

test('batches mutated blocks via debounced MutationObserver and respects cleanup', async () => {
  const { doc } = createDoc('<p id="live">hello</p>')
  const cleanup = maskBroadcastText(doc, { debounceMs: 20, maxNodesPerFlush: 2 })
  const p = doc.getElementById('live')!

  p.textContent = 'email bob@example.com'
  await new Promise((resolve) => setTimeout(resolve, 60))
  assert.equal(p.hasAttribute('data-broadcast-mask'), true)

  cleanup()
  assert.equal(p.hasAttribute('data-broadcast-mask'), false)

  // Mutating after cleanup should not re-apply masks.
  p.textContent = 'carol@example.com'
  await new Promise((resolve) => setTimeout(resolve, 60))
  assert.equal(p.hasAttribute('data-broadcast-mask'), false)
})

test('masks plain div/span text outside block selector and clears fallback when safe', async () => {
  const { doc } = createDoc('<div id="sidebar"><span id="row">ops@example.com</span></div>')
  const cleanup = maskBroadcastText(doc, { debounceMs: 15 })
  const row = doc.getElementById('row')!

  assert.equal(row.hasAttribute('data-broadcast-mask'), true)

  row.textContent = 'Safe task title'
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(row.hasAttribute('data-broadcast-mask'), false)

  cleanup()
})

test('re-scans enclosing block when nested inline elements are added', async () => {
  const { doc } = createDoc('<p id="p"><strong id="s">ali</strong></p>')
  const cleanup = maskBroadcastText(doc, { debounceMs: 15 })
  const strong = doc.getElementById('s')!
  const em = doc.createElement('em')

  em.textContent = 'ce@example.com'
  strong.appendChild(em)

  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(strong.hasAttribute('data-broadcast-mask'), true)
  assert.equal(em.hasAttribute('data-broadcast-mask'), true)

  cleanup()
})

const FILLER = 'plain words on a line\n'

test('masks sensitive text anywhere in a long single-node block', () => {
  const { win, doc } = createDoc('<pre id="log"></pre>')
  const store = withHighlights(win)
  const log = doc.getElementById('log')!

  log.textContent = `ops@example.com\n${FILLER.repeat(1700)}last@example.com`
  const cleanup = maskBroadcastText(doc)

  assert.deepEqual(maskedIn(store, log.firstChild!), ['ops@example.com', 'last@example.com'])
  cleanup()
})

test('masks every span a match crosses past the start of a long block without highlights', async () => {
  const { doc } = createDoc(
    '<pre><span id="long"></span><i id="a">ali</i><b id="b">ce@exam</b><u id="c">ple.com</u></pre>',
  )

  doc.getElementById('long')!.textContent = FILLER.repeat(20_000)
  const cleanup = maskBroadcastText(doc)
  const masked = (id: string) => doc.getElementById(id)!.hasAttribute('data-broadcast-mask')

  await waitFor(() => !masked('long'), 'the scan')
  assert.deepEqual(['a', 'b', 'c'].map(masked), [true, true, true])
  cleanup()
})

test('keeps the unread rest of a very large block masked until it is read', async () => {
  const { win, doc } = createDoc('<pre id="log"></pre>')
  const store = withHighlights(win)
  const log = doc.getElementById('log')!
  const page = `${FILLER.repeat(100)}ops@example.com\n`

  log.textContent = `${page.repeat(1500)}last@example.com`
  const cleanup = maskBroadcastText(doc)
  const emails = () => maskedIn(store, log.firstChild!)

  assert.ok(emails().at(-1)!.length > 100_000)
  assert.ok(emails().at(-1)!.endsWith('last@example.com'))
  await waitFor(() => emails().every((value) => value.length < 20), 'the scan')
  assert.equal(emails().filter((value) => value === 'ops@example.com').length, 1500)
  assert.equal(emails().at(-1), 'last@example.com')
  cleanup()
})
