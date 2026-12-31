import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DriveAction, DriveDoc, DriveInput } from './contract'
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
  scope: 'personal',
  title: 'Title',
  content: 'first\n\nsecond\n\nthird',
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
const actions: { version: number; action: DriveAction }[] = []
const copies: DriveInput[] = []
let write: (action: DriveAction) => Promise<DriveDoc>
let latest = doc
let readStatus = 0
let readWaits: Promise<void> | undefined
const closed: string[] = []
const refuse = (status: number) => async () => {
  throw Object.assign(new Error('Refused'), { status })
}

mock.module('../../lib/workspaceRowLink', () => ({
  useWorkspaceRowLink: () => ({ linkForRow: () => '', copyLink: async () => {} }),
}))
mock.module('./browser', () => ({ DRIVE_RECHECK_MS: 15000 }))
mock.module('./client', () => ({
  driveSourceWatchesEnabled: async () => false,
  request: async () => false,
  listDocuments: async () => [latest],
  changeDocument: async (_team: string, _id: string, version: number, action: DriveAction) => {
    actions.push({ version, action })

    return write(action)
  },
  readDocument: async () => {
    await readWaits
    if (readStatus) await refuse(readStatus)()

    return latest
  },
  createDocument: async (_team: string, input: DriveInput) => {
    copies.push(input)

    return doc
  },
  moveDocument: async () => ({ sequence: 8, leftovers: 0 }),
}))
mock.module('./PublicLinks', () => ({ PublicLinks: () => null }))
mock.module('./useDriveEnabled', () => ({ useDriveMove: () => false }))
mock.module('../../api', () => ({ api: {} }))
mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (title: string) => title,
    apiError: () => {},
    info: () => {},
    close: (id: string) => closed.push(id),
  },
}))
mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: ({ children }: { children: string }) => <article>{children}</article>,
}))
mock.module('../../components/Modal', () => ({
  Modal: ({ open, children, footer }: { open: boolean; children: ReactNode; footer: ReactNode }) =>
    open ? (
      <div>
        {children}
        {footer}
      </div>
    ) : null,
}))
mock.module('../../components/ConfirmDialog', () => ({
  ConfirmDialog: ({ open, onConfirm }: { open: boolean; onConfirm: () => void }) =>
    open ? <button onClick={onConfirm}>Confirm</button> : null,
}))
mock.module('../../components/ui/menu', () => ({
  Menu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  MenuContent: ({ children }: { children: ReactNode }) => <div data-menu>{children}</div>,
  MenuTrigger: ({ children }: { children: ReactNode }) => <button>{children}</button>,
  MenuItem: ({
    children,
    onClick,
    disabled,
  }: {
    children: ReactNode
    onClick: () => void
    disabled: boolean
  }) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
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

async function open(input = doc) {
  root = createRoot(container as unknown as HTMLElement)
  await render(input)
}

afterEach(async () => {
  await act(async () => root.unmount())
  dom.sessionStorage.clear()
  actions.length = 0
  copies.length = 0
  latest = doc
  readStatus = 0
  readWaits = undefined
  closed.length = 0
})

const body = () => container.querySelector('textarea')!
const button = (text: string) =>
  [...container.querySelectorAll('button')].find((item) => item.textContent === text)!
const click = (text: string) => act(async () => button(text).click())
const shows = (text: string) => container.textContent.includes(text)

async function type(value: string, label = 'Markdown') {
  const field = container.querySelector(`[aria-label="${label}"]:not(button)`)!
  const prototype =
    label === 'Markdown' ? dom.HTMLTextAreaElement.prototype : dom.HTMLInputElement.prototype

  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

function theirs(change: Partial<DriveDoc>, version = 2) {
  latest = { ...doc, ...change, version, sequence: 6 + version }

  return latest
}

/** The person types, the document changes elsewhere, and they check the latest version. */
async function diverge(mine: string, change: Partial<DriveDoc>, start = doc) {
  await open(start)
  await type(mine)
  await render(theirs({ ...start, ...change }))
  await click('Check latest version')
}

const saves = () => {
  write = async (action) => ({
    ...latest,
    ...(action as Partial<DriveDoc>),
    version: latest.version + 1,
  })
}
const sent = (index = 0) => actions[index]!.action as Extract<DriveAction, { action: 'edit' }>

const SENTENCE = 'Your changes and the changes in the current version are in different parts.'

test('edits in different parts are shown and joined with a manual save', async () => {
  saves()
  await diverge('FIRST\n\nsecond\n\nthird', { content: 'first\n\nsecond\n\nTHIRD' })
  assert.ok(shows(SENTENCE))
  assert.ok(button('Save my version'))
  assert.ok(button('Discard draft'))
  assert.ok(button('Duplicate to my Drive'))
  assert.equal(actions.length, 0)
  await click('Join both edits')
  assert.equal(actions[0]!.version, 2)
  assert.equal(sent().content, 'FIRST\n\nsecond\n\nTHIRD')
  assert.ok(!('automatic' in sent()))
  assert.equal(body().value, 'FIRST\n\nsecond\n\nTHIRD')
  assert.equal(button('Check latest version'), undefined)
  assert.equal(dom.sessionStorage.length, 0)
})

test('overlapping edits show both texts of the part and offer no join', async () => {
  await diverge('first\n\nmine\n\nthird', { content: 'first\n\ntheirs\n\nthird' })
  assert.ok(shows('Your draft and the current version both changed these parts'))
  assert.equal(button('Join both edits'), undefined)
  assert.deepEqual(
    [...container.querySelectorAll('dl dt')].map((node) => node.textContent),
    ['Current version · v2', 'Your draft'],
  )
  assert.deepEqual(
    [...container.querySelectorAll('dl dd')].map((node) => node.textContent),
    ['theirs', 'mine'],
  )
  assert.ok(button('Save my version'))
})

test('a new title and a new body are joined', async () => {
  saves()
  await open()
  await type('Mine', 'Document title')
  await render(theirs({ content: 'changed' }))
  await click('Check latest version')
  await click('Join both edits')
  assert.equal(sent().title, 'Mine')
  assert.equal(sent().content, 'changed')
})

test('two new titles conflict', async () => {
  await open()
  await type('Mine', 'Document title')
  await render(theirs({ title: 'Theirs' }))
  await click('Check latest version')
  assert.equal(button('Join both edits'), undefined)
  assert.equal(container.querySelector('li h4')?.textContent, 'Title')
})

const table = '| k |\n| - |\n| 1 |'
const tabled = { ...doc, content: `${table}\n\ntext` }

test('a table edited by one and a paragraph by the other are joined', async () => {
  saves()
  await diverge(`${table}\n| 2 |\n\ntext`, { content: `${table}\n\nTEXT` }, tabled)
  await click('Join both edits')
  assert.equal(sent().content, `${table}\n| 2 |\n\nTEXT`)
})

test('a table edited by both conflicts', async () => {
  await diverge(`${table}\n| 2 |\n\ntext`, { content: `${table}\n| 3 |\n\ntext` }, tabled)
  assert.equal(button('Join both edits'), undefined)
  assert.ok(shows('Your draft and the current version both changed these parts'))
})

test('a line with an image and a file link is kept as written', async () => {
  const line = '![chart](drive:doc/chart.png) and [report](drive:doc/report.pdf)'

  saves()
  await diverge(`first\n\n${line}\n\nthird`, { content: 'FIRST\n\nsecond\n\nthird' })
  await click('Join both edits')
  assert.equal(sent().content, `FIRST\n\n${line}\n\nthird`)
})

test('a new revision arriving during the join is recomputed and joined', async () => {
  await diverge('FIRST\n\nsecond\n\nthird', { content: 'first\n\nsecond\n\nTHIRD' })
  write = async () => {
    theirs({ content: 'first\n\nsecond\n\nTHIRD\n\nfourth' }, 3)

    return refuse(409)()
  }
  await click('Join both edits')
  assert.equal(body().value, 'FIRST\n\nsecond\n\nthird')
  saves()
  await click('Join both edits')
  assert.equal(actions[1]!.version, 3)
  assert.equal(sent(1).content, 'FIRST\n\nsecond\n\nTHIRD\n\nfourth')
  assert.equal(dom.sessionStorage.length, 0)
})

test('a new revision that overlaps turns the join into a conflict', async () => {
  await diverge('FIRST\n\nsecond\n\nthird', { content: 'first\n\nsecond\n\nTHIRD' })
  write = async () => {
    theirs({ content: 'other\n\nsecond\n\nTHIRD' }, 3)

    return refuse(409)()
  }
  await click('Join both edits')
  assert.equal(body().value, 'FIRST\n\nsecond\n\nthird')
  assert.equal(button('Join both edits'), undefined)
  assert.ok(shows('Your draft and the current version both changed these parts'))
})

test('a failed join keeps the draft, the conflict and the offer', async () => {
  await diverge('FIRST\n\nsecond\n\nthird', { content: 'first\n\nsecond\n\nTHIRD' })
  write = refuse(500)
  await click('Join both edits')
  assert.equal(body().value, 'FIRST\n\nsecond\n\nthird')
  assert.ok(button('Join both edits'))
  assert.equal(button('Join both edits').disabled, false)
})

test('the offer survives closing and opening the editor again', async () => {
  saves()
  await open()
  await type('FIRST\n\nsecond\n\nthird')
  await act(async () => root.unmount())
  await open(theirs({ content: 'first\n\nsecond\n\nTHIRD' }))
  await click('Check latest version')
  await click('Join both edits')
  assert.equal(sent().content, 'FIRST\n\nsecond\n\nTHIRD')
})

test('a backup without the starting text opens the dialog as before', async () => {
  dom.sessionStorage.setItem(
    JSON.stringify(['drive', 'owner', 'team', 'doc', false]),
    JSON.stringify({
      draft: { title: 'Title', folder: '', template: false, content: 'kept' },
      version: 1,
      conflict: false,
    }),
  )
  await open(theirs({ content: 'other' }))
  assert.equal(body().value, 'kept')
  await click('Check latest version')
  assert.equal(button('Join both edits'), undefined)
  assert.ok(!shows('Your draft and the current version both changed these parts'))
  assert.ok(!shows(SENTENCE))
  assert.ok(button('Save my version'))
})

for (const status of [403, 404])
  test(`access lost with ${String(status)} on save keeps a draft that can be duplicated`, async () => {
    write = refuse(status)
    await open()
    await type('mine')
    assert.equal(button('Duplicate to my Drive').disabled, true)
    await click('Save')
    assert.equal(body().value, 'mine')
    assert.equal(button('Duplicate to my Drive').disabled, false)
    await click('Duplicate to my Drive')
    assert.equal(copies[0]!.content, 'mine')
  })

for (const status of [403, 404])
  test(`access lost with ${String(status)} on reload keeps a draft that can be duplicated`, async () => {
    await open()
    await type('mine')
    await render(theirs({ content: 'other' }))
    readStatus = status
    await click('Check latest version')
    assert.equal(body().value, 'mine')
    await click('Duplicate to my Drive')
    assert.equal(copies[0]!.content, 'mine')
  })

test('a document that became read only offers no join', async () => {
  await diverge('FIRST\n\nsecond\n\nthird', {
    content: 'first\n\nsecond\n\nTHIRD',
    canEdit: false,
  })
  assert.equal(button('Join both edits'), undefined)
  assert.equal(button('Save my version'), undefined)
  assert.ok(!shows('Your draft and the current version both changed these parts'))
  assert.ok(button('Duplicate to my Drive'))
})

const mergeable = () => diverge('FIRST\n\nsecond\n\nthird', { content: 'first\n\nsecond\n\nTHIRD' })

test('a failed join is reported as a failed save', async () => {
  await mergeable()
  assert.ok(!shows('Save failed'))
  write = refuse(500)
  await click('Join both edits')
  assert.ok(shows('Save failed'))
})

test('a double click joins once and says it is saving', async () => {
  const answer = Promise.withResolvers<DriveDoc>()

  await mergeable()
  write = () => answer.promise
  await act(async () => {
    button('Join both edits').click()
    button('Join both edits').click()
  })
  assert.equal(actions.length, 1)
  assert.ok(shows('Saving…'))
  await act(async () => answer.resolve({ ...latest, ...(sent() as Partial<DriveDoc>), version: 3 }))
  assert.ok(!shows('Saving…'))
})

test('a draft already in the current version offers no join', async () => {
  await diverge('FIRST\n\nsecond\n\nthird', { content: 'FIRST\n\nsecond\n\nTHIRD' })
  assert.equal(button('Join both edits'), undefined)
  assert.ok(button('Save my version'))
})

const CHANGED = 'The document has changed. Check the latest version.'

/** The automatic save or a click on Save is refused: the toast is on screen. */
async function refusedSave() {
  await open()
  await type('FIRST\n\nsecond\n\nthird')
  theirs({ content: 'first\n\nsecond\n\nTHIRD' })
  write = refuse(409)
  await click('Save')
}

test('reading the latest version closes the changed toast, once', async () => {
  await refusedSave()
  assert.deepEqual(closed, [])
  await click('Check latest version')
  assert.deepEqual(closed, [CHANGED])
  saves()
  await click('Join both edits')
  assert.deepEqual(closed, [CHANGED])
})

test('a failed read keeps the changed toast', async () => {
  await refusedSave()
  readStatus = 403
  await click('Check latest version')
  assert.deepEqual(closed, [])
})

test('a 409 during the join closes its toast once the new comparison is read', async () => {
  await mergeable()
  write = async () => {
    theirs({ content: 'first\n\nsecond\n\nTHIRD\n\nfourth' }, 3)

    return refuse(409)()
  }
  await click('Join both edits')
  assert.deepEqual(closed, [CHANGED])
  assert.ok(button('Join both edits'))
})

for (const action of ['Join both edits', 'Save my version'])
  test(`${action} succeeding closes a changed toast still open`, async () => {
    await mergeable()
    write = refuse(409)
    readStatus = 500
    await click('Join both edits')
    assert.deepEqual(closed, [])
    readStatus = 0
    saves()
    await click(action)
    if (action === 'Save my version') await click('Confirm')
    assert.deepEqual(closed, [CHANGED])
  })

test('Check latest version keeps the focus while it reads', async () => {
  const answer = Promise.withResolvers<void>()

  await open()
  await type('mine')
  await render(theirs({ content: 'other' }))
  readWaits = answer.promise
  button('Check latest version').focus()
  await click('Check latest version')
  assert.equal(button('Check latest version').getAttribute('disabled'), null)
  assert.equal(button('Check latest version').getAttribute('aria-disabled'), 'true')
  await act(async () => answer.resolve())
})

const focused = () => dom.document.activeElement as unknown

for (const action of ['Join both edits', 'Save my version', 'Discard draft'])
  test(`after ${action} the focus is in the text`, async () => {
    saves()
    await mergeable()
    button(action).focus()
    await click(action)
    if (action !== 'Join both edits') await click('Confirm')
    assert.equal(focused(), body())
  })

test('a conflict ended by an update leaves the focus where the person put it', async () => {
  await open()
  await type('mine')
  await render(theirs({ content: 'other' }))
  const title = container.querySelector<HTMLInputElement>('[aria-label="Document title"]')!

  title.focus()
  await render(theirs({ content: 'mine' }, 3))
  assert.equal(shows('Check latest version'), false)
  assert.ok(focused() === title)
})

test('after joining in Visual the focus is on the document', async () => {
  saves()
  await mergeable()
  await click('Visual')
  button('Join both edits').focus()
  await click('Join both edits')
  assert.ok(focused() === container.querySelector('[data-block]')!.parentElement!.parentElement)
})

test('after joining from the preview the focus is on the preview', async () => {
  saves()
  await mergeable()
  await click('Preview')
  button('Join both edits').focus()
  await click('Join both edits')
  assert.equal(focused(), container.querySelector('article')!.parentElement)
})
