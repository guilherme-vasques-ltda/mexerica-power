// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import type { DriveDoc, DriveOperation, EditorProps } from './contract'
import type { DrivePage } from '../../lib/teamOverviewNav'
import type { ReactNode } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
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
let browserFilesFailure = false
let browserMissing = false
let pendingBrowserFiles: Promise<unknown> | undefined

const refusal = (code: string) =>
  `__ATLAS_API_ERROR__${JSON.stringify({ message: 'refused', code })}`

function respond(op: DriveOperation) {
  switch (op.kind) {
    case 'capabilities':
      return { botStorageDocuments: enabled, ...(ownPlace ? { driveOwnPlace: true } : {}) }
    case 'browser':
      return { available: true }
    case 'browserFiles':
      return {
        canWrite: false,
        folders:
          op.folder === ''
            ? ['Empty folder', 'Projects']
            : op.folder === 'Projects'
              ? ['2026']
              : [],
        files: op.folder === 'Projects/2026' ? [file] : [],
      }
    case 'browserDocuments':
      return [doc]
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
      return op.folder
        ? { canWrite: true, folders: [], files: uploaded ? [file] : [] }
        : {
            canWrite: false,
            folders: ['Projects'],
            files: [{ ...file, folder: '', state: 'unavailable' }],
          }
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
      if (op.kind === 'browser' && (browserFailure || browserMissing || teamId === 'other'))
        return { ok: false, status: browserFailure || 404, message: 'unavailable' }
      if (op.kind === 'browserFiles' && browserFilesFailure)
        return { ok: false, status: 503, message: 'unavailable' }
      if (op.kind === 'browserFiles' && pendingBrowserFiles)
        return { ok: true, value: await pendingBrowserFiles }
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
const { useDriveBrowser } = await import('./browser')
const container = dom.document.createElement('div')

dom.document.body.append(container)
let root: ReturnType<typeof createRoot>

function Pane({
  initial,
  browseOnly,
  teamId = 'team',
  userId = 'owner',
}: {
  initial: DrivePage
  browseOnly?: boolean
  teamId?: string
  userId?: string
}) {
  const [route, navigate] = useState({ page: initial, id: '' })

  return (
    <DriveView
      teamId={teamId}
      userId={userId}
      page={route.page}
      browseOnly={browseOnly}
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
  consumeChannelSeed('chat')
  enabled = true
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
  browserFilesFailure = false
  browserMissing = false
  pendingBrowserFiles = undefined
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
      <Pane initial="team.drive" browseOnly teamId={teamId} userId={userId} />
    </>
  )
}

test('the rail and deep link are unavailable until the scoped browser is confirmed', async () => {
  browserMissing = true
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<Browser />))
  assert.equal(container.querySelector('button[aria-label="Drive"]'), null)
  assert.match(container.textContent, /Drive is unavailable/)
  assert.ok(!calls.some((op) => ['browserFiles', 'browserDocuments', 'list'].includes(op.kind)))
  browserMissing = false
  await click('Retry')
  assert.ok(container.querySelector('button[aria-label="Drive"]'))
  assert.ok(button('Projects'))
})

test('the browser opens authorized documents and drills down only through read-only file routes', async () => {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<Browser />))
  assert.equal(button('New document'), undefined)
  assert.equal(button('Upload file'), undefined)
  assert.equal(button('Use template'), undefined)
  await click('Draft')
  assert.match(container.textContent, /# One/)
  assert.equal(dom.document.activeElement?.textContent, 'Draft')
  await click('Back')
  await click('Projects')
  assert.equal(dom.document.activeElement?.textContent, 'Projects')
  await click('2026')
  assert.equal(dom.document.activeElement?.textContent, '2026')
  assert.match(container.textContent, /Plan\.pdf/)
  assert.equal(container.querySelector('button[aria-label="Download Plan.pdf"]'), null)
  assert.ok(calls.some((op) => op.kind === 'browserDocuments'))
  await click('Back')
  await click('All folders')
  assert.ok(button('Projects'))
  assert.ok(
    !calls.some((op) =>
      ['list', 'files', 'download', 'upload', 'create', 'change'].includes(op.kind),
    ),
  )
})

test('a shortcut opens its team folder, keeps the path walked, and follows a new one', async () => {
  const view = (folder?: string) => (
    <DriveView
      teamId="team"
      userId="owner"
      page="team.drive"
      browseOnly
      documentId=""
      folder={folder}
      onNavigate={() => {}}
      onOpenConversation={() => {}}
    />
  )
  const current = () => container.querySelector('[aria-current="location"]')?.textContent

  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(view('Projects')))
  assert.equal(current(), 'Projects')
  assert.deepEqual(
    calls.filter((op) => op.kind === 'browserFiles').map((op) => [op.target, op.folder]),
    [[{ scope: 'team' }, 'Projects']],
  )
  await click('2026')
  await act(async () => root.render(view()))
  assert.equal(current(), '2026')
  await act(async () => root.render(view('Empty folder')))
  assert.equal(current(), 'Empty folder')
  assert.match(container.textContent, /Nothing in this folder/)
  assert.ok(!calls.some((op) => ['list', 'files', 'create', 'upload', 'change'].includes(op.kind)))
})

test('empty folders and failures differ, and revocation removes rows and the rail entry', async () => {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<Browser />))
  await click('Empty folder')
  assert.match(container.textContent, /Nothing in this folder/)
  await click('Back')
  browserFilesFailure = true
  await click('Projects')
  assert.match(container.textContent, /Some items could not be loaded/)
  assert.doesNotMatch(container.textContent, /Nothing in this folder/)
  assert.equal(button('2026'), undefined)
  browserFilesFailure = false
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
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<Browser />))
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
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<Browser />))
  let resolveFiles: (value: unknown) => void = () => {}

  pendingBrowserFiles = new Promise((resolve) => {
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

  for (const folder of [
    'bad?',
    'bad.',
    ' padded',
    `${'a/'.repeat(8)}b`,
    'é'.repeat(128),
    'Cafe\u0301',
  ]) {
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

test('the Drive browser says the computer is off, and opens the document once it is on', async () => {
  readFailure = 'drive_host_offline'
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<Browser />))
  await click('Draft')
  assert.match(
    container.querySelector('[role="alert"]')?.textContent ?? '',
    /Could not open this document\..*The computer that keeps this document is off/,
  )
  readFailure = undefined
  await click('Retry')
  assert.equal(container.querySelector('[role="alert"]'), null)
  assert.match(container.textContent, /# One/)
})

test('the Drive browser keeps the general message for any other failure', async () => {
  readFailure = 'drive_missing_revision'
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<Browser />))
  await click('Draft')
  assert.equal(
    container.querySelector('[role="alert"]')?.textContent,
    'Could not open this document.',
  )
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
