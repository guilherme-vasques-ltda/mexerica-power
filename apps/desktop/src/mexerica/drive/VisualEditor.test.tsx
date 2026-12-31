import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DriveDoc } from './contract'
import type { ReactNode } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: (element: Element) => dom.getComputedStyle(element as never),
  requestAnimationFrame: (callback: FrameRequestCallback) => dom.requestAnimationFrame(callback),
  cancelAnimationFrame: (id: number) => dom.cancelAnimationFrame(id),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const doc: DriveDoc = {
  id: 'doc',
  scope: 'group',
  ref: 'g',
  title: 'Title',
  content: '',
  folder: '',
  template: false,
  version: 1,
  sequence: 7,
  updatedAt: '2026-01-01',
  ownerId: 'owner',
  canEdit: true,
  canManage: true,
  canPublish: true,
  archived: false,
  grants: [],
  versions: [],
  comments: [],
}
const saved: string[] = []
const errors: string[] = []
const rendered: { source: string; teamId?: string; safe?: boolean }[] = []

mock.module('../../lib/workspaceRowLink', () => ({
  useWorkspaceRowLink: () => ({ linkForRow: () => '', copyLink: async () => {} }),
}))
mock.module('./browser', () => ({ DRIVE_RECHECK_MS: 15000 }))
mock.module('./client', () => ({
  driveSourceWatchesEnabled: async () => false,
  request: async () => false,
  listDocuments: async () => [],
  changeDocument: async (_team: string, _id: string, _version: number, action: unknown) => {
    saved.push((action as { content: string }).content)

    return { ...doc, version: 2, sequence: 8, content: saved.at(-1) }
  },
  readDocument: async () => doc,
  createDocument: async () => doc,
  moveDocument: async () => ({ sequence: 8, leftovers: 0 }),
}))
mock.module('./PublicLinks', () => ({ PublicLinks: () => null }))
mock.module('./useDriveEnabled', () => ({ useDriveMove: () => false }))
mock.module('../../api', () => ({ api: {} }))
mock.module('../../components/ui/toast', () => ({
  toast: { error: (text: string) => errors.push(text), apiError: () => {}, info: () => {} },
}))
mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: (props: { children: string; teamId?: string; disableRawHtml?: boolean }) => {
    rendered.push({ source: props.children, teamId: props.teamId, safe: props.disableRawHtml })

    return <article>{props.children}</article>
  },
}))
mock.module('../../components/ui/menu', () => ({
  Menu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  MenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  MenuTrigger: ({ children }: { children: ReactNode }) => <button>{children}</button>,
  MenuItem: ({ children }: { children: ReactNode }) => <button>{children}</button>,
}))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))

const { createRoot } = await import('react-dom/client')
const { Editor } = await import('./Editor')
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

dom.document.body.append(container)

async function render(input: DriveDoc) {
  await act(async () =>
    root.render(
      <Editor
        doc={input}
        teamId="team"
        choices={{ users: [], groups: [], bots: [] }}
        wiki={false}
        onAsk={() => {}}
        onClose={() => {}}
        onChange={() => {}}
      />,
    ),
  )
}

async function open(content: string, extra: Partial<DriveDoc> = {}, visual = true) {
  root = createRoot(container as unknown as HTMLElement)
  await render({ ...doc, content, ...extra })
  if (visual) await click('Visual')
}

afterEach(async () => {
  await act(async () => root.unmount())
  dom.sessionStorage.clear()
  saved.length = 0
  errors.length = 0
  rendered.length = 0
})

type Field = HTMLTextAreaElement & HTMLInputElement

const all = <T extends Element = HTMLElement>(selector: string) =>
  [...container.querySelectorAll(selector)] as unknown as T[]
const named = (label: string) => {
  const found = all<Field>(`[aria-label="${label}"]`)[0]

  assert.ok(found, label)

  return found
}
const button = (text: string) =>
  all<HTMLButtonElement>('button').find(
    (item) => item.textContent === text || item.getAttribute('aria-label') === text,
  )
const click = (text: string) =>
  act(async () => {
    const found = button(text)

    assert.ok(found, text)
    found.focus()
    found.click()
  })
const focus = (field: HTMLElement) => act(async () => field.focus())
const focusedName = () => dom.document.activeElement?.getAttribute('aria-label')

async function type(field: Field, value: string) {
  const prototype = field.tagName === 'TEXTAREA' ? dom.HTMLTextAreaElement : dom.HTMLInputElement

  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

async function press(field: Field, key: string, caret = field.value.length) {
  const event = new dom.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })

  await act(async () => {
    field.focus()
    field.setSelectionRange(caret, caret)
    field.dispatchEvent(event as unknown as Event)
  })
}

async function paste(field: Field, text: string) {
  const event = new dom.Event('paste', { bubbles: true, cancelable: true })

  Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } })
  await act(async () => {
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
    field.dispatchEvent(event as unknown as Event)
  })

  return event.defaultPrevented
}

/** The source, as the Markdown mode shows it. */
async function source() {
  await click('Markdown')

  return all<Field>('textarea')[0]!.value
}

const OLD = [
  '# Heading',
  '',
  'Text with [a link][ref] and <b>html</b>.',
  '',
  '*   [ ] spaced   ',
  '*   [X] done',
  '      continued',
  '',
  '|a|b|',
  '|:--|--:|',
  '|1|  2|',
  '',
  '~~~',
  'code',
  '',
  '~~~',
  '',
  '- - -',
  '',
  '[ref]: https://example.com',
  '',
  '',
].join('\n')

test('an old document opens as before and switching modes never changes a byte', async () => {
  for (const content of [OLD, OLD.replaceAll('\n', '\r\n'), '\n\n  \n', 'no final break']) {
    await open(content, {}, false)
    assert.equal(all('textarea')[0]?.getAttribute('aria-label'), 'Markdown')
    for (const mode of ['Visual', 'Preview', 'Visual', 'Markdown', 'Visual']) await click(mode)
    assert.equal(button('Save')!.disabled, true, JSON.stringify(content))
    assert.equal(dom.sessionStorage.length, 0)
    await act(async () => root.unmount())
  }
  await open('x', {}, false)
})

test('a mixed document shows fields with names and the rest as the preview does', async () => {
  await open(OLD)
  assert.equal(named('spaced').getAttribute('role'), 'checkbox')
  assert.equal(named('done').getAttribute('aria-checked'), 'true')
  assert.equal(named('Item 1').value, 'spaced   ')
  assert.equal(named('Item 2').value, 'done\ncontinued')
  assert.equal(named('Column 1 name').value, 'a')
  assert.equal(named('a, row 1').value, '1')
  assert.equal(named('b, row 1').value, '2')
  assert.ok(rendered.every((item) => item.teamId === 'team' && item.safe))
  // A reference link still resolves in a block shown alone.
  assert.ok(
    rendered.some(
      (item) =>
        item.source.startsWith('Text with') && item.source.includes('[ref]: https://example.com'),
    ),
  )
  assert.equal(all('[data-field="edit"]').length, 5)

  await type(named('Item 1'), 'changed')
  assert.equal(await source(), OLD.replace('spaced   ', 'changed'))
})

test('checking a task and turning an item into one and back', async () => {
  await open('- [ ] pay\n- call')
  await act(async () => named('pay').click())
  await click('Add a checkbox to item 2')
  assert.equal(named('call').getAttribute('aria-checked'), 'false')
  await click('Remove checkbox from item 1')
  assert.equal(await source(), '- pay\n- [ ] call')
})

test('Enter and Backspace work by keyboard without losing focus', async () => {
  await open('1. one\n   - [x] sub\n2. two')
  await press(named('Item 2, level 2'), 'Enter')
  assert.equal(focusedName(), 'Item 3, level 2')
  await type(named('Item 3, level 2'), 'next')
  await press(named('Item 4'), 'Enter')
  assert.equal(focusedName(), 'Item 5')
  await press(named('Item 5'), 'Backspace')
  assert.equal(focusedName(), 'Item 4')
  assert.equal(await source(), '1. one\n   - [x] sub\n   - [ ] next\n2. two')
})

test('adding and removing items keeps the focus on a neighbour', async () => {
  await open('before\n\n- only\n\nafter')
  await click('Add item')
  assert.equal(focusedName(), 'Item 2')
  await click('Remove item 2')
  assert.equal(focusedName(), 'Item 1')
  await click('Remove item 1')
  assert.equal((dom.document.activeElement as unknown as HTMLElement).dataset.field, 'edit')
  assert.equal(await source(), 'before\n\nafter')
})

test('table cells, pipes, rows and columns', async () => {
  await open('| n | v |\n|---|--:|\n| a \\| b | `x\\|y` |\n|  c  | d |')
  assert.equal(named('n, row 1').value, 'a | b')
  assert.equal(named('v, row 1').value, '`x|y`')
  await press(named('v, row 1'), 'Enter')
  assert.equal(focusedName(), 'v, row 2')
  await type(named('v, row 2'), 'e|f ')
  assert.equal(named('v, row 2').value, 'e|f ')
  await click('Add row')
  assert.equal(focusedName(), 'v, row 3')
  await click('Remove row 3')
  assert.equal(focusedName(), 'v, row 2')
  await click('Add column')
  assert.equal(focusedName(), 'Column 3 name')
  await click('Remove column 3')
  assert.equal(focusedName(), 'Column 2 name')
  assert.equal(await source(), '| n | v |\n| --- | --: |\n| a \\| b | `x\\|y` |\n| c | e\\|f |')
})

test('pasting spreadsheet cells fills and grows the table', async () => {
  await open('| a | b |\n| - | - |\n|  |  |')
  assert.equal(await paste(named('b, row 1'), '1\t2\r\n3\t4\r\n'), true)
  assert.equal(await source(), '| a | b |  |\n| - | - | --- |\n|  | 1 | 2 |\n|  | 3 | 4 |')
  await click('Visual')
  assert.equal(await paste(named('a, row 1'), 'two\nlines'), true)
  assert.equal(named('a, row 1').value, 'two lines')
  assert.equal(await paste(named('a, row 1'), 'plain'), false)
})

test('several lines pasted into an item become items', async () => {
  await open('- [ ] ')
  assert.equal(await paste(named('Item 1'), '- [x] a\n- b\nc'), true)
  assert.equal(focusedName(), 'Item 3')
  assert.equal(await source(), '- [x] a\n- [ ] b\n- [ ] c')
})

test('a text block keeps its field while typed and is split again when left', async () => {
  await open('# one\n\n- item')
  await click('Edit text')
  const field = named('Text of block 1')

  assert.equal(field.value, '# one')
  assert.equal(dom.document.activeElement as unknown, field)
  await type(field, '# one\n\nmore\n\n- extra')
  assert.equal(named('Text of block 1'), field)
  assert.equal(dom.document.activeElement as unknown, field)
  await focus(named('Item 1'))
  assert.equal(all('[aria-label^="Text of block"]').length, 0)
  assert.equal((dom.document.activeElement as unknown as Field).value, 'item')
  assert.equal(await source(), '# one\n\nmore\n\n- extra\n\n- item')
})

test('an unsupported table or item is shown, and edited as text', async () => {
  await open('| a |\n| - |\n| 1 | lost |\n\n- ok\n- > quote')
  assert.match(container.textContent, /This table can only be edited as text/)
  assert.match(container.textContent, /This item can only be edited as text/)
  assert.equal(named('Item 1').value, 'ok')
  assert.equal(all('table').length, 0)
  await click('Edit text')
  assert.equal(named('Text of block 1').value, '| a |\n| - |\n| 1 | lost |')
})

test('a code block opened on an item line stays one item, edited as text', async () => {
  const content = '- ```js\n  one\n\n  two\n  ```\n- after\n\nend'

  await open(content)
  assert.match(container.textContent, /This item can only be edited as text/)
  await type(named('Item 2'), 'changed')
  assert.equal(await source(), content.replace('after', 'changed'))
})

test('an empty document offers ways to start', async () => {
  await open('')
  await click('Add text')
  assert.equal(focusedName(), 'Text of block 1')
  assert.equal(button('Save')!.disabled, true)
  await focus(all<HTMLElement>('[aria-label="Title"], [aria-label="Document title"]')[0]!)
  assert.ok(button('Add a table'))
  await click('Add a table')
  assert.equal(focusedName(), 'Column 1 name')
  assert.equal(await source(), '|     |     |\n| --- | --- |\n|     |     |')
})

test('the toolbar inserts after the block in focus, else at the end', async () => {
  await open('first\n\n- a\n\nlast\n')
  await click('Table')
  assert.equal(focusedName(), 'Column 1 name')
  await focus(named('Item 1'))
  await click('Checklist')
  assert.equal(focusedName(), 'Item 1')
  assert.equal(
    await source(),
    'first\n\n- a\n\n- [ ] \n\nlast\n\n|     |     |\n| --- | --- |\n|     |     |\n',
  )
})

test('a text inserted and left empty leaves nothing', async () => {
  await open('a\n')
  await click('Text')
  await focus(all<HTMLElement>('[aria-label="Document title"]')[0]!)
  assert.equal(all('textarea').length, 0)
  assert.equal(await source(), 'a\n')
})

test('a wide table scrolls in its own area', async () => {
  const cells = Array.from({ length: 30 }, (_, i) => `c${String(i)}`)

  await open(`|${cells.join('|')}|\n|${cells.map(() => '-').join('|')}|`)
  const area = all('table')[0]!.parentElement!

  assert.match(area.className, /overflow-x-auto/)
  assert.match(area.className, /max-w-full/)
  assert.equal(area.getAttribute('aria-label'), 'Table')
})

test('a file whose access was revoked keeps its source', async () => {
  const file = '![plan](mexerica-attachment://revoked-file)'

  await open(`- a\n\n${file}\n`)
  assert.ok(rendered.some((item) => item.source === file && item.teamId === 'team' && item.safe))
  await type(named('Item 1'), 'b')
  assert.equal(await source(), `- b\n\n${file}\n`)
})

test('a new version from outside replaces what the fields show', async () => {
  await open('- old\n\n| a |\n| - |\n| 1 |')
  await focus(named('Item 1'))
  await render({ ...doc, version: 2, sequence: 8, content: '- new\n\n| a |\n| - |\n| 2 |' })
  assert.equal(named('Item 1').value, 'new')
  assert.equal(named('a, row 1').value, '2')
  assert.equal(button('Save')!.disabled, true)
})

test('the save shortcut works from a field', async () => {
  await open('- a')
  await type(named('Item 1'), 'b')
  await act(async () => {
    named('Item 1').dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        key: 's',
        ctrlKey: true,
        bubbles: true,
      }) as unknown as Event,
    )
  })
  assert.deepEqual(saved, ['- b'])
})

test('read-only and archived documents have no visual editing', async () => {
  for (const lost of [{ canEdit: false }, { archived: true }]) {
    await open('- a', lost, false)
    assert.equal(button('Visual'), undefined)
    assert.equal(all('article').length, 1)
    await act(async () => root.unmount())
  }
  await open('- a')
  await render({ ...doc, content: '- a', canEdit: false })
  assert.equal(all('[data-field]').length, 0)
  assert.equal(all('article')[0]?.textContent, '- a')
})

test('an edit that would pass the limit is refused and nothing is lost', async () => {
  const content = `- a\n\n${'x'.repeat(249_990)}`

  await open(content)
  await type(named('Item 1'), 'a'.repeat(20))
  assert.equal(named('Item 1').value, 'a')
  await paste(named('Item 1'), 'one\ntwo\nthree\nfour\nfive')
  assert.equal(named('Item 1').value, 'a')
  await click('Table')
  assert.equal(all('table').length, 0)
  assert.equal(errors.length, 3)
  assert.equal(button('Save')!.disabled, true)
  await type(named('Item 1'), '')
  assert.equal(named('Item 1').value, '')
})
