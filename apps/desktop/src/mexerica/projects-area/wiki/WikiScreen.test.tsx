import assert from 'node:assert/strict'

import { notifyManager, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type {
  WikiAnswer,
  WikiBlock,
  WikiPage,
  WikiVersions,
} from '../../../../shared/mexerica/project-wiki.ts'
import type { ProjectResponse } from '../../projects/contract'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
for (const key of ['Event', 'CustomEvent', 'KeyboardEvent', 'MouseEvent', 'PointerEvent'])
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    value: Reflect.get(dom, key),
  })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { ProjectWikiScreen } = await import('./WikiScreen')
const { WikiSettings } = await import('./WikiSettings')
const { wikiPlaceOf } = await import('./address')
const { claimUnsavedText } = await import('../../unsaved-text/kept')

const team = 'team'
const P = '00000000-0000-4000-8000-000000000001'
const at = '2026-12-31T15:20:00.000Z'
const pageA: WikiPage = {
  id: 'start',
  title: 'Start',
  about: 'What it is and who it serves.',
  depends: [],
  related: ['other'],
  sources: [{ kind: 'repo', repo: 'acme/site', paths: ['README.md'] }],
  changedAt: '2026-12-20T12:00:00.000Z',
}
const pageB: WikiPage = {
  id: 'other',
  parent: 'start',
  title: 'Other page',
  about: 'A page inside the first chapter.',
  depends: [],
  related: [],
  sources: [],
  changedAt: '2026-12-21T12:00:00.000Z',
}
const blockA: WikiBlock = {
  id: 'block-a',
  page: 'start',
  text: 'First paragraph of the start page.',
  by: 'ai',
  sources: [],
}
const blockB: WikiBlock = {
  id: 'block-b',
  page: 'start',
  heading: 'How it works',
  text: 'A second part with a [link](wiki:other).',
  by: 'ai',
  sources: [],
}
const blockC: WikiBlock = {
  id: 'block-c',
  page: 'other',
  heading: 'Inside',
  text: 'The other page text.',
  by: 'ai',
  sources: [],
}

const project = {
  id: P,
  name: 'Acme',
  folder: 'Mexerica/acme',
  repos: [{ fullName: 'acme/site', branch: 'main' }],
  instructions: 'A project about the site.',
  visibility: 'team' as const,
  memberIds: [],
  createdBy: 'ana',
  canEdit: true,
  revision: 1,
}

const baseDoc: WikiAnswer = {
  revision: 3,
  state: 'idle',
  pending: false,
  canEdit: true,
  auto: { on: true, perDay: 6, mine: true },
  usedToday: 0,
  pages: [pageA, pageB],
  blocks: [blockA, blockB, blockC],
  closedRepos: [],
  changes: [{ page: 'start', heading: 'How it works', reason: 'New part.', at }],
  updatedAt: at,
}
let doc: WikiAnswer = baseDoc
const versions: WikiVersions = {
  revision: 3,
  items: [
    {
      revision: 3,
      author: 'auto',
      at,
      canUndo: true,
      changes: [
        {
          id: 'c1',
          page: 'start',
          title: 'Start',
          heading: 'How it works',
          kind: 'changed',
          reason: 'New part.',
        },
      ],
    },
  ],
}
let notes: unknown[] = []
let wikiFailure: { status: number; message: string; code?: string } | undefined
let patchConflict = 0
let runtimes: unknown[] = []
const opened: string[] = []
const ops: { kind: string }[] = []
const patchCalls: { blockId: string; expectedRevision: number; text: string }[] = []
const suggestionCalls: {
  blockId: string
  expectedRevision: number
  suggestion: 'accept' | 'dismiss'
}[] = []
const settingsCalls: Record<string, unknown>[] = []
const undoCalls: { revision: number; expectedRevision: number }[] = []

async function api(
  teamId: string,
  op: { kind: string; [key: string]: unknown },
): Promise<ProjectResponse> {
  ops.push(op)
  if (op.kind === 'capabilities')
    return { ok: true, value: { projectWikiPages: 1, projectNotes: 1 } }
  if (op.kind === 'wiki') {
    if (wikiFailure) {
      const failure = wikiFailure

      wikiFailure = undefined

      return { ok: false, status: failure.status, message: failure.message, code: failure.code }
    }

    return { ok: true, value: doc }
  }
  if (op.kind === 'wikiVersions') return { ok: true, value: versions }
  if (op.kind === 'notes') return { ok: true, value: { items: notes } }
  if (op.kind === 'patchWikiBlock') {
    const input = op as unknown as {
      blockId: string
      expectedRevision: number
      text: string
    }

    patchCalls.push(input)
    if (patchConflict > 0) {
      patchConflict--
      doc = { ...doc, revision: doc.revision + 1 }

      return { ok: false, status: 409, message: 'Conflict', code: 'project_wiki_changed' }
    }
    const current = doc.blocks.find((block) => block.id === input.blockId)

    if (!current)
      return { ok: false, status: 404, message: 'Not found', code: 'project_wiki_block_not_found' }
    const block: WikiBlock = {
      id: current.id,
      page: current.page,
      ...(current.heading ? { heading: current.heading } : {}),
      text: input.text,
      by: 'ana',
      sources: current.sources,
    }

    doc = {
      ...doc,
      revision: doc.revision + 1,
      blocks: doc.blocks.map((item) => (item.id === block.id ? block : item)),
    }

    return { ok: true, value: { revision: doc.revision, block } }
  }
  if (op.kind === 'answerWikiSuggestion') {
    const input = op as unknown as {
      blockId: string
      expectedRevision: number
      suggestion: 'accept' | 'dismiss'
    }

    suggestionCalls.push({
      blockId: input.blockId,
      expectedRevision: input.expectedRevision,
      suggestion: input.suggestion,
    })
    const current = doc.blocks.find((block) => block.id === input.blockId)

    if (!current)
      return { ok: false, status: 404, message: 'Not found', code: 'project_wiki_block_not_found' }
    const block: WikiBlock = {
      id: current.id,
      page: current.page,
      ...(current.heading ? { heading: current.heading } : {}),
      text:
        input.suggestion === 'accept'
          ? (current.outdated?.suggestion ?? current.text)
          : current.text,
      by: current.by,
      sources: current.sources,
    }

    doc = {
      ...doc,
      revision: doc.revision + 1,
      blocks: doc.blocks.map((item) => (item.id === block.id ? block : item)),
    }

    return { ok: true, value: { revision: doc.revision, block } }
  }
  if (op.kind === 'saveWikiSettings') {
    const settings = op.settings as Record<string, unknown>

    settingsCalls.push(settings)
    doc = { ...doc, auto: { ...doc.auto, ...settings } }

    return { ok: true, value: doc }
  }
  if (op.kind === 'undoWikiVersion') {
    const input = op as unknown as { revision: number; expectedRevision: number }

    undoCalls.push({ revision: input.revision, expectedRevision: input.expectedRevision })

    return {
      ok: true,
      value: {
        ...doc,
        revision: doc.revision + 1,
        undo: {
          revision: doc.revision + 1,
          undone: [],
          notUndone: [{ page: 'start', title: 'Start', heading: 'How it works', kind: 'changed' }],
        },
      },
    }
  }

  return { ok: true, value: {} }
}
Object.assign(dom, {
  api: {
    mexericaProjects: api,
    appOpenExternal: async (url: string) => {
      opened.push(url)
    },
    atlasStartPersonalCredential: async (provider: string) => ({
      authorizeUrl: `https://example.invalid/${provider}`,
    }),
    atlasListRuntimeInstances: async () => runtimes,
  },
})

dom.window.addEventListener('nuphos:open-in-app', (event) => {
  opened.push(`href:${(event as CustomEvent<string>).detail}`)
})

let container: HTMLElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  queryClient.clear()
  opened.length = 0
  ops.length = 0
  patchCalls.length = 0
  suggestionCalls.length = 0
  settingsCalls.length = 0
  undoCalls.length = 0
  notes = []
  runtimes = []
  patchConflict = 0
  wikiFailure = undefined
  doc = {
    ...baseDoc,
    auto: { ...baseDoc.auto },
    pages: baseDoc.pages.map((page) => ({ ...page })),
    blocks: baseDoc.blocks.map((block) => ({ ...block })),
    changes: baseDoc.changes.map((change) => ({ ...change })),
  }
})

afterEach(async () => {
  if (root) await act(() => root.unmount())
  container?.remove()
})

const wait = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
const buttonByText = (view: ParentNode, text: string) =>
  [...view.querySelectorAll('button')].find((button) => button.textContent?.trim() === text)

async function setText(element: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    dom.window.HTMLTextAreaElement.prototype,
    'value',
  )?.set

  await act(() => {
    setter?.call(element, value)
    element.dispatchEvent(new dom.window.Event('input', { bubbles: true }) as never)
  })
}

async function render(
  filter: string,
  overrides: { tasks?: unknown[]; canEdit?: boolean; onAsk?: (prefix: string) => void } = {},
) {
  const place = wikiPlaceOf(filter)

  assert.ok(place)
  container = dom.document.createElement('div') as unknown as HTMLElement
  dom.document.body.append(container)
  root = createRoot(container)
  const onLeave = () => opened.push('leave')
  const onOpenSettings = () => opened.push('settings')
  const onOpenNote = (note?: { id: string }) => opened.push(`note:${note?.id ?? ''}`)
  const onOpenTask = (task: { ref: string }) => opened.push(`task:${task.ref}`)
  const onOpenConversation = (sessionId: string) => opened.push(`conversation:${sessionId}`)
  const projectValue = { ...project, canEdit: overrides.canEdit ?? true }

  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          CurrentUserContext.Provider,
          { value: { id: 'ana' } as never },
          createElement(ProjectWikiScreen, {
            teamId: team,
            userId: 'ana',
            project: projectValue,
            place,
            tasks: (overrides.tasks ?? []) as never,
            onOpenConversation,
            onLeave,
            onOpenSettings,
            onOpenNote,
            onOpenTask,
            onAsk: overrides.onAsk,
          }),
        ),
      ),
    ),
  )
  await wait()

  return container
}

async function renderSettings() {
  container = dom.document.createElement('div') as unknown as HTMLElement
  dom.document.body.append(container)
  root = createRoot(container)
  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          CurrentUserContext.Provider,
          { value: { id: 'ana' } as never },
          createElement(WikiSettings, { teamId: team, projectId: P }),
        ),
      ),
    ),
  )
  await wait()

  return container
}

test('a Wiki address opens the home with chapters and what changed', async () => {
  const view = await render(`${P}/book`)

  assert.match(view.textContent ?? '', /Acme/)
  assert.match(view.textContent ?? '', /Chapters/)
  assert.match(view.textContent ?? '', /Start/)
  assert.match(view.textContent ?? '', /First paragraph of the start page\./)
  assert.ok(view.querySelector('[role="tree"]'))
  assert.ok(ops.some((op) => op.kind === 'wiki'))
})

test('the home of a book just written has no empty headings', async () => {
  doc = { ...doc, changes: [] }
  const view = await render(`${P}/book`)

  assert.match(view.textContent ?? '', /Chapters/)
  assert.doesNotMatch(view.textContent ?? '', /Changed lately|In progress/)
})

test('a page address opens that page with its parts, sources and pager', async () => {
  const view = await render(`${P}/book/start`)

  assert.ok(view.querySelector('h1')?.textContent === 'Start')
  assert.match(view.textContent ?? '', /How it works/)
  assert.match(view.textContent ?? '', /Where it came from/)
  assert.match(view.textContent ?? '', /README\.md/)
  assert.match(view.textContent ?? '', /Next/)
  assert.match(view.textContent ?? '', /Other page/)
})

test('search finds pages by text and clears', async () => {
  const view = await render(`${P}/book`)
  const input = view.querySelector<HTMLInputElement>('input[aria-label="Search the Wiki"]')

  assert.ok(input)
  await act(() => {
    const setter = Object.getOwnPropertyDescriptor(
      dom.window.HTMLInputElement.prototype,
      'value',
    )?.set

    setter?.call(input, 'second part')
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }) as never)
  })
  await wait()
  assert.match(view.textContent ?? '', /Start/)
  assert.match(view.textContent ?? '', /1 page found/)
})

test('the tree opens a page and ArrowDown moves to the next row', async () => {
  const view = await render(`${P}/book`)
  const tree = view.querySelector<HTMLElement>('[role="tree"]')
  const current = tree?.querySelector<HTMLElement>('[aria-current="page"]')

  assert.ok(tree && current)
  assert.equal(current.textContent, 'Start')
  await act(() => {
    current.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }) as never,
    )
  })
  assert.equal(dom.document.activeElement?.textContent, '1Start')
  await act(() => {
    ;(dom.document.activeElement as HTMLElement).dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as never,
    )
  })
  assert.ok(opened.some((item) => item.endsWith(`/projects/${P}/book/start`)))
})

test('readers see no writing controls on a page they only read', async () => {
  doc = {
    ...doc,
    canEdit: false,
    blocks: [
      blockA,
      {
        ...blockB,
        by: 'maria',
        outdated: { at, reason: 'Looks old.', suggestion: 'Suggested replacement.' },
      },
      blockC,
    ],
  }
  const view = await render(`${P}/book/start`, { canEdit: false })

  try {
    assert.equal(view.querySelector('[aria-label="Edit this part"]'), null)
    assert.equal(buttonByText(view, 'See suggestion'), undefined)
    assert.equal(buttonByText(view, 'Use suggestion'), undefined)
    assert.match(view.textContent ?? '', /How it works/)
  } finally {
    doc = { ...doc, canEdit: true }
  }
})

test('the map moves between page labels with arrows and opens the picked page', async () => {
  const view = await render(`${P}/book/_map`)
  const start = view.querySelector<HTMLElement>('[data-wiki-label="start"]')

  assert.ok(start)
  await act(() => start.focus())
  await act(() =>
    start.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }) as never,
    ),
  )
  const active = dom.document.activeElement as HTMLElement
  const picked = active.dataset.wikiLabel

  assert.notEqual(active, start)
  assert.ok(picked)
  await act(() =>
    active.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as never,
    ),
  )
  assert.ok(opened.some((item) => item.endsWith(`/projects/${P}/book/${picked}`)))
})

test('what changed can undo an update and says which parts stayed', async () => {
  const view = await render(`${P}/book/_changes`)
  const undo = buttonByText(view, 'Undo')

  assert.ok(undo)
  await act(() => undo.click())
  await wait()
  assert.deepEqual(undoCalls, [{ revision: 3, expectedRevision: 3 }])
  assert.match(
    view.textContent ?? '',
    /Partly undone\. These parts stayed as they were: Start · How it works/,
  )
})

test('a page never loads an external image, showing only its alt text', async () => {
  doc = {
    ...doc,
    blocks: [
      blockA,
      {
        ...blockB,
        text: 'Veja ![Foto da tela](https://example.invalid/a.png) e <img src="https://example.invalid/b.png" alt="Diagrama">.',
      },
      blockC,
    ],
  }
  const view = await render(`${P}/book/start`)

  assert.equal(view.querySelector('img'), null)
  assert.match(view.textContent ?? '', /Foto da tela/)
  assert.match(view.textContent ?? '', /Diagrama/)
  assert.equal(view.innerHTML.includes('example.invalid'), false)
})

test('a reader cannot undo an update', async () => {
  doc = { ...doc, canEdit: false }
  const view = await render(`${P}/book/_changes`, { canEdit: false })

  try {
    assert.match(view.textContent ?? '', /New part\./)
    assert.equal(buttonByText(view, 'Undo'), undefined)
  } finally {
    doc = { ...doc, canEdit: true }
  }
})

test('editing a part keeps the draft through a conflict and saves on the new version', async () => {
  patchConflict = 1
  const view = await render(`${P}/book/start`)
  const editButton = view.querySelector<HTMLElement>('[aria-label="Edit this part"]')

  assert.ok(editButton)
  await act(() => editButton.click())
  const area = view.querySelector<HTMLTextAreaElement>('textarea')

  assert.ok(area)
  assert.equal(area.value, 'A second part with a link.')
  await setText(area, 'A new text with link.')
  const save = buttonByText(view, 'Save')

  assert.ok(save)
  await act(() => save.click())
  await wait()
  assert.equal(patchCalls.length, 1)
  assert.equal(patchCalls[0]?.expectedRevision, 3)
  assert.equal(patchCalls[0]?.text, 'A new text with [link](wiki:other).')
  assert.match(view.querySelector('[role="alert"]')?.textContent ?? '', /Wiki changed/)
  assert.equal(view.querySelector('textarea')?.value, 'A new text with link.')
  const retry = buttonByText(view, 'Save')

  assert.ok(retry)
  await act(() => retry.click())
  await wait()
  assert.equal(patchCalls.length, 2)
  assert.equal(patchCalls[1]?.expectedRevision, 4)
  assert.equal(view.querySelector('textarea'), null)
  assert.match(view.textContent ?? '', /A new text with link\./)
  assert.match(view.textContent ?? '', /Written by you\. The update does not change this part\./)
})

test('a suggestion can be opened and used on a person’s part', async () => {
  doc = {
    ...doc,
    blocks: [
      blockA,
      {
        ...blockB,
        by: 'maria',
        outdated: { at, reason: 'Looks old.', suggestion: 'Suggested replacement.' },
      },
      blockC,
    ],
  }
  const view = await render(`${P}/book/start`)
  const see = buttonByText(view, 'See suggestion')

  assert.ok(see)
  await act(() => see.click())
  assert.match(view.textContent ?? '', /Suggested replacement\./)
  const use = buttonByText(view, 'Use suggestion')

  assert.ok(use)
  await act(() => use.click())
  await wait()
  assert.deepEqual(suggestionCalls, [
    { blockId: 'block-b', expectedRevision: 3, suggestion: 'accept' },
  ])
  assert.match(view.textContent ?? '', /Suggested replacement\./)
  assert.equal(buttonByText(view, 'See suggestion'), undefined)
})

test('Ask starts with the page title on a page and with nothing on the home', async () => {
  const asked: string[] = []
  const home = await render(`${P}/book`, { onAsk: (prefix) => asked.push(prefix) })
  const askHome = buttonByText(home, 'Ask')

  assert.ok(askHome)
  await act(() => askHome.click())
  assert.deepEqual(asked, [''])
  await act(() => root.unmount())
  container.remove()
  const page = await render(`${P}/book/start`, { onAsk: (prefix) => asked.push(prefix) })
  const ask = buttonByText(page, 'Ask')

  assert.ok(ask)
  await act(() => ask.click())
  assert.deepEqual(asked, ['', 'About “Start”: '])
})

test('Wiki settings show the owner’s AI and computer and update the switch', async () => {
  runtimes = [
    {
      id: 'r1',
      provider: 'claude-code',
      label: 'Claude Code in Notebook',
      kind: 'local',
      status: 'active',
      local: { ownerUserId: 'ana', deviceId: 'd1', deviceLabel: 'Notebook', signedIn: true },
    },
    {
      id: 'r2',
      provider: 'mexerica-engine',
      label: 'Mexerica AI in Notebook',
      kind: 'local',
      status: 'active',
      local: { ownerUserId: 'ana', deviceId: 'd1', deviceLabel: 'Notebook', signedIn: true },
    },
    {
      id: 'r3',
      provider: 'claude-code',
      label: 'Claude Code in Office',
      kind: 'local',
      status: 'active',
      local: { ownerUserId: 'ana', deviceId: 'd2', deviceLabel: 'Office', signedIn: true },
    },
    {
      id: 'r4',
      provider: 'codex',
      label: 'Codex',
      kind: 'local',
      status: 'active',
      local: { ownerUserId: 'ana', deviceId: 'd5', deviceLabel: 'Codex only', signedIn: true },
    },
    {
      id: 'shared',
      provider: 'claude-code',
      label: 'Shared AI',
      kind: 'local',
      status: 'active',
      local: {
        ownerUserId: 'ana',
        deviceId: 'd3',
        deviceLabel: 'Shared computer',
        shared: { level: 'full' },
        signedIn: true,
      },
    },
    {
      id: 'other',
      provider: 'claude-code',
      label: 'Other AI',
      kind: 'local',
      status: 'active',
      local: { ownerUserId: 'bob', deviceId: 'd4', deviceLabel: 'Other computer', signedIn: true },
    },
  ]
  doc = { ...doc, auto: { on: true, perDay: 6, mine: true, runtimeId: 'r2' } }
  const view = await renderSettings()

  assert.ok(buttonByText(view, 'Open Wiki'))
  const toggle = view.querySelector<HTMLElement>('[role="switch"]')

  assert.ok(toggle)
  assert.equal(toggle.getAttribute('aria-checked'), 'true')
  assert.equal(
    view.querySelector<HTMLElement>('[aria-label="Who writes"]')?.textContent?.trim(),
    'Built-in AI',
  )
  assert.equal(
    view.querySelector<HTMLElement>('[aria-label="Computer"]')?.textContent?.trim(),
    'Notebook',
  )
  assert.equal(
    view.querySelector<HTMLElement>('[aria-label="Daily limit"]')?.textContent?.trim(),
    '6 updates',
  )
  assert.doesNotMatch(view.textContent ?? '', /Shared AI|Other AI|Shared computer|Other computer/)
  const computer = view.querySelector<HTMLElement>('[aria-label="Computer"]')

  assert.ok(computer)
  await act(() => computer.click())
  const options = new Set(
    [...dom.document.querySelectorAll('[role="option"]')].map((option) =>
      option.textContent?.trim(),
    ),
  )

  assert.ok(options.has('Notebook'))
  assert.ok(options.has('Office'))
  assert.equal(options.has('Codex only'), false)
  assert.equal(options.has('Shared computer'), false)
  assert.equal(options.has('Other computer'), false)
  await act(() => computer.click())
  await act(() => toggle.click())
  await wait()
  assert.deepEqual(settingsCalls, [{ on: false }])
  assert.match(view.textContent ?? '', /stays as it is/)
  assert.equal(view.querySelector('[aria-label="Who writes"]'), null)
})

test('Wiki settings show values without controls to someone who cannot edit', async () => {
  runtimes = [
    {
      id: 'r2',
      provider: 'mexerica-engine',
      label: 'Mexerica AI in Notebook',
      kind: 'local',
      status: 'active',
      local: { ownerUserId: 'ana', deviceId: 'd1', deviceLabel: 'Notebook', signedIn: true },
    },
  ]
  doc = { ...doc, canEdit: false, auto: { on: true, perDay: 12, mine: true, runtimeId: 'r2' } }
  const view = await renderSettings()

  assert.equal(view.querySelector('[role="switch"]'), null)
  assert.equal(view.querySelector('[aria-label="Who writes"]'), null)
  assert.equal(view.querySelector('[aria-label="Computer"]'), null)
  assert.equal(view.querySelector('[aria-label="Daily limit"]'), null)
  assert.match(view.textContent ?? '', /Built-in AI/)
  assert.match(view.textContent ?? '', /Notebook/)
  assert.match(view.textContent ?? '', /12 updates/)
})

test('without access the screen says so and shows no page title', async () => {
  wikiFailure = { status: 403, message: 'Forbidden', code: 'project_wiki_forbidden' }
  const view = await render(`${P}/book/start`)

  assert.match(view.textContent ?? '', /access/i)
  assert.equal(view.querySelector('h1')?.textContent ?? '', 'You don’t have access to this Wiki.')
  assert.equal(view.textContent?.includes('Start'), false)
})

test('the first writing turns the Wiki on with an AI of the person that can write it', async () => {
  runtimes = [
    {
      id: 'codex',
      provider: 'codex',
      label: 'Codex',
      kind: 'local',
      status: 'active',
      local: { ownerUserId: 'ana', deviceId: 'd1', deviceLabel: 'Notebook', signedIn: true },
    },
    {
      id: 'claude',
      provider: 'claude-code',
      label: 'Claude Code',
      kind: 'local',
      status: 'active',
      local: { ownerUserId: 'ana', deviceId: 'd1', deviceLabel: 'Notebook', signedIn: true },
    },
  ]
  doc = {
    ...doc,
    revision: 0,
    pages: [],
    blocks: [],
    changes: [],
    auto: { on: false, perDay: 6, mine: false },
  }
  const view = await render(`${P}/book`)

  assert.match(view.textContent ?? '', /Who writes: Claude Code\./)
  await act(() => buttonByText(view, 'Write the Wiki')?.click())
  await wait()
  assert.deepEqual(settingsCalls, [{ on: true, runtimeId: 'claude' }])
  assert.equal(
    ops.some((op) => op.kind === 'refreshWiki'),
    false,
  )
})

test('with the daily limit reached, the page still says when it was last updated', async () => {
  const yesterday = new Date()

  yesterday.setDate(yesterday.getDate() - 1)
  yesterday.setHours(9, 30, 0, 0)
  doc = { ...doc, pending: true, waiting: 'limit', updatedAt: yesterday.toISOString() }
  const view = await render(`${P}/book`)

  assert.match(view.textContent ?? '', /Updated yesterday at 0?9:30/)
})

test('a first writing that failed keeps its pages at hand and tries again when asked', async () => {
  doc = {
    ...doc,
    revision: 0,
    state: 'failed',
    error: 'ai_failed',
    pending: false,
    progress: { done: 1, total: 2 },
  }
  const view = await render(`${P}/book`)

  assert.match(view.textContent ?? '', /The AI could not write the Wiki\./)
  assert.ok(view.textContent?.includes(pageA.title))
  await act(() => buttonByText(view, 'Try again')?.click())
  await wait()
  assert.ok(ops.some((op) => op.kind === 'refreshWiki'))
})

test('each source opens where it lives', async () => {
  notes = [
    {
      id: 'n1',
      kind: 'decision',
      text: 'Ship on Fridays only',
      version: 1,
      authorId: 'ana',
      updatedAt: at,
      forgottenAt: null,
      canManage: true,
    },
  ]
  doc = {
    ...doc,
    pages: [
      {
        ...pageA,
        sources: [
          { kind: 'repo', repo: 'acme/site', paths: ['docs/start here.md'] },
          { kind: 'note', id: 'n1' },
          { kind: 'work', sessionId: 's1' },
        ],
      },
      pageB,
    ],
  }
  const view = await render(`${P}/book/start`, {
    tasks: [{ ref: 't1', sessionId: 's1', title: 'New pricing page', state: 'done' }],
  })

  await act(() => buttonByText(view, 'docs/start here.md')?.click())
  await act(() => buttonByText(view, 'Ship on Fridays only')?.click())
  await act(() => buttonByText(view, 'New pricing page · Done')?.click())
  assert.deepEqual(opened, [
    'https://github.com/acme/site/blob/main/docs/start%20here.md',
    'note:n1',
    'conversation:s1',
  ])
})

test('a closed repository offers to link the person’s own GitHub', async () => {
  doc = { ...doc, closedRepos: ['acme/private'] }
  const view = await render(`${P}/book`)

  await act(() => buttonByText(view, 'Link GitHub')?.click())
  await wait()
  assert.deepEqual(opened, ['https://example.invalid/github'])
})

test('text being edited is kept after leaving the Wiki and when its part goes away', async () => {
  const first = await render(`${P}/book/start`)

  await act(() =>
    first.querySelector<HTMLButtonElement>('button[aria-label="Edit this part"]')?.click(),
  )
  claimUnsavedText('ana')
  await setText(first.querySelector('textarea')!, 'Half a sentence')
  // On disk too, for after the app closes.
  assert.match(JSON.stringify({ ...localStorage }), /Half a sentence/)
  await act(() => root.unmount())
  container.remove()
  doc = { ...doc, revision: doc.revision + 1, blocks: [blockA, blockC] }
  queryClient.clear()
  const view = await render(`${P}/book/start`)

  assert.equal(view.querySelector('textarea')?.value, 'Half a sentence')
  await act(() => buttonByText(view, 'Cancel')?.click())
  assert.equal(view.querySelector('textarea'), null)
  assert.doesNotMatch(view.textContent ?? '', /How it works/)
  assert.doesNotMatch(JSON.stringify({ ...localStorage }), /Half a sentence/)
  localStorage.clear()
})
