import assert from 'node:assert/strict'
import test from 'node:test'

import { Window } from 'happy-dom'

import { maskBroadcastText } from './broadcastMask.ts'

function createDoc(html: string) {
  const win = new Window()

  win.document.body.innerHTML = html

  return { win, doc: win.document as unknown as Document }
}

test('joins split text nodes across spans and maps ranges via CSS highlights', () => {
  const { win, doc } = createDoc(
    '<pre><code><span>ali</span><span>ce@ex</span><span>ample.com</span></code></pre>',
  )
  const store = new Map<string, unknown>()
  const createdRanges: {
    startContainer: Node
    startOffset: number
    endContainer: Node
    endOffset: number
  }[] = []

  Object.defineProperty(win, 'CSS', {
    configurable: true,
    value: {
      highlights: {
        set: (name: string, val: unknown) => store.set(name, val),
        delete: (name: string) => store.delete(name),
      },
    },
  })
  Object.defineProperty(win, 'Highlight', {
    configurable: true,
    value: class FakeHighlight {
      ranges: unknown[]
      constructor(...ranges: unknown[]) {
        this.ranges = ranges
      }
    },
  })
  Object.defineProperty(win, 'StaticRange', {
    configurable: true,
    value: function FakeStaticRange(init: {
      startContainer: Node
      startOffset: number
      endContainer: Node
      endOffset: number
    }) {
      createdRanges.push(init)

      return init
    },
  })

  const cleanup = maskBroadcastText(doc, { cssText: '::highlight(broadcast){}', debounceMs: 10 })

  assert.equal(doc.documentElement.getAttribute('data-broadcast-mode'), 'on')
  assert.equal(doc.documentElement.hasAttribute('data-broadcast-highlight'), true)
  assert.equal(store.has('broadcast'), true)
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
