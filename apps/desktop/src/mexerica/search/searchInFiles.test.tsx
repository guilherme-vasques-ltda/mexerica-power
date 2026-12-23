import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { MessageSearchHit, MessageSearchParams } from '../../../shared/mexerica/message-search'

const dom = new Window({ url: 'https://app.test' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { SearchInFilesOption, UnreadFiles } = await import('./SearchInFilesOption')
const { readSearchInFiles, SEARCH_IN_FILES_KEY, setSearchInFiles, setSearchInFilesOffered } =
  await import('./searchInFiles')
const { useMessageSearch } = await import('./useMessageSearch')
const { openMessageHit } = await import('./extraSearchOpen')
const { showFoundPdf } = await import('./foundPdf')
const { createRoot } = await import('react-dom/client')

let asked: MessageSearchParams[] = []
let files: { unread: string[] } | undefined

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setSearchInFiles(false)
  setSearchInFilesOffered(false)
  dom.localStorage.clear()
  asked = []
  files = { unread: [] }
  Object.assign(dom, {
    api: {
      mexericaSearchMessages: async (_team: string, params: MessageSearchParams) => {
        asked.push(params)

        return {
          ok: true,
          value: { hits: [], nextCursor: null, hasMore: false, indexingPending: false, files },
        }
      },
    },
  })
})

function Search({ query }: { query: string }) {
  const { unread } = useMessageSearch({ teamId: 't1', query, enabled: true })

  return createElement(
    'div',
    null,
    createElement(SearchInFilesOption),
    createElement(UnreadFiles, { names: unread }),
  )
}

async function render() {
  const container = dom.document.createElement('div') as unknown as HTMLElement

  dom.document.body.append(container as never)
  const root = createRoot(container)

  await act(async () => root.render(createElement(Search, { query: 'multa' })))

  return { container, unmount: () => act(() => root.unmount()) }
}

const option = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[role="switch"][aria-label="Also search inside files"]')

test('starts off, asks inside files only once turned on, and remembers it', async () => {
  const view = await render()

  assert.equal(option(view.container)?.getAttribute('aria-checked'), 'false')
  assert.equal(asked.at(-1)?.inFiles, undefined)

  files = { unread: ['a.pdf', 'b.pdf', 'c.pdf', 'd.pdf'] }
  await act(async () => option(view.container)?.click())
  assert.equal(option(view.container)?.getAttribute('aria-checked'), 'true')
  assert.equal(asked.at(-1)?.inFiles, true)
  assert.equal(dom.localStorage.getItem(SEARCH_IN_FILES_KEY), 'on')
  assert.match(view.container.textContent ?? '', /a\.pdf, b\.pdf, c\.pdf \+1 more/u)

  const shortcut = () =>
    act(async () => {
      dom.dispatchEvent(
        new dom.KeyboardEvent('keydown', {
          key: 'F',
          ctrlKey: true,
          metaKey: true,
          shiftKey: true,
        }),
      )
    })

  await shortcut()
  assert.equal(option(view.container)?.getAttribute('aria-checked'), 'false')
  await shortcut()
  await view.unmount()

  const again = await render()

  assert.equal(asked.at(-1)?.inFiles, true)
  await again.unmount()
})

test('an older server never offers it, even to who had it on', async () => {
  files = undefined
  setSearchInFiles(true)
  const view = await render()

  assert.equal(option(view.container), null)
  assert.equal(readSearchInFiles().on, false)
  assert.ok(asked.every((params) => params.inFiles === undefined))
  await view.unmount()
})

test('a result inside a PDF opens the PDF; any other opens its message', () => {
  const opened: string[] = []
  const hit = {
    sessionId: 's1',
    conversationTitle: 'Contratos',
    conversationKind: 'agent' as const,
    isBot: false,
    messageId: 'm1',
    messageIndex: 0,
    role: 'user' as const,
    createdAt: '2026-12-22T12:00:00Z',
    matchSource: 'attachment' as const,
    snippet: '',
    matchRanges: [],
  }
  const inside = { fileName: 'contrato.pdf', groupId: 'g1', fileId: 'f1', page: 3 }
  const open = (attachment: MessageSearchHit['attachment'], beside = false) =>
    openMessageHit({
      hit: { ...hit, attachment },
      at: 0,
      beside,
      query: 'multa',
      onOpen: (sessionId) => opened.push(sessionId),
    })

  open(inside)
  assert.deepEqual(opened, [])
  open({ fileName: 'contrato.pdf' })
  open(inside, true)
  open({ fileName: 'a.zip', groupId: 'g1', fileId: 'f1', inside: 'b.txt' })
  assert.deepEqual(opened, ['s1', 's1', 's1'])
  showFoundPdf(null)
})
