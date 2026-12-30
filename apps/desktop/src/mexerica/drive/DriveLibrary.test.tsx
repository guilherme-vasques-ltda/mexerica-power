// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import type { DrivePage } from '../../lib/teamOverviewNav'
import type { DriveDoc, DriveOperation, EditorProps, PublicLink } from './contract'
import type { ReactNode } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  localStorage: dom.localStorage,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
notifyManager.setScheduler(queueMicrotask)

const calls: DriveOperation[] = []
const messages: string[] = []
const chats: string[] = []
const doc: DriveDoc = {
  id: 'doc',
  scope: 'personal',
  title: 'Draft',
  folder: '',
  ownerId: 'owner',
  version: 2,
  sequence: 7,
  updatedAt: '2026-01-02',
  template: true,
  archived: false,
  canManage: true,
  canEdit: true,
  canPublish: true,
  content: '# One',
  comments: [],
  grants: [],
  versions: [],
}
const snapshot = {
  ...doc,
  edition: 'first',
  sequence: undefined,
  scope: 'team',
  title: 'Published text',
  version: 1,
  publishedVersion: 1,
  template: false,
  canEdit: false,
}
const file = {
  id: 'file',
  name: 'Plan.pdf',
  folder: 'Projects',
  size: 4,
  state: 'ready',
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
}
let withdrawKey: string | undefined
let withdrawn = false
let enabled = true
let checkFailure: number | undefined
let outage = false
let saved = false
let uploaded = false
let openChat: (key: string) => void
let ownPlace = false
let chooseHost = false
let placed: Partial<DriveDoc> = {}
let readFailure: string | undefined
let createFailure: string | undefined
let account = 'owner'
let browserFailure = 0
let filesFailure = false
let folders = false
let copies = false
let refusedCopy: string | undefined
let links: PublicLink[] | undefined
let review = false
let railListing = false
let writable = false
let refused: string | undefined
let offline = false
let browserMissing = false
let pendingFiles: Promise<unknown> | undefined

const refusal = (code: string) =>
  `__ATLAS_API_ERROR__${JSON.stringify({ message: 'refused', code })}`

function respond(op: DriveOperation) {
  switch (op.kind) {
    case 'fileInfo':
      return file
    case 'capabilities':
      return {
        botStorageDocuments: enabled,
        ...(ownPlace ? { driveOwnPlace: true } : {}),
        ...(folders ? { driveFolders: true } : {}),
        ...(copies ? { driveCopy: true } : {}),
        ...(links ? { drivePublicLinks: true, driveReviews: true } : {}),
      }
    case 'browser':
      return { available: true }
    case 'hosts':
      return {
        hosts: [
          { id: 'mac', label: 'Mac da Ana', state: 'ready' },
          { id: 'old', label: 'Notebook', state: 'outdated' },
        ],
      }
    case 'choices':
      return { bots: [{ id: 'owned', name: 'Bot' }], users: [], groups: [] }
    case 'list':
      return op.wiki && withdrawn ? [] : [op.wiki ? snapshot : doc]
    case 'access':
      return op.wiki
        ? { id: doc.id, title: snapshot.title, withdrawKey: 'key' }
        : {
            id: doc.id,
            title: doc.title,
            sequence: 7,
            version: 2,
            publishedVersion: 1,
            grants: [{ kind: 'bot', id: 'owned', role: 'reader' }],
          }
    case 'change':
      return { ...doc, grants: [] }
    case 'read':
      return op.version === 'wiki' ? { ...snapshot, withdrawKey } : { ...doc, ...placed }
    case 'withdraw':
      withdrawn = true

      return { ok: true }
    case 'create':
      return { ...doc, ...op.input, id: 'new' }
    case 'files':
      if (railListing)
        return {
          canWrite: writable,
          folders:
            op.folder === ''
              ? ['Empty folder', 'Projects']
              : op.folder === 'Projects'
                ? ['2026']
                : [],
          files: op.folder === 'Projects/2026' ? [{ ...file, folder: op.folder }] : [],
        }

      return op.folder
        ? { canWrite: true, folders: [], files: uploaded ? [file] : [] }
        : {
            canWrite: false,
            folders: ['Projects'],
            files: [{ ...file, folder: '', state: 'unavailable' }],
          }
    case 'trash':
      return {
        canWrite: writable,
        folders: [],
        files: [{ ...file, trashedAt: '2026-01-03', purgeAfter: '2026-02-02' }],
      }
    case 'review':
      return {
        review: review
          ? {
              id: 'receipt',
              source: { title: 'Original', revision: 4, approved: false, edited: true },
              invitedAt: '2026-12-20T15:00:00Z',
              openedAt: '2026-12-21T15:00:00Z',
              version: 2,
              expiresAt: '2026-12-31',
              url: 'https://server.example/review/once',
            }
          : null,
      }
    case 'reviewAction':
      review = op.change.action === 'invite'

      return { ok: true }
    case 'publicLinks':
      return { links }
    case 'createPublicLink':
      links = [...links!, { ...op.link, id: 'link', url: 'https://server.example/public/secret' }]

      return {}
    case 'deletePublicLink':
      links = links!.filter((link) => link.id !== op.id)

      return {}
    case 'changeFile':
    case 'copyFile':
    case 'trashFile':
    case 'restoreFile':
    case 'createFolder':
    case 'renameFolder':
    case 'deleteFolder':
      return {}
    case 'upload':
      uploaded = true

      return
    case 'download':
      return saved
    default:
      throw new Error('Unexpected request')
  }
}
Object.assign(dom, {
  api: {
    mexericaDrive: async (teamId: string, op: DriveOperation) => {
      if (op.kind === 'capabilities') assert.equal(teamId, '')
      else assert.ok(teamId === 'team' || teamId === 'other')
      calls.push(op)
      if (op.kind === 'capabilities' && checkFailure !== undefined)
        return { ok: false, status: checkFailure, message: 'unavailable' }
      if (op.kind === 'browser' && (browserFailure || browserMissing || teamId === 'other'))
        return { ok: false, status: browserFailure || 404, message: 'unavailable' }
      if (op.kind === 'files' && filesFailure)
        return { ok: false, status: 503, message: 'unavailable' }
      if (offline && op.kind === 'changeFile') return { ok: false, status: 0, message: 'offline' }
      if (op.kind === 'copyFile' && op.id === refusedCopy)
        return { ok: false, status: 409, message: refusal('storage_file_unavailable') }
      if (refused && op.kind === 'renameFolder')
        return { ok: false, status: 409, message: refusal(refused) }
      if (op.kind === 'files' && pendingFiles) return { ok: true, value: await pendingFiles }
      if (outage && op.kind === 'read') return { ok: false, status: 503, message: 'unavailable' }
      if (readFailure && op.kind === 'read')
        return { ok: false, status: 503, message: refusal(readFailure) }
      if (createFailure && op.kind === 'create')
        return { ok: false, status: 503, message: refusal(createFailure) }
      if (chooseHost && op.kind === 'create' && !op.input.host)
        return { ok: false, status: 409, message: refusal('drive_choose_host') }

      return { ok: true, value: respond(op) }
    },
  },
})

mock.module('../../hooks/useCurrentUser', () => ({
  useCurrentUser: () => (account ? { id: account } : null),
}))
mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: ({ children }: { children: string }) => <div>{children}</div>,
}))
mock.module('../../components/channels/botChannel', () => ({
  openBotChannel: (team: string, bot: string, open: typeof openChat) => {
    assert.deepEqual([team, bot], ['team', 'owned'])
    openChat = open
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    success: (text: string) => messages.push(text),
    error: (text: string) => messages.push(text),
    apiError: (text: string) => messages.push(text),
  },
}))
mock.module('../../components/Modal', () => ({
  Modal: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div>{children}</div> : null,
}))
mock.module('../../components/ConfirmDialog', () => ({
  ConfirmDialog: ({
    open,
    onConfirm,
    description,
  }: {
    open: boolean
    onConfirm: () => void
    description: string
  }) =>
    open ? (
      <div>
        {description}
        <button onClick={onConfirm}>Confirm</button>
      </div>
    ) : null,
}))
mock.module('../files/BotFiles', () => ({ BotFilesView: () => null }))
mock.module('../files/use-bot-files', () => ({ useStorageCapabilities: () => ({ quota: false }) }))
mock.module('./Editor', () => ({
  Editor: ({ doc, wiki, onAsk, onClose }: EditorProps) => (
    <article>
      {wiki ? 'Wiki' : 'Document'} {doc.title}
      <button onClick={() => onAsk('owned', 'Explain\n\n> One')}>Ask</button>
      <button onClick={onClose}>Close</button>
    </article>
  ),
}))

const { createRoot } = await import('react-dom/client')
const { channelSeed, consumeChannelSeed } = await import('../../components/channels/channelSeed')
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { DriveView } = await import('./DriveView')
const { WorkspaceRowLinkContext } = await import('../../lib/workspaceRowLink')
const { DRIVE_LINK } = await import('./contract')
const { useDriveBrowser } = await import('./browser')
const container = dom.document.createElement('div')

dom.document.body.append(container)
let root: ReturnType<typeof createRoot>

function Pane({
  initial,
  rail,
  teamId = 'team',
  userId = 'owner',
}: {
  initial: DrivePage
  rail?: boolean
  teamId?: string
  userId?: string
}) {
  const [route, navigate] = useState({ page: initial, id: '' })

  return (
    <DriveView
      teamId={teamId}
      userId={userId}
      page={route.page}
      rail={rail}
      documentId={route.id}
      onNavigate={(page, id = '') => navigate({ page, id })}
      onOpenConversation={(id) => chats.push(id)}
    />
  )
}

async function render(initial: DrivePage = 'team.drive') {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<Pane initial={initial} />))
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  dom.localStorage.removeItem('mexerica.drive.view')
  consumeChannelSeed('chat')
  enabled = true
  checkFailure = undefined
  outage = false
  withdrawKey = undefined
  withdrawn = false
  saved = false
  uploaded = false
  ownPlace = false
  chooseHost = false
  placed = {}
  readFailure = undefined
  createFailure = undefined
  account = 'owner'
  browserFailure = 0
  filesFailure = false
  folders = false
  copies = false
  refusedCopy = undefined
  review = false
  links = undefined
  railListing = false
  writable = false
  refused = undefined
  offline = false
  browserMissing = false
  pendingFiles = undefined
  calls.length = 0
  messages.length = 0
  chats.length = 0
})

const button = (text: string) =>
  [...container.querySelectorAll('button')].find((item) => item.textContent?.startsWith(text))
const click = (text: string) =>
  act(async () => {
    const item = button(text)

    assert.ok(item, `Missing ${text} in ${container.textContent}`)
    item.click()
  })

function Browser({ teamId = 'team', userId = 'owner' }: { teamId?: string; userId?: string }) {
  const { available } = useDriveBrowser(teamId, userId)

  return (
    <>
      {available && <button aria-label="Drive" />}
      <Pane initial="team.drive" rail teamId={teamId} userId={userId} />
    </>
  )
}

async function openRail() {
  railListing = true
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<Browser />))
}

const inPage = <T extends Element = HTMLElement>(selector: string) => [
  ...(dom.document.querySelectorAll(selector) as unknown as T[]),
]

async function menu(name: string) {
  const trigger = inPage(`[aria-label="Actions for ${name}"]`)[0]

  assert.ok(trigger, `Missing menu of ${name}`)
  await act(async () => trigger.click())

  return inPage('[role="menuitem"]').map((item) => item.textContent)
}

async function pick(label: string) {
  const item = inPage('[role="menuitem"]').find((entry) => entry.textContent === label)

  assert.ok(item, `Missing ${label}`)
  await act(async () => item.click())
}

async function type(value: string) {
  const input = inPage<HTMLInputElement>('input[aria-invalid]')[0]!

  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
      input,
      value,
    )
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

const changes = () =>
  calls.filter((op) => /Folder$|File$|^change$|^upload$/u.test(op.kind)) as unknown[]

test('the rail and deep link are unavailable until the scoped browser is confirmed', async () => {
  browserMissing = true
  await openRail()
  assert.equal(container.querySelector('button[aria-label="Drive"]'), null)
  assert.match(container.textContent, /Drive is unavailable/)
  assert.ok(!calls.some((op) => ['files', 'list'].includes(op.kind)))
  browserMissing = false
  await click('Retry')
  assert.ok(container.querySelector('button[aria-label="Drive"]'))
  assert.ok(button('Projects'))
})

test('from the rail, documents open in the editor and the path is walked by keyboard focus', async () => {
  await openRail()
  await click('Draft')
  assert.match(container.textContent, /Document Draft/)
  await click('Close')
  await click('Projects')
  assert.equal(dom.document.activeElement?.textContent, 'Projects')
  await click('2026')
  assert.equal(dom.document.activeElement?.textContent, '2026')
  assert.ok(container.querySelector('button[aria-label="Download Plan.pdf"]'))
  await click('Back')
  await click('All folders')
  assert.ok(button('Projects'))
})

async function pressLabel(label: string) {
  const element = inPage(`button[aria-label="${label}"]`)[0]

  assert.ok(element, label)
  await act(async () => element.click())

  return element
}

test('Grid and List keep the open folder, the selected order and the preferred view', async () => {
  await openRail()
  assert.equal(inPage('[aria-label="Grid"]')[0].getAttribute('aria-pressed'), 'true')
  assert.match(container.textContent, /3 items/)
  await pressLabel('Sort by Name')
  await pick('Name (Z–A)')
  await pressLabel('List')
  assert.equal(dom.localStorage.getItem('mexerica.drive.view'), 'list')
  assert.match(container.querySelector('li')!.textContent, /^Projects/)
  await click('Draft')
  await click('Close')
  assert.equal(inPage('[aria-label="List"]')[0].getAttribute('aria-pressed'), 'true')
  await click('Projects')
  await pressLabel('Grid')
  assert.equal(inPage('[aria-current="location"]')[0].textContent, 'Projects')
  assert.match(container.textContent, /1 item/)
  assert.equal(changes().length, 0)
})

test('size and date order use the metadata without mixing folders into the files', async () => {
  pendingFiles = Promise.resolve({
    canWrite: true,
    folders: ['Projects'],
    files: [
      { ...file, folder: '' },
      { ...file, folder: '', id: 'b', name: 'Larger.zip', size: 9, updatedAt: '2025-10-01' },
    ],
  })
  await openRail()
  const names = () =>
    inPage('li').map((item) => item.querySelector('[title]')?.getAttribute('title'))

  await pressLabel('Sort by Name')
  await pick('Size')
  assert.deepEqual(names(), ['Projects', 'Larger.zip', 'Plan.pdf', 'Draft'])
  await pressLabel('Sort by Size')
  await pick('Last modified')
  assert.deepEqual(names(), ['Projects', 'Draft', 'Plan.pdf', 'Larger.zip'])
  assert.equal(calls.filter((op) => op.kind === 'files').length, 1)
})

test('only an inspected folder reads its contents, and Escape returns focus without opening it', async () => {
  await openRail()
  const foldersRead = () => calls.flatMap((op) => (op.kind === 'files' ? [op.folder] : []))

  assert.deepEqual(foldersRead(), [''])
  const trigger = await pressLabel('Details of Projects')
  const panel = inPage('aside')[0]

  assert.deepEqual(foldersRead(), ['', 'Projects'])
  assert.match(panel.textContent!, /1 item.*2026/)
  await pressLabel('Refresh')
  assert.deepEqual(foldersRead().slice(2).sort(), ['', 'Projects'])
  assert.equal(inPage('[aria-current="location"]')[0].textContent, 'All folders')
  await act(async () => {
    panel.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as unknown as Event,
    )
  })
  assert.equal(inPage('aside').length, 0)
  assert.equal(dom.document.activeElement, trigger)
  await pressLabel('Details of Draft')
  assert.match(inPage('aside')[0].textContent!, /OwnerYou.*Version2.*AccessEditor/)
  assert.equal(
    calls.some((op) => op.kind === 'read'),
    false,
  )
  await click('Projects')
  assert.equal(inPage('aside').length, 0)
  await click('2026')
  await pressLabel('Details of Plan.pdf')
  assert.match(inPage('aside')[0].textContent!, /PDF.*4 B/)
  assert.ok(!calls.some((op) => op.kind === 'download'))
  assert.deepEqual(changes(), [])
})

test('a failed preview can retry and is removed along with Drive access', async () => {
  await openRail()
  filesFailure = true
  await pressLabel('Details of Projects')
  assert.match(inPage('aside')[0].textContent!, /Some items could not be loaded/)
  assert.doesNotMatch(inPage('aside')[0].textContent!, /Nothing in this folder/)
  filesFailure = false
  await click('Retry')
  assert.match(inPage('aside')[0].textContent!, /2026/)
  browserFailure = 403
  await act(async () => {
    await queryClient.refetchQueries({
      queryKey: [...queryKeys.team('team'), 'drive', 'owner', 'browser'],
    })
  })
  assert.equal(inPage('aside').length, 0)
  assert.doesNotMatch(container.textContent, /Projects|2026/)
})

test('an older server keeps document creation and import in New, without folder creation', async () => {
  writable = true
  await openRail()
  await click('New')
  assert.deepEqual(
    inPage('[role="menuitem"]').map((item) => item.textContent),
    ['New document', 'Import .md or .txt'],
  )
  await pick('New document')
  assert.ok(button('Create'))
})

test('someone who can only read sees no way to change the place', async () => {
  folders = true
  await openRail()
  for (const action of ['New', 'New folder', 'Upload file', 'New document', 'Import'])
    assert.equal(button(action), undefined, action)
  assert.equal(inPage('[aria-label="Actions for Projects"]').length, 0)
  await click('Empty folder')
  assert.match(container.textContent, /Nothing in this folder/)
  assert.equal(button('New folder'), undefined)
  await click('Back')
  await click('Projects')
  await click('2026')
  assert.deepEqual(await menu('Plan.pdf'), ['Download'])
})

test('a server from before folders shows files actions, and nothing about folders', async () => {
  writable = true
  await openRail()
  assert.ok(button('Upload file'))
  assert.equal(button('New folder'), undefined)
  assert.equal(inPage('[aria-label="Actions for Projects"]').length, 0)
  await click('Projects')
  await click('2026')
  assert.deepEqual(await menu('Plan.pdf'), ['Download', 'Rename', 'Move', 'Move to the trash'])
})

test('seeded folders are locked as sources, accept uploads and leave personal names editable', async () => {
  folders = true
  pendingFiles = Promise.resolve({
    canWrite: true,
    folders: ['Images', 'Documents'],
    lockedFolders: ['Images'],
    files: [],
  })
  await openRail()
  assert.equal(inPage('[aria-label="Locked folder"]').length, 1)
  assert.equal(button('Images')!.hasAttribute('draggable'), false)
  assert.equal(inPage('[aria-label="Select Images"]').length, 0)
  assert.equal(inPage('[aria-label="Actions for Images"]').length, 0)
  await transfer([new File(['a'], 'fruit.png')]).fire('drop', button('Images')!)
  assert.deepEqual(
    calls.flatMap((op) => (op.kind === 'upload' ? [op.folder] : [])),
    ['Images'],
  )
  assert.deepEqual(await menu('Documents'), ['Open', 'Rename', 'Move', 'Delete'])
})

test('a server that does not say which folders it made locks none of them', async () => {
  folders = true
  pendingFiles = Promise.resolve({ canWrite: true, folders: ['Imagens'], files: [] })
  await openRail()
  assert.equal(inPage('[aria-label="Locked folder"]').length, 0)
  assert.deepEqual(await menu('Imagens'), ['Open', 'Rename', 'Move', 'Delete'])
})

test('linked folders of a Bot cannot be renamed, moved or removed even under artifacts', async () => {
  folders = true
  pendingFiles = Promise.resolve({ canWrite: true, folders: ['Reports'], files: [] })
  root = createRoot(container as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <DriveView
        teamId="team"
        userId="owner"
        page="team.drive"
        documentId=""
        rail
        link={JSON.stringify(['bot', 'owned', 'artifacts', null])}
        onNavigate={() => {}}
        onOpenConversation={() => {}}
      />,
    ),
  )
  assert.equal(inPage('[aria-label="Locked folder"]').length, 1)
  assert.equal(inPage('[aria-label="Actions for Reports"]').length, 0)
  assert.equal(button('Reports')!.hasAttribute('draggable'), false)
  assert.equal(inPage('[aria-label="Select Reports"]').length, 0)
})

test('copying an internal link grants no access and opening one fetches details without downloading', async () => {
  folders = true
  pendingFiles = Promise.resolve({
    canWrite: true,
    folders: ['Images'],
    lockedFolders: ['Images'],
    fileLinks: true,
    files: [{ ...file, folder: '' }],
  })
  const copied: string[] = []
  const context = {
    linkForRow: ({ filter }: { filter?: unknown }) => String(filter),
    copyLink: async (href: string) => {
      copied.push(href)
    },
    openInChat: () => {},
  }

  root = createRoot(container as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <WorkspaceRowLinkContext.Provider value={context}>
        <Browser />
      </WorkspaceRowLinkContext.Provider>,
    ),
  )
  assert.deepEqual(await menu('Images'), ['Open', 'Share', 'Copy link'])
  await pick('Copy link')
  assert.equal(copied[0], DRIVE_LINK + JSON.stringify(['personal', 'owner', 'Images', null]))
  await menu('Draft')
  await pick('Copy link')
  assert.equal(copied[1], 'browse:doc')
  await menu('Plan.pdf')
  await pick('Share')
  assert.match(container.textContent, /Only you can open this link/)
  await click('Copy link')
  assert.equal(copied[2], DRIVE_LINK + JSON.stringify(['personal', 'owner', null, 'file']))
  assert.deepEqual(changes(), [])
  const open = async (link: string) =>
    act(async () =>
      root.render(
        <DriveView
          teamId="team"
          userId="owner"
          page="team.drive"
          documentId=""
          rail
          link={link}
          onNavigate={() => {}}
          onOpenConversation={() => {}}
        />,
      ),
    )

  await open(copied[2]!.slice(DRIVE_LINK.length))
  assert.match(container.textContent, /Plan.pdf/)
  assert.ok(!calls.some((op) => op.kind === 'download'))
  await click('Download')
  assert.equal(calls.filter((op) => op.kind === 'download').length, 1)
  await open(JSON.stringify(['personal', 'somebody-else', null, 'file']))
  assert.match(container.textContent, /Not available/)
  assert.doesNotMatch(container.textContent, /Plan.pdf/)
  assert.equal(calls.filter((op) => op.kind === 'fileInfo').length, 1)
})

test('a file, a document and a whole folder are duplicated beside the original', async () => {
  folders = true
  copies = true
  writable = true
  await openRail()
  await menu('Projects')
  await pick('Duplicate')
  const space = { scope: 'personal' }

  assert.deepEqual(changes(), [
    { kind: 'createFolder', target: space, folder: 'Projects (2)' },
    { kind: 'createFolder', target: space, folder: 'Projects (2)/2026' },
    { kind: 'copyFile', target: space, id: 'file', folder: 'Projects (2)/2026' },
  ])
  await menu('Draft')
  await pick('Duplicate')
  assert.deepEqual(
    calls.flatMap((op) => (op.kind === 'create' ? [op.input] : [])),
    [{ scope: 'personal', title: 'Copy of Draft', folder: '', template: true, content: '# One' }],
  )
  calls.length = 0
  await click('Projects')
  await click('2026')
  await menu('Plan.pdf')
  await pick('Duplicate')
  assert.deepEqual(changes(), [
    { kind: 'copyFile', target: space, id: 'file', folder: 'Projects/2026' },
  ])
  assert.deepEqual(messages, ['Done', 'Done', 'Done'])
})

test('a folder that is only partly copied names what stayed behind', async () => {
  folders = true
  copies = true
  writable = true
  refusedCopy = 'file'
  await openRail()
  await menu('Projects')
  await pick('Duplicate')
  assert.deepEqual(messages, ['Plan.pdf'])
})

test('without a server that copies, only documents are duplicated', async () => {
  folders = true
  writable = true
  await openRail()
  assert.ok(!(await menu('Projects')).includes('Duplicate'))
  await act(async () => root.unmount())
  await openRail()
  assert.ok((await menu('Draft')).includes('Duplicate'))
})

async function openLinked(document = false) {
  const { PublicLinks } = await import('./PublicLinks')

  const copied: string[] = []

  railListing = true
  root = createRoot(container as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <WorkspaceRowLinkContext.Provider
        value={{
          linkForRow: ({ filter }: { filter?: unknown }) => String(filter),
          copyLink: async (href: string) => {
            copied.push(href)
          },
          openInChat: () => {},
        }}
      >
        {document ? (
          <PublicLinks
            teamId="team"
            userId="owner"
            item={{ type: 'document', target: { scope: 'personal' }, doc }}
          />
        ) : (
          <Browser />
        )}
      </WorkspaceRowLinkContext.Provider>,
    ),
  )

  return copied
}

test('preview the exact document, explicitly create a review link, copy and revoke without public reading', async () => {
  folders = true
  writable = true
  links = []
  const copied = await openLinked(true)

  assert.match(container.textContent, /Review link/)
  assert.ok(!calls.some((op) => op.kind === 'reviewAction'))
  await click('Preview · v2')
  assert.match(container.textContent, /# One/)
  await click('Create public link · v2')
  assert.match(container.textContent, /Project v4 · Original · Edited · Not approved/u)
  assert.match(container.textContent, /Invitation created/u)
  assert.match(container.textContent, /Link accessed/u)
  assert.match(container.textContent, /does not prove who read/u)
  await click('Copy link to version 2')
  assert.deepEqual(copied, ['https://server.example/review/once'])
  await click('Turn off link')
  assert.equal(review, false)
  assert.deepEqual(links, [])
})

test('a public link is made by choice, marks the item, and is turned off in Share', async () => {
  folders = true
  writable = true
  links = []
  const copied = await openLinked()
  const marks = () => container.querySelectorAll('[aria-label="Public link"]').length

  await menu('Projects')
  await pick('Share')
  assert.match(
    container.textContent,
    /Anyone with the link can open it, without signing in to Mexerica\./,
  )
  assert.match(container.textContent, /including what is added later/)
  assert.equal(marks(), 0)
  assert.ok(!calls.some((op) => op.kind === 'createPublicLink'))
  await click('Create public link')
  assert.deepEqual(
    calls.find((op) => op.kind === 'createPublicLink'),
    {
      kind: 'createPublicLink',
      target: { scope: 'personal' },
      link: { kind: 'folder', item: 'Projects' },
    },
  )
  assert.equal(marks(), 1)
  assert.match(container.textContent, /Copy public link/)
  await click('Copy public link')
  assert.deepEqual(copied, ['https://server.example/public/secret'])
  await click('Turn off link')
  assert.equal(marks(), 0)
  assert.match(container.textContent, /Create public link/)
})

test('an item inside a public folder says so, and an old server offers no public link', async () => {
  folders = true
  writable = true
  links = [{ kind: 'folder', item: 'Projects', id: 'link', url: 'https://server.example/x' }]
  await openLinked()
  await click('Projects')
  await menu('2026')
  await pick('Share')
  assert.match(container.textContent, /also opens with the public link of the folder Projects/)
  await act(async () => root.unmount())
  review = false
  links = undefined
  queryClient.clear()
  await openLinked()
  await menu('Projects')
  await pick('Share')
  assert.doesNotMatch(container.textContent, /public link/i)
})

test('a new folder is made in the open one, and a taken or invalid name is refused first', async () => {
  folders = true
  writable = true
  await openRail()
  await click('Projects')
  await click('New')
  await pick('New folder')
  await type('2026')
  assert.match(container.textContent, /already exists here/)
  assert.equal(button('Create')?.disabled, true)
  await type('a/b')
  assert.equal(button('Create')?.disabled, true)
  await type(' Clientes ')
  await click('Create')
  assert.deepEqual(changes(), [
    { kind: 'createFolder', target: { scope: 'personal' }, folder: 'Projects/Clientes' },
  ])
  assert.equal(calls.filter((op) => op.kind === 'files' && op.folder === 'Projects').length, 2)
})

test('a folder is renamed, says why it could not be, moves and is deleted after a yes', async () => {
  folders = true
  writable = true
  const target = { scope: 'personal' }

  await openRail()
  await click('Projects')
  assert.deepEqual(await menu('2026'), ['Open', 'Rename', 'Move', 'Delete'])
  refused = 'storage_folder_exists'
  await pick('Rename')
  await type('2027')
  await click('Save')
  assert.match(container.textContent, /already exists here/)
  refused = undefined
  await type('2028')
  await click('Save')
  await menu('2026')
  await pick('Move')
  assert.equal(button('Move here')?.disabled, false)
  await click('Move here')
  await menu('2026')
  await pick('Delete')
  assert.match(container.textContent, /files go to the trash and its documents are archived/)
  assert.equal(changes().length, 3)
  await click('Confirm')
  assert.deepEqual(changes(), [
    { kind: 'renameFolder', target, folder: 'Projects/2026', to: 'Projects/2027' },
    { kind: 'renameFolder', target, folder: 'Projects/2026', to: 'Projects/2028' },
    { kind: 'renameFolder', target, folder: 'Projects/2026', to: '2026' },
    { kind: 'deleteFolder', target, folder: 'Projects/2026' },
  ])
})

test('a document keeps its text when renamed, and is archived at the sequence just read', async () => {
  await openRail()
  assert.deepEqual(await menu('Draft'), [
    'Open',
    'Export Markdown (.md)',
    'Rename',
    'Move',
    'Duplicate',
    'Share',
    'Archive',
  ])
  await pick('Rename')
  await type('Final')
  await click('Save')
  await menu('Draft')
  await pick('Archive')
  await click('Confirm')
  assert.deepEqual(changes(), [
    {
      kind: 'change',
      id: 'doc',
      version: 2,
      change: { action: 'edit', title: 'Final', folder: '', template: true, content: '# One' },
    },
    { kind: 'change', id: 'doc', version: 2, change: { action: 'archive', expectedSequence: 7 } },
  ])
})

function transfer(files: File[] = []) {
  const types = files.length ? ['Files'] : []
  const data = {
    types,
    items: [] as unknown[],
    files,
    dropEffect: '',
    setData: (kind: string) => types.push(kind),
  }

  return {
    data,
    async fire(name: string, element: HTMLElement | NonNullable<ReturnType<typeof button>>) {
      const event = new dom.Event(name, { bubbles: true, cancelable: true })

      Object.defineProperty(event, 'dataTransfer', { value: data })
      await act(async () => {
        ;(element as HTMLElement).dispatchEvent(event as unknown as Event)
      })
    },
  }
}

test('each group of computer files goes to the targeted folder or the open background, once', async () => {
  writable = true
  await openRail()
  await click('Projects')
  const drag = transfer([new File(['a'], 'a.txt'), new File(['b'], 'b.txt')])
  const destination = button('2026')!

  await drag.fire('dragover', destination)
  assert.equal(drag.data.dropEffect, 'copy')
  assert.ok(destination.closest('li')!.hasAttribute('data-drop-target'))
  await drag.fire('drop', destination)
  assert.equal(inPage('[data-drop-target]').length, 0)
  await transfer([new File(['c'], 'c.txt')]).fire('drop', inPage('ul')[0])
  await transfer([new File(['d'], 'd.txt')]).fire('drop', button('All folders')!)
  assert.deepEqual(
    calls.flatMap((op) => (op.kind === 'upload' ? [[op.folder, op.name]] : [])),
    [
      ['Projects/2026', 'a.txt'],
      ['Projects/2026', 'b.txt'],
      ['Projects', 'c.txt'],
      ['', 'd.txt'],
    ],
  )
  assert.deepEqual(messages, ['2 files uploaded', 'File uploaded', 'File uploaded'])
})

test('what is dropped on a layer opened over the Drive never goes to the folder behind it', async () => {
  writable = true
  await openRail()
  await click('Projects')
  await click('2026')
  await menu('Plan.pdf')
  const item = inPage('[role="menuitem"]')[0]!

  assert.equal(container.contains(item as never), false)
  const drag = transfer([new File(['a'], 'a.txt')])

  await drag.fire('dragover', item)
  assert.equal(drag.data.dropEffect, 'none')
  await drag.fire('drop', item)
  assert.deepEqual(changes(), [])
})

function listedFiles() {
  pendingFiles = Promise.resolve({
    canWrite: true,
    folders: ['Target'],
    files: [
      { ...file, folder: '', id: 'a', name: 'A.txt' },
      { ...file, folder: '', id: 'b', name: 'B.txt' },
      { ...file, folder: '', id: 'c', name: 'C.txt' },
    ],
  })
}

test('a selection moves together in List, without opening or downloading a file', async () => {
  listedFiles()
  await openRail()
  await pressLabel('List')
  await act(async () => inPage('[aria-label="Select A.txt"]')[0].click())
  await act(async () => {
    button('C.txt')!.dispatchEvent(new dom.MouseEvent('click', { bubbles: true, shiftKey: true }))
  })
  assert.match(container.textContent, /3 selected/)
  const drag = transfer()

  await drag.fire('dragstart', button('B.txt')!)
  await drag.fire('dragover', button('Target')!)
  assert.equal(drag.data.dropEffect, 'move')
  await drag.fire('drop', button('Target')!)
  assert.deepEqual(
    changes(),
    ['a', 'b', 'c'].map((id) => ({
      kind: 'changeFile',
      id,
      folder: 'Target',
      target: { scope: 'personal' },
    })),
  )
  assert.ok(!calls.some((op) => op.kind === 'download'))
  assert.doesNotMatch(container.textContent, /3 selected/)
})

test('a single document can be dragged in Grid and a folder cannot be dropped into itself', async () => {
  writable = true
  folders = true
  await openRail()
  const drag = transfer()

  await drag.fire('dragstart', button('Projects')!)
  await drag.fire('dragover', button('Projects')!)
  assert.equal(drag.data.dropEffect, 'none')
  await drag.fire('drop', button('Projects')!)
  assert.deepEqual(changes(), [])
  const docDrag = transfer()

  await docDrag.fire('dragstart', button('Draft')!)
  await docDrag.fire('drop', button('Projects')!)
  assert.deepEqual(changes(), [
    {
      kind: 'change',
      id: 'doc',
      version: 2,
      change: {
        action: 'edit',
        title: 'Draft',
        folder: 'Projects',
        template: true,
        content: '# One',
      },
    },
  ])
})

test('read-only and foreign drags never trigger a write or download', async () => {
  await openRail()
  assert.equal(inPage('[draggable="true"]').length, 0)
  await transfer([new File(['a'], 'a.txt')]).fire('drop', button('Projects')!)
  const external = transfer()

  external.data.types.push('application/x-mexerica-drive')
  await external.fire('drop', button('Projects')!)
  assert.deepEqual(changes(), [])
})

test('the path accepts a file dragged to a parent and a canceled drag leaves no destination', async () => {
  writable = true
  await openRail()
  await click('Projects')
  await click('2026')
  const drag = transfer()

  await drag.fire('dragstart', button('Plan.pdf')!)
  await drag.fire('dragover', button('Projects')!)
  assert.equal(drag.data.dropEffect, 'move')
  await drag.fire('dragend', button('Plan.pdf')!)
  assert.equal(inPage('[data-drop-target]').length, 0)
  await drag.fire('drop', button('Projects')!)
  assert.deepEqual(changes(), [])
  await drag.fire('dragstart', button('Plan.pdf')!)
  await drag.fire('drop', button('All folders')!)
  assert.deepEqual(changes(), [
    { kind: 'changeFile', id: 'file', folder: '', target: { scope: 'personal' } },
  ])
})

test('the picker moves the selection, keeping only the failed items selected', async () => {
  listedFiles()
  await openRail()
  await act(async () => {
    button('A.txt')!.dispatchEvent(new dom.MouseEvent('click', { bubbles: true, metaKey: true }))
  })
  await act(async () => inPage('[aria-label="Select Draft"]')[0].click())
  assert.match(container.textContent, /2 selected/)
  readFailure = 'drive_forbidden'
  await click('Move')
  const target = inPage('button').find((el) => el.textContent === 'Target')!

  await act(async () => target.click())
  await click('Move here')
  assert.deepEqual(changes(), [
    { kind: 'changeFile', id: 'a', folder: 'Target', target: { scope: 'personal' } },
  ])
  assert.equal(inPage('[aria-label="Select Draft"]')[0].getAttribute('aria-checked'), 'true')
  assert.match(container.textContent, /1 selected/)
  await pressLabel('Clear selection')
  assert.doesNotMatch(container.textContent, /1 selected/)
})

test('without a connection a move stops at once and keeps every item left selected', async () => {
  listedFiles()
  offline = true
  await openRail()
  for (const name of ['A.txt', 'B.txt', 'C.txt'])
    await act(async () => inPage(`[aria-label="Select ${name}"]`)[0].click())
  const drag = transfer()

  await drag.fire('dragstart', button('A.txt')!)
  await drag.fire('drop', button('Target')!)
  assert.equal(changes().length, 1)
  assert.match(container.textContent, /3 selected/)
})

test('the trash of a place lists its files with Restore', async () => {
  writable = true
  await openRail()
  await act(async () => inPage('[role="combobox"]')[1]!.click())
  await act(async () =>
    inPage('[role="option"]')
      .find((option) => option.textContent === 'Trash')!
      .click(),
  )
  assert.match(container.textContent, /Plan\.pdf/)
  assert.doesNotMatch(container.textContent, /Draft/)
  assert.equal(button('Upload file'), undefined)
  await click('Restore')
  assert.deepEqual(changes(), [{ kind: 'restoreFile', target: { scope: 'personal' }, id: 'file' }])
  assert.deepEqual(messages, ['File restored'])
})

test('a shortcut opens its team folder, keeps the path walked, and follows a new one', async () => {
  const view = (folder?: string) => (
    <DriveView
      teamId="team"
      userId="owner"
      page="team.drive"
      rail
      documentId=""
      folder={folder}
      onNavigate={() => {}}
      onOpenConversation={() => {}}
    />
  )
  const current = () => container.querySelector('[aria-current="location"]')?.textContent

  railListing = true
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(view('Projects')))
  assert.equal(current(), 'Projects')
  assert.deepEqual(
    calls.filter((op) => op.kind === 'files').map((op) => [op.target, op.folder]),
    [[{ scope: 'team' }, 'Projects']],
  )
  await click('2026')
  await act(async () => root.render(view()))
  assert.equal(current(), '2026')
  await act(async () => root.render(view('Empty folder')))
  assert.equal(current(), 'Empty folder')
  assert.match(container.textContent, /Nothing in this folder/)
  assert.deepEqual(changes(), [])
})

test('empty folders and failures differ, and revocation removes rows and the rail entry', async () => {
  await openRail()
  await click('Empty folder')
  assert.match(container.textContent, /Nothing in this folder/)
  await click('Back')
  filesFailure = true
  await click('Projects')
  assert.match(container.textContent, /Some items could not be loaded/)
  assert.doesNotMatch(container.textContent, /Nothing in this folder/)
  assert.equal(button('2026'), undefined)
  filesFailure = false
  await click('Retry')
  await click('2026')
  assert.match(container.textContent, /Plan\.pdf/)
  browserFailure = 404
  await act(async () => {
    await queryClient.refetchQueries({
      queryKey: [...queryKeys.team('team'), 'drive', 'owner', 'browser'],
    })
  })
  assert.equal(container.querySelector('button[aria-label="Drive"]'), null)
  assert.match(container.textContent, /Access removed/)
  assert.doesNotMatch(container.textContent, /Plan.pdf|2026/)
})

test('changing team or account never paints the last location, and sign-out removes access', async () => {
  await openRail()
  await click('Projects')
  assert.ok(button('2026'))
  await act(async () => root.render(<Browser teamId="other" />))
  assert.equal(button('2026'), undefined)
  assert.equal(container.querySelector('button[aria-label="Drive"]'), null)
  account = 'another'
  await act(async () => root.render(<Browser userId="owner" />))
  assert.equal(container.querySelector('button[aria-label="Drive"]'), null)
  assert.doesNotMatch(container.textContent, /Projects|Draft/)
  account = ''
  await act(async () => root.render(<Browser userId="" />))
  assert.equal(container.querySelector('button[aria-label="Drive"]'), null)
})

test('a successful reply from the previous team cannot restore its folders', async () => {
  await openRail()
  let resolveFiles: (value: unknown) => void = () => {}

  pendingFiles = new Promise((resolve) => {
    resolveFiles = resolve
  })
  await click('Projects')
  assert.match(container.textContent, /Loading/)
  await act(async () => root.render(<Browser teamId="other" />))
  await act(async () => resolveFiles({ folders: ['Previous team'], files: [], canWrite: false }))
  assert.doesNotMatch(container.textContent, /Previous team|Projects/)
  assert.equal(container.querySelector('button[aria-label="Drive"]'), null)
})

async function choose(label: string, file: File) {
  const input = container.querySelector(`input[aria-label="${label}"]`)

  assert.ok(input)
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => {
    input.dispatchEvent(new dom.Event('change', { bubbles: true }))
  })
}

test('disabled deep links make no document, choices or file requests and can retry', async () => {
  enabled = false
  await render()
  assert.match(container.textContent, /Drive is unavailable/)
  assert.deepEqual(calls, [{ kind: 'capabilities' }])
  enabled = true
  outage = false
  await click('Retry')
  assert.ok(button('Projects'))
})

async function checkAgain(failure?: number) {
  checkFailure = failure
  await act(async () => {
    await queryClient.refetchQueries({ queryKey: ['user', 'owner', 'mexerica-drive-enabled'] })
  })
}

for (const status of [0, 503])
  test(`a feature check that fails with ${status} keeps a half-filled new document`, async () => {
    const title = () => inPage<HTMLInputElement>('input[maxlength="160"]')[0]

    await render('team.documents')
    await click('New document')
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        title(),
        'My plan',
      )
      title()!.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
    await checkAgain(status)
    assert.equal(title()?.value, 'My plan')
    await checkAgain()
    assert.equal(title()?.value, 'My plan')
  })

for (const answer of [401, 403, 404, 'no flag'] as const)
  test(`a feature check answered ${answer} closes the page, also when an outage follows`, async () => {
    await render('team.documents')
    enabled = answer !== 'no flag'
    await checkAgain(enabled ? Number(answer) : undefined)
    assert.match(container.textContent, /Drive is unavailable/)
    await checkAgain(0)
    assert.match(container.textContent, /Drive is unavailable/)
  })

test('upload respects write permission, refreshes the selected folder and downloads only ready files', async () => {
  await render()
  assert.equal(button('Upload file'), undefined)
  assert.equal(button('Plan.pdf')?.disabled, true)
  await click('Projects')
  assert.ok(button('Upload file'))
  await choose('Upload file', new File(['plan'], 'Plan.pdf', { type: 'application/pdf' }))
  const upload = calls.find((op) => op.kind === 'upload')

  assert.ok(upload)
  assert.deepEqual(upload.target, { scope: 'personal' })
  assert.equal(upload.folder, 'Projects')
  assert.equal(new TextDecoder().decode(upload.bytes), 'plan')
  assert.equal(calls.filter((op) => op.kind === 'files' && op.folder === 'Projects').length, 2)
  assert.equal(calls.filter((op) => op.kind === 'list').length, 1)
  await click('Plan.pdf')
  assert.deepEqual(calls.at(-1), {
    kind: 'download',
    target: { scope: 'personal' },
    id: 'file',
    name: 'Plan.pdf',
  })
  assert.deepEqual(messages, ['File uploaded'])
  saved = true
  await click('Plan.pdf')
  assert.deepEqual(messages, ['File uploaded', 'File saved'])
})

test('Documents and Wiki fetch separate revisions, and Ask seeds only the chosen chat', async () => {
  await render('team.documents')
  await click('Draft')
  assert.match(container.textContent, /Document Draft/)
  await click('Close')
  await click('Wiki')
  assert.equal(button('New document'), undefined)
  assert.equal(button('Use template'), undefined)
  await click('Published text')
  assert.match(container.textContent, /Wiki Published text/)
  assert.deepEqual(
    calls.filter((op) => op.kind === 'read').map((op) => op.version),
    [undefined, 'wiki'],
  )
  assert.ok(!calls.some((op) => op.kind === 'files'))
  await click('Ask')
  openChat('agent-session:chat')
  assert.deepEqual(chats, ['chat'])
  assert.equal(channelSeed('chat')?.text, 'Explain\n\n> One')
  assert.equal(channelSeed('chat')?.autoSend, undefined)
  assert.equal(channelSeed('chat')?.replace, false)
  assert.equal(channelSeed('owned'), null)
})

test('a late Bot lookup cannot seed a chat after leaving the document', async () => {
  await render('team.documents')
  await click('Draft')
  await click('Ask')
  await click('Close')
  openChat('agent-session:chat')
  assert.deepEqual(chats, [])
  assert.equal(channelSeed('chat'), null)
})

test('import creates a non-template document only after confirming the destination', async () => {
  await render('team.documents')
  await choose('Import document', new File(['# Ação'], 'Plan.md'))
  assert.ok(!calls.some((op) => op.kind === 'create'))
  await click('Create')
  assert.deepEqual(
    calls.find((op) => op.kind === 'create'),
    {
      kind: 'create',
      input: {
        title: 'Plan',
        content: '# Ação',
        scope: 'personal',
        template: false,
        folder: '',
      },
    },
  )
  assert.ok(calls.some((op) => op.kind === 'read' && op.id === 'new'))
})

test('using a template copies the current content into a new document', async () => {
  await render('team.documents')
  await click('Use template')
  await click('Create')
  const create = calls.find((op) => op.kind === 'create')

  assert.ok(create)
  assert.equal(create.input.title, 'Copy of Draft')
  assert.equal(create.input.content, doc.content)
  assert.equal(create.input.template, false)
  assert.equal(create.input.scope, 'personal')
})

test('a document that cannot load still allows confirmed revocation without a content write', async () => {
  outage = true
  await render('team.documents')
  await click('Draft')
  assert.match(container.textContent, /Could not open this document/)
  assert.ok(button('Unpublish'))
  await click('Revoke')
  assert.ok(!calls.some((op) => op.kind === 'change'))
  await click('Confirm')
  assert.deepEqual(
    calls.find((op) => op.kind === 'change'),
    {
      kind: 'change',
      id: 'doc',
      version: 2,
      change: { action: 'share', expectedSequence: 7, grants: [] },
    },
  )
})

test('a document owner can unpublish without reading the current draft', async () => {
  outage = true
  await render('team.documents')
  await click('Draft')
  await click('Unpublish')
  await click('Confirm')
  assert.deepEqual(
    calls.find((op) => op.kind === 'change'),
    { kind: 'change', id: 'doc', version: 2, change: { action: 'unpublish', expectedSequence: 7 } },
  )
})

test('an unavailable Wiki page only requests public recovery metadata', async () => {
  outage = true
  await render('team.wiki')
  await click('Published text')
  assert.ok(!button('Revoke'))
  await click('Unpublish')
  await click('Confirm')
  assert.deepEqual(
    calls.filter((op) => op.kind === 'access'),
    [{ kind: 'access', id: 'doc', wiki: true }],
  )
  assert.deepEqual(
    calls.find((op) => op.kind === 'withdraw'),
    { kind: 'withdraw', id: 'doc', withdrawKey: 'key' },
  )
})

for (const admin of [false, true]) {
  test(`Wiki withdrawal ${admin ? 'available' : 'hidden'} by capability, without private reads`, async () => {
    withdrawKey = admin ? 'opaque-key' : undefined
    await render('team.wiki')
    await click('Published text')
    assert.equal(Boolean(button('Unpublish')), admin)
    if (admin) {
      const cachedWiki = [
        ...queryKeys.team('team'),
        'drive',
        'owner',
        'list',
        true,
        'cached search',
      ]

      queryClient.setQueryData(cachedWiki, [snapshot])
      await click('Unpublish')
      assert.match(container.textContent, /The team will lose access/)
      assert.equal(
        calls.some((op) => op.kind === 'withdraw'),
        false,
      )
      await click('Confirm')
      assert.deepEqual(
        calls.find((op) => op.kind === 'withdraw'),
        { kind: 'withdraw', id: 'doc', withdrawKey: 'opaque-key' },
      )
      assert.ok(calls.filter((op) => op.kind === 'list' && op.wiki).length >= 2)
      assert.equal(queryClient.getQueryState(cachedWiki)?.isInvalidated, true)
      assert.equal(container.querySelector('article'), null)
    }
    assert.ok(calls.filter((op) => op.kind === 'read').every((op) => op.version === 'wiki'))
    assert.equal(
      calls.some((op) => op.kind === 'change'),
      false,
    )
  })
}

test('create validates folder segments before submitting and normalizes NFC', async () => {
  await render('team.documents')
  await click('Use template')
  const input = container.querySelector<HTMLInputElement>(
    'input[placeholder="Optional, e.g. Projects/Launch"]',
  )!

  for (const folder of ['bad?', 'Cafe\u0301']) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        folder,
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    assert.equal(button('Create')?.disabled, folder !== 'Cafe\u0301', folder)
  }
  await click('Create')
  assert.equal(calls.find((op) => op.kind === 'create')?.input.folder, 'Café')
})

test('a first document waits for the computer its payer picks, keeping the draft', async () => {
  ownPlace = true
  chooseHost = true
  await render('team.documents')
  await click('Use template')
  await click('Create')
  assert.match(container.textContent, /Computer that keeps your documents/)
  assert.equal(button('Create')?.disabled, true)
  const triggers = [...container.querySelectorAll<HTMLElement>('[role="combobox"]')]

  await act(async () => triggers.at(-1)!.click())
  const options = [...dom.document.querySelectorAll('[role="option"]')]

  assert.deepEqual(
    options.map((option) => [option.textContent, option.getAttribute('aria-disabled')]),
    [
      ['Mac da Ana', null],
      ['Notebook · needs an update', 'true'],
    ],
  )
  await act(async () => (options[0] as unknown as HTMLElement).click())
  await click('Create')
  const created = calls.filter((op) => op.kind === 'create')

  assert.equal(created.length, 2)
  assert.equal(created[1]!.input.host, 'mac')
  assert.equal(created[1]!.input.title, 'Copy of Draft')
  assert.equal(created[1]!.input.content, doc.content)
})

test('an older server gets no computer picker, only the reason', async () => {
  chooseHost = true
  await render('team.documents')
  await click('Use template')
  await click('Create')
  assert.match(container.textContent, /Choose which of your computers keeps your documents\./)
  assert.ok(!calls.some((op) => op.kind === 'hosts'))
})

test('the open document says where it is kept only when the server says so', async () => {
  placed = { place: 'computer', placeLabel: 'Mac da Ana' }
  await render('team.documents')
  await click('Draft')
  assert.doesNotMatch(container.textContent, /Kept in/)
  await act(async () => root.unmount())
  queryClient.clear()
  ownPlace = true
  await render('team.documents')
  await click('Draft')
  assert.match(container.textContent, /Kept in: computer Mac da Ana/)
})

test("the team's owner is told when the team's documents are on their computer", async () => {
  ownPlace = true
  placed = { scope: 'team', place: 'computer', placeLabel: 'Mac', placeMine: true }
  await render('team.documents')
  assert.doesNotMatch(container.textContent, /team's documents are on your computer/)
  await click('Draft')
  await click('Close')
  assert.match(container.textContent, /team's documents are on your computer/)
  placed = { scope: 'team', place: 'own' }
  // A closed document leaves the cache on the next tick; reopening reads it again.
  await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
  await click('Draft')
  await click('Close')
  assert.doesNotMatch(container.textContent, /team's documents are on your computer/)
})

test('a document on a computer that is off says so', async () => {
  readFailure = 'drive_host_offline'
  await render('team.documents')
  await click('Draft')
  assert.match(container.textContent, /The computer that keeps this document is off/)
})

test('the rail says the computer is off, and opens the document once it is on', async () => {
  readFailure = 'drive_host_offline'
  await openRail()
  await click('Draft')
  assert.match(
    container.querySelector('[role="alert"]')?.textContent ?? '',
    /Could not open this document\..*The computer that keeps this document is off/,
  )
  readFailure = undefined
  await click('Retry')
  assert.equal(container.querySelector('[role="alert"]'), null)
  assert.match(container.textContent, /Document Draft/)
})

test('the rail keeps the general message for any other failure', async () => {
  readFailure = 'drive_missing_revision'
  await openRail()
  await click('Draft')
  const alert = container.querySelector('[role="alert"]')?.textContent ?? ''

  assert.match(alert, /^Could not open this document\./)
  assert.doesNotMatch(alert, /computer|drive_missing_revision/)
})

test('creating a document says when the computer that keeps it is off', async () => {
  createFailure = 'drive_host_offline'
  await render('team.documents')
  await click('Use template')
  await click('Create')
  assert.match(container.textContent, /The computer that keeps this document is off/)
  assert.doesNotMatch(container.textContent, /Could not create the document/)
  createFailure = 'drive_forbidden'
  await click('Create')
  assert.match(container.textContent, /Could not create the document/)
  assert.doesNotMatch(container.textContent, /The computer that keeps this document is off/)
})

test('an open Wiki page rechecks the publication without downloading an unchanged body or reading the draft', async () => {
  await render('team.wiki')
  await click('Published text')
  const refresh = async () => {
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: [...queryKeys.team('team'), 'drive', 'owner', 'document', true, 'doc'],
      })
    })
  }

  await refresh()
  assert.equal(calls.filter((op) => op.kind === 'read').length, 1)
  const previous = { ...snapshot }

  try {
    Object.assign(snapshot, { edition: 'second', title: 'Changed page', version: 2 })
    await refresh()
    assert.match(container.textContent, /Changed page/)
    assert.equal(calls.filter((op) => op.kind === 'read').length, 2)
    assert.ok(calls.filter((op) => op.kind === 'read').every((op) => op.version === 'wiki'))
  } finally {
    Object.assign(snapshot, previous)
  }
})
