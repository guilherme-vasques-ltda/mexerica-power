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
/** A test holds a save back by replacing this. */
let answer = Promise.resolve()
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
    await answer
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
  MenuTrigger: (props: { children: ReactNode; title?: string; disabled?: boolean }) => (
    <button title={props.title} disabled={props.disabled}>
      {props.children}
    </button>
  ),
  MenuItem: ({ children }: { children: ReactNode }) => <button>{children}</button>,
}))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))

const { createRoot } = await import('react-dom/client')
const { Editor } = await import('./Editor')
const { VisualEditor } = await import('./VisualEditor')
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

dom.document.body.append(container)

async function render(input: DriveDoc, bots: { id: string; name: string }[] = []) {
  await act(async () =>
    root.render(
      <Editor
        doc={input}
        teamId="team"
        choices={{ users: [], groups: [], bots }}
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

/** The visual mode alone, to lock it and to read the exact source it writes. */
async function mount(content: string, locked = false) {
  const edits: string[] = []
  const handle: { current: { insert: (kind: 'table') => void } | null } = { current: null }

  root = createRoot(container as unknown as HTMLElement)
  // The new content arrives in the same pass as the change, as in the editor.
  const show = (value: string) =>
    root.render(
      <VisualEditor
        ref={handle}
        content={value}
        locked={locked}
        teamId="team"
        onEdit={(next) => {
          edits.push(next)
          show(next)
        }}
      />,
    )

  await act(async () => show(content))

  return { edits, handle, outside: (next: string) => act(async () => show(next)) }
}

const textFields = () => all('[aria-label^="Text of block"]')

test('text typed in a block stays after Escape and an edit of its list', async () => {
  for (const edit of ['type', 'add'] as const) {
    await open('- one\n- > quote\n- three')
    await click('Edit text')
    await type(named('Text of block 1'), '- one\n- > quote\n- three TYPED')
    await press(named('Text of block 1'), 'Escape')
    assert.equal(textFields().length, 0)
    assert.equal((dom.document.activeElement as unknown as HTMLElement).dataset.field, 'edit')
    assert.equal(named('Item 3').value, 'three TYPED')
    if (edit === 'add') await click('Add item')
    else await type(named('Item 1'), 'one!')
    assert.match(await source(), /three TYPED/)
    await act(async () => root.unmount())
    dom.sessionStorage.clear()
  }
  await open('x')
})

test('Escape in a paragraph returns the focus to its button', async () => {
  await open('words')
  await click('Edit text')
  await press(named('Text of block 1'), 'Escape')
  assert.equal(textFields().length, 0)
  assert.equal(focusedName(), 'Edit text')
})

test('Escape on a block turned into a list leaves the focus in it', async () => {
  await open('words')
  await click('Edit text')
  await type(named('Text of block 1'), '- now a list')
  await press(named('Text of block 1'), 'Escape')
  assert.equal(focusedName(), 'Item 1')
})

test('an item keeps its field while typed in, whatever it starts with', async () => {
  for (const typed of ['#1 client', '<3 you', '> q', '# h', '<div>', '```', '|x', '---', '===']) {
    await open('- a\n- \n\nend')
    const field = named('Item 2')

    await focus(field)
    for (let end = 1; end <= typed.length; end++) {
      await type(field, typed.slice(0, end))
      assert.equal(all('[aria-label="Item 2"]')[0], field, typed.slice(0, end))
      assert.equal(dom.document.activeElement as unknown, field, typed)
    }
    await focus(named('Item 1'))
    assert.equal(all('[aria-label="Item 2"]')[0], field, `left item: ${typed}`)
    await focus(all<HTMLElement>('[aria-label="Document title"]')[0]!)
    const text = ['> q', '# h', '<div>', '```'].includes(typed)

    assert.equal(all('[aria-label="Item 2"]').length, text ? 0 : 1, typed)
    await act(async () => root.unmount())
    dom.sessionStorage.clear()
  }
  await open('x')
})

test('Backspace removes the item and puts the caret at the end of the one before', async () => {
  await open('- alpha\n- \n- beta')
  await press(named('Item 2'), 'Backspace')
  const field = dom.document.activeElement as unknown as Field

  assert.equal(field.value, 'alpha')
  assert.equal(field.selectionStart, 5)
})

test('Backspace on a parent keeps its children as items', async () => {
  await open('- \n    - one\n    - two')
  await press(named('Item 1'), 'Backspace')
  assert.equal(await source(), '- one\n- two')
})

test('Enter replaces the selected text with a new item', async () => {
  await open('- abcdef')
  const field = named('Item 1')

  await act(async () => {
    field.focus()
    field.setSelectionRange(2, 4)
    field.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      }) as unknown as Event,
    )
  })
  assert.equal(await source(), '- ab\n- ef')
})

test('Enter that confirms composed text is left to the input method', async () => {
  await open('- a\n\n| h |\n| - |\n| 1 |\n| 2 |')
  for (const name of ['Item 1', 'h, row 1']) {
    const field = named(name)
    const event = new dom.KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    })

    await act(async () => {
      field.focus()
      field.dispatchEvent(event as unknown as Event)
    })
    assert.equal(dom.document.activeElement as unknown, field)
    assert.equal(event.defaultPrevented, false)
  }
  assert.equal(all('[aria-label^="Item "]').length, 1)
})

test('a locked document takes no change and no insert', async () => {
  const { edits, handle } = await mount('- a\n\n| h |\n| - |\n| 1 |', true)

  await type(named('Item 1'), 'b')
  await type(named('h, row 1'), '2')
  assert.deepEqual(edits, [])
  await act(async () => handle.current!.insert('table'))
  assert.equal(all('table').length, 1)
  assert.deepEqual(edits, [])
})

test('a text block keeps CRLF line breaks', async () => {
  const { edits } = await mount('one\r\ntwo\r\n\r\nend\r\n')

  await click('Edit text')
  await type(named('Text of block 1'), 'ONE\ntwo\nthree')
  assert.equal(edits.at(-1), 'ONE\r\ntwo\r\nthree\r\n\r\nend\r\n')
})

test('blocks move only after the pointer is released', async () => {
  await mount('words\n\n- a')
  await click('Edit text')
  const pointer = (name: string) =>
    act(async () => {
      dom.window.dispatchEvent(new dom.Event(name))
      await new Promise((done) => setTimeout(done, 5))
    })

  await pointer('pointerdown')
  await focus(named('Item 1'))
  assert.equal(textFields().length, 1)
  await pointer('pointerup')
  assert.equal(textFields().length, 0)
})

test('a block that holds only definitions shows its source', async () => {
  const definitions = '[ref]: https://example.com\n[^1]: a note\n    more of it'

  await open(`see [it][ref]\n\n${definitions}`)
  assert.equal(all('pre')[0]?.textContent, definitions)
})

test('nested items are indented on the side the text starts', async () => {
  await open('- a\n    - b')
  const style = named('Item 2, level 2').closest('li')!.getAttribute('style')

  assert.match(style!, /margin-inline-start: 2\.5rem/)
})

/** The same document, changed by someone else while it was clean here. */
const outside = (content: string) => render({ ...doc, version: 2, sequence: 8, content })
const active = () => dom.document.activeElement as unknown as Field
/** What holds the focus when no field does. */
const body = () => dom.document.body as unknown

async function select(field: Field, start: number, end = start) {
  await act(async () => {
    field.focus()
    field.setSelectionRange(start, end)
  })
}

test('the caret and selection follow an item when one is added above it', async () => {
  await open('- milk\n- eggs')
  await select(named('Item 2'), 1, 3)
  await outside('- bread\n- milk\n- eggs')
  assert.equal(active(), named('Item 3'))
  assert.equal(active().value, 'eggs')
  assert.deepEqual([active().selectionStart, active().selectionEnd], [1, 3])
})

test('the focus is dropped when its item was removed or changed', async () => {
  for (const next of ['- a\n- c', '- a\n- b!\n- c']) {
    await open('- a\n- b\n- c')
    await focus(named('Item 2'))
    await outside(next)
    assert.equal(active(), body())
    await act(async () => root.unmount())
    dom.sessionStorage.clear()
  }
  await open('x')
})

test('the caret follows a table row when one is added above it', async () => {
  await open('| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |')
  await select(named('b, row 2'), 1)
  await outside('| a | b |\n| - | - |\n| 0 | 0 |\n| 1 | 2 |\n| 3 | 4 |')
  assert.equal(active(), named('b, row 3'))
  assert.equal(active().value, '4')
})

test('the focus is dropped rather than guessed between identical items', async () => {
  await open('- milk\n- milk')
  await focus(named('Item 2'))
  await outside('- bread\n- milk\n- milk')
  assert.equal(active(), body())
})

test('a button of an item loses the focus when the items change from outside', async () => {
  await open('- a\n- b')
  const remove = button('Remove item 2')!

  await act(async () => remove.focus())
  await outside('- z\n- a\n- b')
  assert.equal(active(), body())
})

test('an open text block follows its text and never writes over another block', async () => {
  await open('- x\n\nnotes')
  await click('Edit text')
  await select(named('Text of block 2'), 2)
  await outside('intro\n\n- x\n\nnotes')
  assert.equal(active(), named('Text of block 3'))
  assert.equal(active().value, 'notes')
  assert.equal(active().selectionStart, 2)
  await outside('intro\n\n- x\n\nother notes')
  assert.equal(textFields().length, 0)
  assert.equal(active(), body())
})

test('a save that returns while typing moves nothing', async () => {
  let release = () => {}

  answer = new Promise((done) => {
    release = done
  })
  await open('- milk\n- eggs')
  const field = named('Item 2')

  await type(field, 'eggs 1')
  await act(async () => {
    field.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        key: 's',
        ctrlKey: true,
        bubbles: true,
      }) as unknown as Event,
    )
  })
  await type(field, 'eggs 12')
  await select(field, 3)
  await act(async () => release())
  assert.deepEqual(saved, ['- milk\n- eggs 1'])
  assert.equal(active(), field)
  assert.equal(field.value, 'eggs 12')
  assert.equal(field.selectionStart, 3)
})

test('a document already over the limit can still be shortened', async () => {
  await open(`- ${'a'.repeat(250_010)}`)
  await type(named('Item 1'), 'a'.repeat(250_005))
  assert.equal(named('Item 1').value.length, 250_005)
  assert.deepEqual(errors, [])
})

test('the window losing focus keeps an open text block open', async () => {
  await open('words')
  await click('Edit text')
  const field = named('Text of block 1')

  await act(async () => {
    field.dispatchEvent(new dom.FocusEvent('focusout', { bubbles: true }) as unknown as Event)
  })
  assert.equal(named('Text of block 1'), field)
})

test('an insert reads an open text block again before choosing its place', async () => {
  const { edits, handle } = await mount('words')

  await click('Edit text')
  await type(named('Text of block 1'), 'words\n\n```js\ncode')
  await act(async () => handle.current!.insert('table'))
  assert.equal(textFields().length, 0)
  assert.match(edits.at(-1)!, /^words\n\n\|[\s\S]*\n\n```js\ncode$/)
})

test('link definitions are added to text blocks only', async () => {
  await open('```\ncode\n```\n\nsee [it][ref]\n\n[ref]: https://example.com')
  assert.ok(rendered.some((item) => item.source === '```\ncode\n```'))
  assert.ok(rendered.some((item) => item.source === 'see [it][ref]\n\n[ref]: https://example.com'))
})

test('the text selected in a field stays selected for Ask', async () => {
  root = createRoot(container as unknown as HTMLElement)
  const bots = [{ id: 'b', name: 'Helper' }]

  await render({ ...doc, content: '- milk' }, bots)
  await click('Visual')
  const field = named('Item 1')

  await select(field, 0, 3)
  // The second key up selects nothing new, so only the check on the whole area runs.
  for (let times = 0; times < 2; times++)
    await act(async () => {
      field.dispatchEvent(
        new dom.KeyboardEvent('keyup', { key: 'Shift', bubbles: true }) as unknown as Event,
      )
    })
  const ask = all<HTMLButtonElement>('button').find((item) =>
    item.textContent.includes('Ask about selection'),
  )!

  assert.equal(ask.title, 'mil')
  assert.equal(ask.disabled, false)
})

test('an open text block stays on its text when blocks change above and below it', async () => {
  await open('a\n\nnotes\n\nz')
  await act(async () => all<HTMLButtonElement>('[data-field="edit"]')[1]!.click())
  await select(named('Text of block 2'), 5)
  await outside('new\n\na\n\nnotes\n\nz, changed')
  assert.equal(active(), named('Text of block 3'))
  await type(active(), 'notes!')
  assert.equal(await source(), 'new\n\na\n\nnotes!\n\nz, changed')
})

test('the caret stays on its item when lists change above and below it', async () => {
  const cases = [
    ['- a\n\n- b\n\n- c\n\nend', 'b', '- new\n\n- a\n\n- b\n\n- c\n\nend!'],
    [
      '- x\n- y\n\n- a\n- b\n\n- m\n- n\n\nend',
      'b',
      '- new\n\n- x\n- y\n\n- a\n- b\n\n- m\n- n\n\nend!',
    ],
    ['- a\n\n- b\n\n- c\n\n- d\n\n- e', 'c', '- b\n\n- c\n\n- d\n\n- e!'],
  ] as const

  for (const [before, item, after] of cases) {
    const { edits, outside } = await mount(before)
    const field = all<Field>('textarea').find((area) => area.value === item)!

    await focus(field)
    await outside(after)
    assert.equal(active().value, item, after)
    await type(active(), `${item} typed`)
    assert.equal(edits.at(-1), after.replace(`- ${item}`, `- ${item} typed`))
    await act(async () => root.unmount())
  }
  await open('x')
})

type Part = { kind: 'list' | 'table' | 'text'; rows: string[] }

const written = (parts: Part[]) =>
  parts
    .map(({ kind, rows }) => {
      if (kind === 'list') return rows.map((row) => `- ${row}`).join('\n')
      if (kind === 'text') return rows[0]
      const [head, ...body] = rows.map((row) => `| ${row} | z${row} |`)

      return [head, '| --- | --- |', ...body].join('\n')
    })
    .join('\n\n')

test('random outside changes: typing goes to the item that had the caret, or nowhere', async () => {
  let seed = 7
  const pick = (below: number) => {
    seed = (seed * 48_271) % 2_147_483_647

    return seed % below
  }
  let words = 0
  const word = () => {
    words += 1

    return `w${String(words)}`
  }
  const part = (): Part => {
    const kind = (['list', 'list', 'list', 'table', 'text'] as const)[pick(5)]!
    const length = kind === 'text' ? 1 : 1 + pick(3) + (kind === 'table' ? 1 : 0)

    return { kind, rows: Array.from({ length }, word) }
  }
  let kept = 0
  let dropped = 0

  for (let round = 0; round < 300; round++) {
    const parts = Array.from({ length: 2 + pick(5) }, part)

    parts.push({ kind: 'list', rows: [word()] })
    const places = parts.flatMap((entry) =>
      entry.kind === 'text' ? [] : entry.rows.map((row) => ({ kind: entry.kind, row })),
    )
    const held = places[pick(places.length)]!
    const before = written(parts)
    const { edits, outside } = await mount(before)
    const field = all<Field>('textarea, input[data-field]').find((one) => one.value === held.row)!

    await focus(field)
    for (let changes = 1 + pick(4); changes > 0; changes--) {
      const at = pick(parts.length)
      const { kind, rows } = parts[at]!
      const row = pick(rows.length)
      const action = pick(6)

      if (action === 0) parts.splice(pick(parts.length + 1), 0, part())
      else if (action === 1 && parts.length > 1) parts.splice(at, 1)
      else if (action === 2 && kind !== 'text') rows.splice(pick(rows.length + 1), 0, word())
      else if (action === 3 && rows.length > 1) rows.splice(row, 1)
      else if (action === 4) rows[row] = word()
      // The first and last blocks change, so no block in between is matched from either end.
      else {
        parts.unshift({ kind: 'list', rows: [word()] })
        parts.push({ kind: 'text', rows: [word()] })
      }
    }
    const after = written(parts)
    const stays = parts.some((entry) => entry.kind === held.kind && entry.rows.includes(held.row))
    const message = `round ${String(round)}: ${held.row} in ${JSON.stringify(before)} -> ${JSON.stringify(after)}`

    await outside(after)
    const now = active()

    if (now.isConnected && now.dataset.field) await type(now, `${now.value}TYPED`)
    if (stays) {
      kept += 1
      assert.equal(edits.length, 1, message)
      assert.ok(edits[0]!.includes(`${held.row}TYPED`), `${message}: ${edits[0]!}`)
      assert.equal(edits[0]!.replace('TYPED', ''), after, message)
    } else {
      dropped += 1
      assert.deepEqual(edits, [], message)
    }
    await act(async () => root.unmount())
  }
  assert.ok(kept > 150 && dropped > 30, `${String(kept)} ${String(dropped)}`)
  await open('x')
}, 120_000)

test('a block left while the pointer is down does not bring back an older document', async () => {
  const { edits, outside } = await mount('- a\n\n- b\n\nend')
  const pointer = (name: string) =>
    act(async () => {
      dom.window.dispatchEvent(new dom.Event(name))
      await new Promise((done) => setTimeout(done, 5))
    })
  const values = () => all<Field>('textarea').map((field) => field.value)

  await focus(named('Item 1'))
  await pointer('pointerdown')
  await focus(all<Field>('textarea')[1]!)
  await outside('- new\n\n- a\n\n- b\n\nend!')
  await pointer('pointerup')
  assert.deepEqual(values(), ['new', 'a', 'b'])
  assert.deepEqual(edits, [])
})
