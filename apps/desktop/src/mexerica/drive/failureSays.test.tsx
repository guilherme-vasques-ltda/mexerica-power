// A Drive action that failed says why, once, through the real main-side handler, the real pages and
// the real toast. Requests fail the way Electron's net.fetch fails them. What cannot be known stays
// unsaid, no internal text shows, and a request that outlived its account stays quiet.
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { StoredFile } from '../files/contract'
import type { DriveDoc, DriveOperation } from './contract'
import type { IpcMainInvokeEvent } from 'electron'
import type { ReactNode } from 'react'

const dom = new Window({ url: 'https://app.test/' })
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

const disk = await mkdtemp(join(tmpdir(), 'drive-says-'))
let destination = ''

afterAll(() => rm(disk, { recursive: true, force: true }))
mock.module('electron', () => ({
  app: { getPath: () => disk, getSystemLocale: () => 'en-US', isPackaged: false, on: () => 0 },
  BrowserWindow: {
    fromWebContents: () => null,
    getAllWindows: () => [],
    getFocusedWindow: () => null,
  },
  dialog: { showSaveDialog: async () => ({ canceled: false, filePath: destination }) },
  ipcMain: {},
  net: {},
  safeStorage: {},
  shell: {},
  systemPreferences: { getUserDefault: () => '' },
}))
mock.module('../../hooks/useThisComputer', () => ({ useThisComputer: () => null }))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'ana' }) }))

const { authSession } = await import('../../../electron/auth-session.ts')
const { driveHandler } = await import('../../../electron/mexerica/drive.ts')
const handle = driveHandler((name) => name)
const api = 'https://server.invalid'
const ticket = `${api}/mexerica-storage/objects/ticket`

const doc: DriveDoc = {
  id: 'doc',
  scope: 'personal',
  title: 'Title',
  content: 'alpha',
  folder: '',
  template: false,
  version: 1,
  sequence: 7,
  updatedAt: '2026-01-01T00:00:00Z',
  ownerId: 'ana',
  canEdit: true,
  canManage: true,
  canPublish: true,
  archived: false,
  grants: [],
  versions: [],
  comments: [],
}
const stored = {
  id: 'f'.repeat(24),
  name: 'a.txt',
  folder: '',
  size: 1,
  state: 'ready',
} as StoredFile
/** What the pages have already read when an action fails. */
const read: Record<string, unknown> = {
  capabilities: { botStorageDocuments: true, driveMove: true, driveFolders: true },
  choices: { bots: [], users: [], groups: [] },
  files: { files: [], folders: ['Trips'], canWrite: true },
  list: [],
}
let answered: { status: number }[] = []
const waiting = new Set<object>()

Object.assign(dom, {
  api: {
    mexericaDrive: async (team: string, op: DriveOperation) => {
      if (op.kind in read) return { ok: true, value: read[op.kind] }
      waiting.add(op)
      const answer = structuredClone(
        await handle({} as IpcMainInvokeEvent, team, op).finally(() => waiting.delete(op)),
      )

      if (!answer.ok) answered.push(answer)

      return answer
    },
  },
})

const { t } = await import('../../i18n')
const { toast, toastManager } = await import('../../components/ui/toast')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')
const { readDocument } = await import('./client')
const { CreateDocument } = await import('./CreateDocument')
const { DriveView } = await import('./DriveView')
const { useEditor } = await import('./EditorSession')
const { start } = await import('./library')
const { SaveArtifact } = await import('./SaveArtifact')
const { useDriveLibrary } = await import('./useDriveLibrary')
const { useDriveUpload } = await import('./useDriveUpload')
const { useItemActions } = await import('./useItemActions')
const { WikiWithdrawal } = await import('./WikiWithdrawal')
const shown: string[] = []

toastManager.add = (options) => {
  shown.push([options.title, options.description].filter(Boolean).join(' / '))

  return ''
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 15))
const settle = () =>
  act(async () => {
    do await pause()
    while (waiting.size > 0)
    await pause()
  })

/** Renders `node`, runs each step, and answers everything the person was told. */
async function on(node: ReactNode, ...steps: (() => unknown)[]) {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  shown.length = 0
  await act(async () => root.render(node))
  await settle()
  for (const step of steps) {
    await act(async () => void step())
    await settle()
  }
  const inPage = [...dom.document.querySelectorAll('[role="alert"], .bg-error\\/10')].map(
    (alert) => {
      for (const button of alert.querySelectorAll('button')) button.remove()

      return [...alert.childNodes].map((part) => part.textContent).join(' ')
    },
  )

  await act(async () => root.unmount())
  host.remove()

  return [...shown, ...inPage.map((text) => text.trim()).filter(Boolean)]
}

const press = (label: string) => () => {
  const button = [...dom.document.querySelectorAll('button')].find(
    (each) => each.textContent === label,
  )

  assert.ok(button, `a "${label}" button`)
  button.click()
}

function write(value: string) {
  const field = dom.document.querySelector('form input')

  assert.ok(field)
  Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(field, value)
  field.dispatchEvent(new dom.Event('input', { bubbles: true }))
}

/** Uses a hook the way a page does. */
function using<T>(hook: () => T, node: (value: T) => ReactNode, ...steps: ((now: T) => unknown)[]) {
  let value: T | undefined
  const Page = () => {
    value = hook()

    return node(value)
  }

  return on(createElement(Page), ...steps.map((step) => () => step(value as T)))
}
const nothing = () => null
const noop = () => {}
const editing = (...steps: ((now: ReturnType<typeof useEditor>) => unknown)[]) =>
  using(
    () =>
      useEditor({
        doc,
        teamId: 'team',
        choices: { bots: [], users: [], groups: [] },
        wiki: false,
        onChange: noop,
        onClose: noop,
        onAsk: noop,
      }),
    nothing,
    ...steps,
  )
const place = start('team.drive')
const row = (
  category: 'active' | 'trash',
  ...steps: ((now: ReturnType<typeof useItemActions>) => unknown)[]
) =>
  using(
    () =>
      useItemActions({
        teamId: 'team',
        userId: 'ana',
        location: { ...place, category },
        folders: [],
        canWrite: true,
        onFolder: noop,
        onOpen: noop,
        onShare: noop,
      }),
    (now) => now.dialogs,
    ...steps,
  )
const menu = (now: ReturnType<typeof useItemActions>) =>
  now.rows.fileActions(stored)?.props as Record<'onRename' | 'onMove' | 'onRemove', () => void>
const download = () =>
  using(
    () => useDriveLibrary({ teamId: 'team', userId: 'ana', page: 'team.drive', location: place }),
    nothing,
    ({ onDownload }) => onDownload?.(stored),
  )
const upload = () =>
  using(
    () =>
      useDriveUpload({ teamId: 'team', userId: 'ana', target: { scope: 'personal' }, folder: '' }),
    nothing,
    ({ send }) => send([new File(['x'], 'a.txt')]),
  )
const CHANGE = 'Could not save the change. Try again.'

/** How to do it, what it is titled, and what it says when it does not know why. */
const actions: [
  name: string,
  run: () => Promise<string[]>,
  told: (reason: string) => string,
  unknown: string,
][] = [
  ...(
    [
      ['save', (now) => now.edit({ content: 'beta' }), (now) => now.save()],
      ['publish', (now) => now.update({ action: 'publish', expectedSequence: 7 })],
      ['load the latest version', (now) => now.reload()],
      ['move to own place', (now) => now.move()],
      ['make a copy', (now) => now.duplicate()],
    ] as [string, ...((now: ReturnType<typeof useEditor>) => unknown)[]][]
  ).map(
    ([name, ...steps]) =>
      [
        name,
        () => editing(...steps),
        (reason: string) => `Could not update the document / ${reason}`,
        'Could not update the document / Something went wrong. Try again.',
      ] as (typeof actions)[number],
  ),
  [
    'remove from the Wiki',
    () =>
      on(
        <WikiWithdrawal teamId="team" id="doc" withdrawKey="key" onWithdrawn={noop} />,
        press('Unpublish'),
        () => [...dom.document.querySelectorAll('button')].at(-1)?.click(),
      ),
    (reason) => `Could not update the document / ${reason}`,
    'Could not update the document / Something went wrong. Try again.',
  ],
  [
    'save from a chat',
    () =>
      on(
        <SaveArtifact source="a" teamId="team" title="T" content="c" />,
        press(t('Save to Drive')),
      ),
    (reason) => `Could not save to Drive / ${reason}`,
    'Could not save to Drive / Something went wrong. Try again.',
  ],
  [
    'quote a Wiki page',
    () =>
      on(null, () =>
        readDocument('team', 'doc', 'wiki').catch((error: unknown) =>
          toast.apiError(t('Drive is unavailable.'), error),
        ),
      ),
    (reason) => `Drive is unavailable. / ${reason}`,
    'Drive is unavailable. / Something went wrong. Try again.',
  ],
  [
    'download',
    download,
    (reason) => `Could not download the file / ${reason}`,
    'Could not download the file / Something went wrong. Try again.',
  ],
  [
    'upload',
    upload,
    (reason) => `Could not upload the file / a.txt: ${reason}`,
    'Could not upload the file / a.txt: Check your connection and try again.',
  ],
  [
    'new document',
    () =>
      on(
        <CreateDocument
          teamId="team"
          source={{ kind: 'import', title: 'T', content: 'c' }}
          choices={{ bots: [], users: [], groups: [] }}
          folder=""
          target={null}
          onCreated={noop}
          onClose={noop}
        />,
        press('Create'),
      ),
    (reason) => reason,
    'Could not create the document. Check the folder and your access.',
  ],
  [
    'new folder',
    () =>
      row(
        'active',
        (now) => now.onNewFolder?.(),
        () => write('Work'),
        press('Create'),
      ),
    (reason) => reason,
    CHANGE,
  ],
  [
    'rename',
    () =>
      row(
        'active',
        (now) => menu(now).onRename(),
        () => write('b.txt'),
        press('Save'),
      ),
    (reason) => reason,
    CHANGE,
  ],
  [
    'delete',
    () => row('active', (now) => menu(now).onRemove(), press('Move to the trash')),
    (reason) => reason,
    CHANGE,
  ],
  [
    'restore',
    () =>
      row('trash', (now) =>
        (now.rows.fileActions(stored)?.props as { onClick: () => void }).onClick(),
      ),
    (reason) => `Could not restore the file / ${reason}`,
    'Could not restore the file / Try again.',
  ],
  [
    'export Markdown',
    () =>
      row('active', (now) =>
        (now.rows.documentActions(doc)?.props as { onDownload: () => void }).onDownload(),
      ),
    (reason) => `Could not export Markdown / ${reason}`,
    'Could not export Markdown',
  ],
  [
    'open a document',
    () =>
      on(
        <DriveView
          teamId="team"
          userId="ana"
          page="team.drive"
          documentId="doc"
          onNavigate={noop}
          onOpenConversation={noop}
        />,
      ),
    (reason) => `Could not open this document. ${reason}`,
    'Could not open this document.',
  ],
]

type Failure = (url: string, init?: RequestInit) => Promise<Response>

/** A connection that ends before the whole answer came. */
const cut = (error: unknown) => async () =>
  new Response(new ReadableStream({ pull: (stream) => stream.error(error) }))
const refuse = (status: number, code: string, message: string) => async () =>
  Response.json({ error: { code, message } }, { status })
const offline: Failure = async () => {
  throw new Error('net::ERR_INTERNET_DISCONNECTED')
}
const timeout: Failure = async () => {
  throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
}
const aborted = () => new DOMException('The operation was aborted', 'AbortError')
const INTERNAL =
  /unavailable\b(?!\.)|HTTP|net::|abort|fetch|JSON|E[A-Z]{4,}|server\.invalid|drive-says/

/** What each action says with this server. */
async function told(fail: Failure, some = actions, signedIn = true) {
  const all: Record<string, string> = {}

  for (const [name, run] of some) {
    authSession.use(api, crypto.randomUUID(), 'ana')
    if (!signedIn) authSession.set(null, null)
    queryClient.clear()
    dom.localStorage.clear()
    destination = join(disk, 'a.txt')
    answered = []
    globalThis.fetch = ((url: string, init?: RequestInit) => fail(url, init)) as typeof fetch
    all[name] = (await run()).join(' + ')
    assert.doesNotMatch(all[name], INTERNAL, name)
  }

  return all
}
const each = (say: (action: (typeof actions)[number]) => string) =>
  Object.fromEntries(actions.map((action) => [action[0], say(action)]))
const lost = each(([, , say]) => say('Check your connection and try again.'))

for (const [name, fail] of Object.entries<Failure>({
  'no connection': offline,
  'a timeout': timeout,
  'the time running out halfway through the answer': cut(aborted()),
  'the connection lost halfway through the answer': cut(new Error('net::ERR_NETWORK_CHANGED')),
  'a proxy answering for a stopped server': async () =>
    new Response('<html>Bad gateway</html>', { status: 502 }),
}))
  test(`${name} is what the person reads, once`, async () => {
    assert.deepEqual(await told(fail), lost)
  })

test('what the server answers in words is still what the person reads', async () => {
  const words = await told(refuse(503, 'drive_host_offline', 'English of the server'))
  const why = 'The computer that keeps this document is off. Try again when it is on.'

  assert.deepEqual(
    words,
    each(([, , say]) => say(why)),
  )
})

test('an answer nobody can read is not blamed on the connection where the page can tell', async () => {
  assert.deepEqual(
    await told(async () => new Response('<html>Welcome</html>')),
    each(([, , , unknown]) => unknown),
  )
})

test('a conflict keeps its status, which the editor asks for', async () => {
  const said = await told(
    refuse(409, 'drive_version_conflict', 'Conflict'),
    actions.filter(([name]) => name === 'save'),
  )

  assert.deepEqual(said, { save: 'The document has changed. Check the latest version.' })
  assert.deepEqual(
    answered.map(({ status }) => status),
    [409],
  )
})

/** The server signs the link, and what happens to the bytes themselves is `fail`. */
const transfer =
  (fail: Failure): Failure =>
  async (url, init) =>
    url === ticket
      ? fail(url, init)
      : Response.json(init?.method === 'POST' ? { upload: { url: ticket } } : { url: ticket })
const moving = actions.filter(([name]) => name === 'download' || name === 'upload')

test('a transfer that breaks off says so, and leaves no file behind', async () => {
  const reason = { download: lost.download, upload: lost.upload }

  for (const fail of [offline, timeout])
    assert.deepEqual(await told(transfer(fail), moving), reason)
  // An upload has no answer to wait for: only a download can lose its bytes halfway.
  for (const error of [aborted(), new Error('net::ERR_CONNECTION_RESET')])
    assert.deepEqual(await told(transfer(cut(error)), [moving[0]!]), { download: lost.download })
  assert.deepEqual(await readdir(disk), [])
})

test('an upload refused with words during the transfer says them, not the connection', async () => {
  const busy = refuse(503, 'storage_busy', 'Too many uploads at once. Try again.')
  const { upload: said } = await told(transfer(busy), moving)

  assert.equal(said, 'Could not upload the file / a.txt: Too many uploads at once. Try again.')
})

test('a file that cannot be written is not blamed on the connection, nor is its path shown', async () => {
  const sent = transfer(async () => new Response('bytes'))
  const run = () => {
    destination = join(disk, 'gone', 'a.txt')

    return download()
  }
  const [name, , , unknown] = moving[0]!

  assert.deepEqual(await told(sent, [[name, run, (reason) => reason, unknown]]), {
    download: unknown,
  })
})

test('an action that outlived its account says nothing of it', async () => {
  // A form keeps its own sentence, until the window reloads into the next account.
  const forms = new Set([
    'new document',
    'new folder',
    'rename',
    'delete',
    'restore',
    'export Markdown',
    'open a document',
  ])
  const quiet = each(([name, , , unknown]) => (forms.has(name) ? unknown : ''))

  for (const next of ['another', null]) {
    const leave: Failure = async () => {
      authSession.set(next, next && 'bia')

      return Response.json({ error: { code: 'x', message: 'Of Ana.' } }, { status: 403 })
    }

    assert.deepEqual(await told(leave), quiet)
    assert.deepEqual(await told(transfer(leave), moving), { download: '', upload: '' })
  }
  assert.deepEqual(await told(offline, actions, false), quiet, 'signed out already')
})
