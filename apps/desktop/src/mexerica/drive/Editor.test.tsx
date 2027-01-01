// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DriveAction, DriveDoc } from './contract'
import type { ReactNode } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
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
  content: 'alpha beta',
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
let write: (action: DriveAction) => Promise<DriveDoc | Omit<DriveDoc, 'content'>>
let latest = doc
let reads = 0
let readFails = false
let moveEnabled = true
const moves: { sequence: number; confirm: boolean }[] = []

const copied: string[] = []

mock.module('../../lib/workspaceRowLink', () => ({
  useWorkspaceRowLink: () => ({
    linkForRow: ({ filter }: { filter: string }) => filter,
    copyLink: async (href: string) => {
      copied.push(href)
    },
  }),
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
    reads++
    if (readFails) throw new Error('Offline')

    return latest
  },
  createDocument: async () => doc,
  moveDocument: async (_team: string, _id: string, sequence: number, confirm: boolean) => {
    moves.push({ sequence, confirm })

    return { sequence: sequence + 1, leftovers: confirm ? 0 : 1 }
  },
}))
mock.module('./PublicLinks', () => ({ PublicLinks: () => null }))
mock.module('./useDriveEnabled', () => ({ useDriveMove: () => moveEnabled }))
mock.module('../../api', () => ({ api: {} }))
const infos: string[][] = []

mock.module('../../components/ui/toast', () => ({
  toast: { error: () => {}, apiError: () => {}, info: (...text: string[]) => infos.push(text) },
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
  ConfirmDialog: ({
    open,
    description,
    onConfirm,
  }: {
    open: boolean
    description: string
    onConfirm: () => void
  }) =>
    open ? (
      <div>
        {description}
        <button onClick={onConfirm}>Confirm</button>
      </div>
    ) : null,
}))
mock.module('../../components/ui/menu', () => ({
  Menu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  MenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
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
const { leaveStorageAccount } = await import('../../app/accountStorage')
const { claimUnsavedText, clearUnsavedText } = await import('../unsaved-text/kept')
const { clearLeftDrafts } = await import('./leftDrafts')
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

dom.document.body.append(container)

async function open(input = doc, wiki = false) {
  root = createRoot(container as unknown as HTMLElement)
  await render(input, wiki)
}

async function render(input = doc, wiki = false) {
  await act(async () =>
    root.render(
      <Editor
        doc={input}
        teamId="team"
        choices={{ users: [], groups: [], bots: [] }}
        wiki={wiki}
        onAsk={() => {}}
        onClose={() => {}}
        onChange={() => {}}
      />,
    ),
  )
}

afterEach(async () => {
  await act(async () => root.unmount())
  dom.sessionStorage.clear()
  dom.localStorage.clear()
  actions.length = 0
  latest = doc
  reads = 0
  readFails = false
  moveEnabled = true
  moves.length = 0
})

const body = () => container.querySelector('textarea')!
const button = (text: string) =>
  [...container.querySelectorAll('button')].find((item) => item.textContent === text)!
const click = (text: string) => act(async () => button(text).click())
const debounce = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 950)))

async function type(value: string) {
  const area = body()

  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
      area,
      value,
    )
    area.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('debounces personal writes, then saves newer typing against the acknowledged version', async () => {
  const first = Promise.withResolvers<DriveDoc>()

  write = () => first.promise
  await open()
  await type('one')
  await type('two')
  assert.equal(actions.length, 0)
  await debounce()
  assert.deepEqual(actions, [
    {
      version: 1,
      action: {
        action: 'edit',
        title: 'Title',
        folder: '',
        template: false,
        content: 'two',
        automatic: true,
      },
    },
  ])
  await type('three')
  await act(async () => first.resolve({ ...doc, version: 2, sequence: 8, content: 'two' }))
  assert.equal(body().value, 'three')
  write = async () => ({ ...doc, version: 3, sequence: 9, content: 'three' })
  await debounce()
  assert.equal(actions[1].version, 2)
  assert.equal(dom.sessionStorage.length, 0)
})

test('conflicts retain the draft on reload and require explicit confirmation to replace the latest version', async () => {
  write = async () => {
    throw Object.assign(new Error('Conflict'), { status: 409 })
  }
  await open()
  await type('mine')
  await click('Save')
  assert.equal(body().value, 'mine')
  assert.equal(button('Save').disabled, true)
  await act(async () => root.unmount())
  latest = { ...doc, version: 3, content: 'theirs' }
  await open(latest)
  assert.equal(body().value, 'mine')
  await click('Check latest version')
  assert.match(container.textContent, /theirs/)
  await click('Save my version')
  assert.equal(actions.length, 1)
  write = async () => ({ ...latest, content: 'mine', version: 4 })
  await click('Confirm')
  assert.equal(actions[1].version, 3)
  assert.ok(actions.every(({ action }) => !('automatic' in action)))
  assert.equal(dom.sessionStorage.length, 0)
})

for (const lost of [{ archived: true }, { canEdit: false }])
  test(`text left in a document now ${JSON.stringify(lost)} is shown and can be discarded`, async () => {
    await open({ ...doc, scope: 'group', ref: 'g' })
    await type('mine')
    await act(async () => root.unmount())
    latest = { ...doc, scope: 'group', ref: 'g', ...lost }
    await open(latest)
    assert.equal(container.querySelector('article')?.textContent, 'mine')
    await click('Check latest version')
    assert.equal(button('Duplicate to my Drive').disabled, false)
    assert.equal(Boolean(button('Save my version')), false)
    await click('Discard draft')
    await click('Confirm')
    assert.equal(container.querySelector('article')?.textContent, doc.content)
    assert.equal(dom.sessionStorage.length, 0)
    assert.equal(actions.length, 0)
  })

test('publishing confirms the team audience and only publishes the current saved revision', async () => {
  const { content, ...metadata } = doc

  write = async () => ({ ...metadata, publishedVersion: 1 })
  await open()
  await click('Publish to Wiki')
  assert.match(container.textContent, /Everyone on the team/)
  assert.equal(actions.length, 0)
  await click('Confirm')
  assert.equal(body().value, content)
  assert.deepEqual(actions, [{ version: 1, action: { action: 'publish', expectedSequence: 7 } }])
})

test('Wiki snapshots remain read-only even with owner flags and cached private metadata', async () => {
  await open(
    {
      ...doc,
      folder: 'private folder',
      sequence: undefined,
      comments: [
        {
          id: 'secret',
          version: 1,
          author: 'owner',
          text: 'private comment',
          createdAt: '2026-01-01',
        },
      ],
    },
    true,
  )
  assert.equal(container.querySelector('article')?.textContent, 'alpha beta')
  assert.doesNotMatch(container.textContent, /private|Comments|Publish|Save/)
  assert.equal(Boolean(container.querySelector('[aria-label="Share document"]')), false)
  assert.equal(container.querySelector('[aria-label="Version history"]'), null)
  await click('Markdown')
  assert.equal(body().readOnly, true)
})

for (const action of ['archive', 'restore', 'publish', 'unpublish', 'share'] as const) {
  const label = {
    archive: 'Archive',
    restore: 'Restore',
    publish: 'Publish to Wiki',
    unpublish: 'Unpublish',
    share: 'Save access',
  }[action]

  async function begin() {
    await open({
      ...doc,
      archived: action === 'restore',
      publishedVersion: action === 'unpublish' ? 1 : undefined,
    })
    if (action === 'share')
      await act(async () =>
        container.querySelector<HTMLButtonElement>('[aria-label="Share document"]')!.click(),
      )
    else await click(label)
  }
  test(`${action} sends the management sequence captured on open`, async () => {
    write = async () => ({ ...doc, sequence: 8 })
    await begin()
    await click(action === 'share' ? 'Save access' : 'Confirm')
    assert.deepEqual(actions, [
      {
        version: 1,
        action: { action, expectedSequence: 7, ...(action === 'share' ? { grants: [] } : {}) },
      },
    ])
  })
  test(`${action} closes when only the sequence changes`, async () => {
    await begin()
    await render({ ...doc, sequence: 8 })
    assert.equal(Boolean(button(action === 'share' ? 'Save access' : 'Confirm')), false)
    assert.equal(actions.length, 0)
  })
  test(`${action} reloads after 409 and closes its stale dialog`, async () => {
    write = async () => {
      throw Object.assign(new Error('Conflict'), { status: 409 })
    }
    latest = { ...doc, sequence: 8, grants: [] }
    await begin()
    await click(action === 'share' ? 'Save access' : 'Confirm')
    assert.equal(reads, 1)
    assert.equal(Boolean(button(action === 'share' ? 'Save access' : 'Confirm')), false)
    assert.equal(actions.length, 1)
  })
}

test('management is unavailable without a current human sequence', async () => {
  await open({ ...doc, sequence: undefined })
  assert.equal(Boolean(container.querySelector('[aria-label="Share document"]')), false)
  assert.equal(Boolean(button('Publish to Wiki')), false)
  assert.equal(Boolean(button('Archive')), false)
})

test('manual saves never set automatic', async () => {
  write = async () => ({ ...doc, version: 2, sequence: 8, content: 'manual' })
  await open()
  await type('manual')
  await click('Save')
  assert.equal(actions.length, 1)
  assert.ok(!('automatic' in actions[0].action))
})

test('text not saved is there after the app closes, until it is saved', async () => {
  const quit = async () => {
    await act(async () => root.unmount())
    dom.sessionStorage.clear()
  }

  claimUnsavedText('owner')
  await open({ ...doc, scope: 'team' })
  await type('mine')
  await quit()
  await open({ ...doc, scope: 'team' })
  assert.equal(body().value, 'mine')
  write = async () => ({ ...doc, scope: 'team', version: 2, content: 'mine' })
  await click('Save')
  await quit()
  await open({ ...doc, scope: 'team', version: 2, content: 'theirs' })
  assert.equal(body().value, 'theirs')
})

test('text left when the app closed is a conflict if the document changed since', async () => {
  claimUnsavedText('owner')
  await open({ ...doc, scope: 'team' })
  await type('mine')
  await act(async () => root.unmount())
  dom.sessionStorage.clear()
  latest = { ...doc, scope: 'team', version: 2, content: 'theirs' }
  await open(latest)
  assert.equal(body().value, 'mine')
  assert.equal(button('Save').disabled, true)
  await click('Check latest version')
  assert.match(container.textContent, /theirs/)
})

test('closing the window is refused, and says why, only while the text is kept nowhere', async () => {
  const close = () => {
    const event = new dom.Event('beforeunload', { cancelable: true })

    dom.dispatchEvent(event)

    return event.defaultPrevented
  }

  infos.length = 0
  claimUnsavedText('owner')
  await open()
  await type('kept on this computer')
  assert.equal(close(), false)
  assert.deepEqual(infos, [])
  await act(async () => root.unmount())
  dom.sessionStorage.clear()
  // With nowhere to keep it, closing would lose it.
  dom.localStorage.clear()
  await open()
  assert.equal(close(), false)
  await type('unsaved')
  assert.equal(close(), true)
  assert.deepEqual(infos, [
    ['Unsaved changes', 'Save or discard the pending changes, then try again.'],
  ])
  // Another account takes the window: the text is backed up for who typed it.
  leaveStorageAccount()
  assert.equal(close(), false)
  dom.sessionStorage.clear()
  assert.equal(close(), true)
})

test('a page whose person signed out closes without asking about the text', async () => {
  claimUnsavedText('owner')
  await open({ ...doc, scope: 'team' })
  await type('not saved')
  clearUnsavedText()
  clearLeftDrafts()
  const event = new dom.Event('beforeunload', { cancelable: true })

  dom.dispatchEvent(event)
  assert.equal(event.defaultPrevented, false)
})

test('edit rejects backend-invalid folders and accepts normalized valid ones', async () => {
  await open({ ...doc, scope: 'team' })
  const input = container.querySelector<HTMLInputElement>('[aria-label="Folder"]')!

  for (const folder of ['bad?', 'Cafe\u0301']) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        folder,
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    assert.equal(button('Save').disabled, folder !== 'Cafe\u0301', folder)
  }
  write = async () => ({ ...doc, scope: 'team', version: 2, folder: 'Café' })
  await click('Save')
  assert.equal((actions[0].action as { folder: string }).folder, 'Café')
})

test('copying the document link does not update grants', async () => {
  await open(doc)
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[aria-label="Share document"]')!.click(),
  )
  await click('Copy link')
  assert.deepEqual(copied, ['browse:doc'])
  assert.deepEqual(actions, [])
})

test('a rejected Share cannot reinstate grants removed by someone else', async () => {
  const grant = { kind: 'user', id: 'removed', role: 'reader' } as const

  write = async () => {
    throw Object.assign(new Error('Conflict'), { status: 409 })
  }
  latest = { ...doc, sequence: 8, grants: [] }
  await open({ ...doc, grants: [grant] })
  const share = () =>
    act(async () =>
      container.querySelector<HTMLButtonElement>('[aria-label="Share document"]')!.click(),
    )

  await share()
  await click('Save access')
  assert.equal(Boolean(button('Save access')), false)
  assert.equal(reads, 1)
  write = async () => ({ ...latest, sequence: 9 })
  await share()
  await click('Save access')
  assert.deepEqual(
    actions.map(({ action }) => action),
    [
      { action: 'share', expectedSequence: 7, grants: [grant] },
      { action: 'share', expectedSequence: 8, grants: [] },
    ],
  )
})

test('a management conflict closes stale Share even when reload fails', async () => {
  write = async () => {
    throw Object.assign(new Error('Conflict'), { status: 409 })
  }
  readFails = true
  await open()
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[aria-label="Share document"]')!.click(),
  )
  await click('Save access')
  assert.equal(reads, 1)
  assert.equal(Boolean(button('Save access')), false)
  assert.equal(
    container.querySelector<HTMLButtonElement>('[aria-label="Share document"]')?.disabled,
    true,
  )
})

test('comment limit 422 preserves the comment without treating it as a conflict', async () => {
  write = async () => {
    throw Object.assign(new Error('Limit'), { status: 422 })
  }
  await open()
  await click('Comments · 0')
  const input = container.querySelector<HTMLTextAreaElement>('[aria-label="Add a comment"]')!

  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
      input,
      'keep my comment',
    )
    input.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  await click('Post comment')
  assert.deepEqual(actions, [
    { version: 1, action: { action: 'comment', text: 'keep my comment' } },
  ])
  assert.equal(input.value, 'keep my comment')
  assert.equal(button('Post comment').disabled, false)
  assert.equal(reads, 0)
})

test('a group whose owner left explains why it is read-only and its payer moves it', async () => {
  const left = { ...doc, scope: 'group' as const, ref: 'g', canEdit: false, payerLeft: true }

  latest = { ...left, payerLeft: undefined, canEdit: true, sequence: 8 }
  await open({ ...left, canMove: true })
  assert.match(container.textContent, /owner of this channel left the team/)
  assert.equal(container.querySelector('textarea'), null)
  await click('Move to my place')
  assert.deepEqual(moves, [{ sequence: 7, confirm: false }])
  assert.equal(reads, 1)
})

test('old copies are dropped only after confirmation, and old servers show no move controls', async () => {
  await open({ ...doc, canMove: true, leftovers: 2 })
  await click('Delete old copies')
  assert.match(container.textContent, /The 2 old copies will be deleted/)
  assert.equal(moves.length, 0)
  await click('Confirm')
  assert.deepEqual(moves, [{ sequence: 7, confirm: true }])
  await act(async () => root.unmount())
  moveEnabled = false
  await open({ ...doc, canMove: true, leftovers: 2, payerLeft: true, canEdit: false })
  assert.match(container.textContent, /owner of this channel left the team/)
  assert.equal(button('Delete old copies'), undefined)
  assert.equal(button('Move to my place'), undefined)
})

test('a citation can be reviewed only after reading its current publication and saves no new text', async () => {
  const old = [{ id: 'policy', revision: 'old' }]
  const current = [{ id: 'policy', revision: 'new' }]

  latest = {
    ...doc,
    id: 'policy',
    title: 'Returns',
    edition: 'new',
    content: '30 days',
    references: [],
  }
  write = async () => ({ ...doc, sequence: 8, references: current })
  await open({ ...doc, references: old })
  await click('Citations')
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 45)))

  await settle()
  assert.ok(!button('Mark as reviewed'))
  const policy = [...container.querySelectorAll('button')].find((b) =>
    b.textContent.includes('Returns'),
  )

  assert.ok(policy)
  await act(async () => policy.click())
  await settle()
  assert.ok(container.textContent.includes('30 days'))
  await click('Mark as reviewed')
  assert.deepEqual(actions, [
    { version: 1, action: { action: 'review', expectedSequence: 7, references: current } },
  ])
})

test('retrying stale citations in the editor reopens the saved original, not just the catalog', async () => {
  latest = { ...doc, version: 2, sequence: 8, edition: 'current', references: [] }
  await open({ ...doc, edition: 'old', references: [] })
  await click('Citations')
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 45)))
  assert.match(container.textContent, /The document has changed/)
  const before = reads

  await click('Try again')
  assert.ok(reads > before)
  assert.doesNotMatch(container.textContent, /The document has changed/)
  assert.equal(actions.length, 0)
})

test('losing publication rights closes a comparison and restoring them does not reopen it', async () => {
  const original = { ...doc, references: [], edition: 'active' }

  latest = original
  await open(original)
  await click('Citations')
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 45)))
  assert.match(container.textContent, /Published · Title/)
  await render({ ...original, canEdit: false, canPublish: false })
  assert.doesNotMatch(container.textContent, /Published · Title/)
  assert.equal(button('Citations'), undefined)
  await render(original)
  assert.doesNotMatch(container.textContent, /Published · Title/)
  assert.deepEqual(actions, [])
})
