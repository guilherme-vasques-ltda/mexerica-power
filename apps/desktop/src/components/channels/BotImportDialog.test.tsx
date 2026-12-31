// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type { MigrationFailure, MigrationPreview } from '../../../shared/mexerica/bot-migration'
import type { BotImportPreview } from '../../api/bot-import-types'
import type { ReactNode } from 'react'

const routine = {
  key: 'am',
  name: 'Morning',
  timeZone: 'Europe/Warsaw',
  requestedEnabled: true,
  schedule: { kind: 'cron' as const, expression: '30 8 * * 1-5' },
  prompt: 'Read {{file:data.csv}}',
}
const group = {
  key: 'room',
  name: 'News',
  instructions: 'Review',
  members: ['writer', 'editor'],
  lead: 'editor',
  memories: [],
  manualTasks: [],
  schedules: [{ ...routine, key: 'noon', name: 'Report', prompt: 'Draft' }],
}
const writer = {
  key: 'writer',
  name: 'Writer',
  instructions: '<img src="x">',
  memories: ['one', 'two'],
  files: [
    { path: 'work/data.csv', destination: 'data.csv' },
    { path: 'work/faq', destination: 'faq' },
  ],
  skills: [{ key: 'proof', directory: 'skills/proof' }],
  schedules: [routine],
  manualTasks: [
    { name: 'Special', reason: 'interval 45min · UTC', prompt: '<script>example</script>' },
  ],
}
const editor = {
  key: 'editor',
  name: 'Editor',
  instructions: '',
  skills: [],
  files: [],
  memories: [],
  schedules: [],
  manualTasks: [],
}
const local: MigrationPreview = {
  id: 'local',
  notes: [{ kind: 'memory', name: 'archived', count: 2 }],
  manifest: {
    format: 'nuphos-bot-bundle',
    version: 1,
    source: { application: 'mexerica-migration', origin: 'openbot' },
    bots: [{ ...writer, modelHint: 'model-a' }, editor],
    chats: [group],
    connections: ['Calendar'],
  },
}
const server: BotImportPreview = {
  id: 'staged',
  digest: 'digest',
  expiresAt: '',
  target: { runtimeId: 'chosen', agentRuntime: 'model' },
  manifest: { bots: [writer, editor], chats: [group] },
  items: [writer, editor, group].map(({ key }) => ({
    key,
    kind: key === 'room' ? 'chat' : 'bot',
    state: 'pending',
    sessionId: key,
    warnings: [],
  })),
}
const done: BotImportPreview = {
  ...server,
  items: server.items.map((item) => ({ ...item, state: 'applied', privateChatId: 'private' })),
}
const inspect = mock(
  async (_team: string): Promise<MigrationPreview | MigrationFailure | null> => local,
)
const stage = mock(async (..._args: unknown[]) => server)
const apply = mock(async (..._args: unknown[]) => done)
const refresh = mock(async (..._args: unknown[]) => done)
const discard = mock((_id: string) => Promise.resolve())
const error = mock(() => null)
const apiError = mock(() => null)
const opened = mock(() => null)

mock.module('../../api', () => ({
  api: {
    atlasGetRuntimeModelConfig: async () => ({
      options: [{ kind: 'model', options: [{ value: 'model-a' }] }],
    }),
    agentInspectBotMigration: inspect,
    agentStageBotMigration: stage,
    agentApplyBotImport: apply,
    agentGetBotImportStatus: refresh,
    agentDiscardBotMigration: discard,
  },
}))
mock.module('../ui/toast', () => ({ toast: { error, apiError } }))
mock.module('./BotImportRuntime', () => ({
  useBotRuntimeCard: () => ({ blocked: false, card: null }),
}))
mock.module('../Modal', () => ({
  Modal: ({ children, footer }: { children: ReactNode; footer: ReactNode }) =>
    createElement('div', null, children, footer),
}))

const { BotImportDialog } = await import('./BotImportDialog')
const { LocalReview } = await import('../../mexerica/bot-migration/LocalReview')
const { initialChoices, selection } = await import('../../mexerica/bot-migration/selection')
let container: HTMLElement
let cleanup: () => Promise<void>
let showTeam: (teamId: string) => Promise<void>

beforeEach(async () => {
  for (const fn of [inspect, stage, apply, refresh, discard, error, apiError, opened])
    fn.mockClear()
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: { apiUrlSync: () => 'https://example.test' } }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    HTMLInputElement: dom.HTMLInputElement,
    MouseEvent: dom.MouseEvent,
    Event: dom.Event,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const originals = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const client = new QueryClient()
  const element = dom.document.createElement('div')

  dom.document.body.append(element)
  container = element as unknown as HTMLElement
  const root = createRoot(container)

  cleanup = async () => {
    await act(() => root.unmount())
    client.clear()
    await dom.happyDOM.close()
    for (const [key, value] of originals)
      if (value) Object.defineProperty(globalThis, key, value)
      else Reflect.deleteProperty(globalThis, key)
  }
  showTeam = async (teamId) =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(BotImportDialog, {
            teamId,
            onClose: () => null,
            onOpen: opened,
          }),
        ),
      ),
    )
  await showTeam('team')
})
afterEach(async () => cleanup())

function button(label: string) {
  const found = [...container.querySelectorAll('button')].find((node) => node.textContent === label)

  assert.ok(found, label)

  return found
}

const click = (label: string) => act(async () => button(label).click())

async function toggle(label: string) {
  const found = [...container.querySelectorAll('label')].find((node) =>
    node.textContent?.startsWith(label),
  )
  const control = found?.querySelector<HTMLElement>('input[type=checkbox]')

  assert.ok(control, label)
  await act(async () => control.click())
}

test('renders the local report as text with hints, reasons, and manual instructions', () => {
  const choices = initialChoices(local.manifest)
  const html = renderToStaticMarkup(
    createElement(LocalReview, {
      preview: local,
      choices,
      checked: selection(local.manifest, choices),
      change: () => null,
    }),
  )

  for (const text of [
    'model-a',
    'Calendar',
    'Archived',
    'Special',
    '45min · UTC',
    '&lt;script&gt;',
    '&lt;img',
  ])
    assert.ok(html.includes(text), text)
  assert.doesNotMatch(html, /<script|<img/)
})

test('two independent confirmations, granular choices and editing before creation', async () => {
  await click('Choose ZIP…')
  assert.deepEqual(inspect.mock.calls, [['team']])
  assert.equal(stage.mock.calls.length, 0)
  assert.ok(container.textContent?.includes('example.test'))
  await toggle('Editor')
  assert.equal(button('Send for review').disabled, true)
  await toggle('Editor')
  await act(async () => {
    for (const detail of container.querySelectorAll('details')) {
      detail.open = true
      detail.dispatchEvent(new Event('toggle'))
    }
  })
  assert.ok(container.textContent?.includes('30 8 * * 1-5 · Europe/Warsaw'))
  await toggle('data.csv')
  assert.equal(button('Send for review').disabled, true)
  await toggle('Morning')
  await toggle('one')
  await toggle('skills/proof')
  await toggle('Report')
  assert.equal(stage.mock.calls.length, 0)
  await click('Send for review')
  assert.deepEqual(stage.mock.calls[0], [
    { teamId: 'team' },
    'local',
    {
      bots: [
        { key: 'writer', memories: [1], files: ['work/faq'], skills: [], schedules: [] },
        { key: 'editor', memories: [], files: [], skills: [], schedules: [] },
      ],
      chats: [{ key: 'room', schedules: [] }],
    },
    false,
  ])
  assert.equal(apply.mock.calls.length, 0)
  assert.ok(!container.textContent?.includes('Turn on schedules'))
  await click('Back')
  await toggle('News')
  const adjusted = {
    ...server,
    id: 'adjusted',
    items: server.items.slice(0, 2),
    manifest: {
      bots: [
        { ...writer, memories: ['two'], files: writer.files.slice(1), skills: [], schedules: [] },
        editor,
      ],
      chats: [],
    },
  }

  stage.mockResolvedValueOnce(adjusted)
  await click('Send for review')
  assert.deepEqual(stage.mock.calls[1][2].chats, [])
  assert.equal(apply.mock.calls.length, 0)
  assert.deepEqual(stage.mock.calls[1][2].bots, stage.mock.calls[0][2].bots)
  assert.ok(!container.textContent?.includes('News'))
  await click('Import 2 selected')
  assert.deepEqual(apply.mock.calls, [
    [
      { teamId: 'team', ...server.target },
      adjusted.id,
      {
        botKeys: ['writer', 'editor'],
        chatKeys: [],
        enableSchedules: false,
        scheduleActivationConfirmed: false,
      },
    ],
  ])
  await click('Open')
  assert.deepEqual(opened.mock.calls, [['private']])
})

test('resume uses the receipt, duplication returns to review and never applies on its own', async () => {
  stage.mockResolvedValueOnce({
    ...server,
    selection: { botKeys: ['writer'], chatKeys: [], enableSchedules: true },
  })
  await click('Choose ZIP…')
  await click('Send for review')
  assert.equal(apply.mock.calls.length, 0)
  await click('Retry incomplete items')
  assert.deepEqual(apply.mock.calls[0][2], {
    botKeys: ['writer'],
    chatKeys: [],
    enableSchedules: false,
    scheduleActivationConfirmed: false,
  })
  await click('Create another copy…')
  assert.equal(stage.mock.calls.length, 1)
  await click('Send for review')
  assert.equal(stage.mock.calls[1][3], true)
  assert.equal(apply.mock.calls.length, 1)
})

test('a running import can only refresh, and the dialog releases the local session', async () => {
  stage.mockResolvedValueOnce({ ...server, running: true })
  await click('Choose ZIP…')
  await click('Send for review')
  assert.doesNotMatch(container.textContent ?? '', /Retry incomplete|Create another copy/)
  await click('Refresh import status')
  assert.deepEqual(refresh.mock.calls, [[{ teamId: 'team', ...server.target }, 'staged']])
  assert.equal(apply.mock.calls.length, 0)
  await cleanup()
  cleanup = () => Promise.resolve()
  assert.deepEqual(discard.mock.calls, [['local']])
})

test('cancellation, local failures and network errors never send the ZIP', async () => {
  inspect.mockResolvedValueOnce(null)
  await click('Choose ZIP…')
  assert.equal(error.mock.calls.length, 0)
  for (const reason of ['disabled', 'unsupported', 'limit', 'invalid'] as const) {
    inspect.mockResolvedValueOnce({ error: reason })
    await click(reason === 'disabled' ? 'Choose ZIP…' : 'Try again')
  }
  assert.equal(new Set(error.mock.calls.map(([title]) => title)).size, 4)
  const failure = new Error('offline')

  inspect.mockRejectedValueOnce(failure)
  await click('Try again')
  assert.equal(apiError.mock.calls[0][1], failure)
  assert.equal(stage.mock.calls.length, 0)
})

test('over-limit categories start empty and missing files block instructions', () => {
  const big = {
    ...writer,
    memories: Array.from({ length: 101 }, (_, i) => String(i)),
    instructions: 'Load {{file:faq}}',
    schedules: Array.from({ length: 65 }, (_, i) => ({ ...routine, key: String(i) })),
  }
  const manifest = { ...local.manifest, bots: [big], chats: [] }
  const choices = initialChoices(manifest)

  assert.deepEqual(choices.bots[0].memories, [])
  assert.deepEqual(choices.bots[0].schedules, [])
  choices.bots[0].files = []
  assert.deepEqual(selection(manifest, choices).missing, [['faq']])
})

test('the Grok ZIP uses local selection too, and an invalid replacement clears the old session', async () => {
  inspect.mockResolvedValueOnce({
    ...local,
    manifest: {
      ...local.manifest,
      source: { application: 'mexerica-migration', origin: 'grok-bot' },
    },
  })
  await click('Choose ZIP…')
  assert.ok(container.textContent?.includes('Grok Bot'))
  assert.equal(stage.mock.calls.length, 0)
  inspect.mockResolvedValueOnce(null)
  await click('Choose another file')
  assert.equal(discard.mock.calls.length, 0)
  inspect.mockResolvedValueOnce({ error: 'invalid' })
  await click('Choose another file')
  assert.deepEqual(discard.mock.calls, [['local']])
  assert.doesNotMatch(container.textContent ?? '', /Writer|Send for review/)
  assert.equal(error.mock.calls.length, 1)
})

test('a failed upload keeps the selection and a lost apply response permits a status check', async () => {
  const failure = new Error('private transport detail')

  stage.mockRejectedValueOnce(failure)
  await click('Choose ZIP…')
  await click('Send for review')
  assert.equal(apiError.mock.calls[0][1], failure)
  assert.equal(apply.mock.calls.length, 0)
  await click('Send for review')
  assert.deepEqual(stage.mock.calls[1], stage.mock.calls[0])
  apply.mockRejectedValueOnce(failure)
  await click('Import 3 selected')
  assert.equal(apiError.mock.calls[1][1], failure)
  assert.doesNotMatch(container.textContent ?? '', /private transport detail/)
  await click('Refresh import status')
  assert.equal(apply.mock.calls.length, 1)
  assert.ok(container.textContent?.includes('Created'))
})

test('a resumed partial group cannot be applied without all of its members', async () => {
  stage.mockResolvedValueOnce({
    ...server,
    selection: {
      botKeys: ['writer'],
      chatKeys: ['room'],
      enableSchedules: false,
    },
  })
  await click('Choose ZIP…')
  await click('Send for review')
  assert.equal(button('Retry incomplete items').disabled, true)
  assert.equal(apply.mock.calls.length, 0)
})

test('a matching model is opt-in on the destination and only sent at creation', async () => {
  await click('Choose ZIP…')
  await click('Send for review')
  await act(async () => new Promise<void>((resolve) => setTimeout(resolve, 10)))
  await toggle('Model')
  assert.equal(apply.mock.calls.length, 0)
  await click('Import 3 selected')
  assert.deepEqual((apply.mock.calls[0][2] as { models: unknown }).models, [
    { key: 'writer', model: 'model-a' },
  ])
})

test('a retry can uncheck a prior model choice without making another copy', async () => {
  stage.mockResolvedValueOnce({
    ...server,
    selection: {
      botKeys: ['writer', 'editor'],
      chatKeys: ['room'],
      enableSchedules: false,
      models: [{ key: 'writer', model: 'model-a' }],
    },
  })
  await click('Choose ZIP…')
  await click('Send for review')
  await toggle('Model')
  await click('Retry incomplete items')
  assert.equal(apply.mock.calls[0][1], server.id)
  assert.equal((apply.mock.calls[0][2] as { models?: unknown }).models, undefined)
  assert.equal(stage.mock.calls.length, 1)
})

test('a refreshed import counts confirmed files by Agent key and retries the same selection', async () => {
  const files = ['one', 'two', 'empty', 'four'].map((path) => ({
    path: `working/${path}.txt`,
    destination: `${path}.txt`,
  }))
  const prepared: BotImportPreview = {
    ...server,
    manifest: {
      ...server.manifest,
      bots: [
        { ...writer, files },
        {
          ...editor,
          name: writer.name,
          files: [{ path: 'working/editor.txt', destination: 'editor.txt' }],
        },
      ],
    },
  }
  const partial: BotImportPreview = {
    ...prepared,
    selection: { botKeys: [writer.key, editor.key], chatKeys: [group.key], enableSchedules: false },
    items: prepared.items.map((item) =>
      item.key === writer.key
        ? {
            ...item,
            state: 'failed',
            deliveredFiles: [
              files[0]!.path,
              files[1]!.path,
              files[2]!.path,
              files[2]!.path,
              'other.txt',
            ],
          }
        : item,
    ),
  }

  stage.mockResolvedValueOnce(prepared)
  apply.mockRejectedValueOnce(new Error('response lost'))
  refresh.mockResolvedValueOnce(partial)
  apply.mockResolvedValueOnce({
    ...partial,
    items: partial.items.map((item) =>
      item.key === writer.key
        ? { ...item, state: 'applied', deliveredFiles: files.map(({ path }) => path) }
        : { ...item, state: 'applied' },
    ),
  })

  await click('Choose ZIP…')
  await click('Send for review')
  assert.doesNotMatch(container.textContent ?? '', /files verified|confirm the files yet/)
  await click('Import 3 selected')
  await click('Refresh import status')
  const sameName = [...container.querySelectorAll('[aria-label="Writer"]')]

  assert.equal(sameName.length, 2)
  assert.match(sameName[0]?.textContent ?? '', /3 of 4 files verified/)
  assert.match(sameName[1]?.textContent ?? '', /We couldn’t confirm the files yet/)
  assert.doesNotMatch(container.textContent ?? '', /working\/(one|editor)\.txt|other\.txt/)

  await click('Retry incomplete items')
  assert.match(container.textContent ?? '', /4 of 4 files verified/)
  assert.deepEqual(apply.mock.calls[0], apply.mock.calls[1])
  assert.equal(stage.mock.calls.length, 1)
})

test('a late file confirmation for the previous team stays out of the reopened dialog', async () => {
  const response = Promise.withResolvers<BotImportPreview>()

  stage.mockResolvedValueOnce({ ...server, running: true })
  refresh.mockReturnValueOnce(response.promise)
  await click('Choose ZIP…')
  await click('Send for review')
  await click('Refresh import status')
  await showTeam('other-team')
  await act(async () =>
    response.resolve({
      ...done,
      items: done.items.map((item) =>
        item.key === writer.key
          ? { ...item, deliveredFiles: writer.files.map(({ path }) => path) }
          : item,
      ),
    }),
  )
  assert.doesNotMatch(container.textContent ?? '', /Import results|files verified/)
  assert.deepEqual(refresh.mock.calls[0][0], { teamId: 'team', ...server.target })
})
