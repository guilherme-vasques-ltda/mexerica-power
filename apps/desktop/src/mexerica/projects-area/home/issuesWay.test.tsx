import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { notifyManager, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import type { IssuesOperation } from '../../../../shared/mexerica/project-issues/request'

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
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
notifyManager.setScheduler(queueMicrotask)

const { answer } = await import('../../../../test-fixtures/projects/issues-server')
const { ISSUES, PROJECT_ID: P } = await import('../../../../test-fixtures/projects/issues-data')

type Op = IssuesOperation | { kind: 'capabilities' | 'list' | 'area' | 'openBot' }

let keeps = true
let sent: Op[] = []
const project = {
  id: P,
  name: 'Aurora',
  folder: 'Mexerica/x',
  repos: [],
  instructions: '',
  rules: [],
  visibility: 'private',
  memberIds: [],
  createdBy: 'ana',
  canEdit: true,
  revision: 1,
}
const api: Record<string, unknown> = {
  agentListConversations: async () => ({ conversations: [] }),
  mexericaProjects: async (_team: string, op: Op) => {
    sent.push(op)
    if (op.kind === 'capabilities')
      return {
        ok: true,
        value: {
          projects: 1,
          projectsArea: 1,
          projectBot: 1,
          ...(keeps && { projectIssues: 1 }),
        },
      }
    if (op.kind === 'list') return { ok: true, value: { projects: [project] } }
    if (op.kind === 'area') return { ok: true, value: { groups: [], placements: [] } }
    if (op.kind === 'openBot')
      return { ok: true, value: { sessionId: 'bot', name: 'Tina', avatar: '05-rembrandt' } }

    return op.kind.startsWith('projectIssue') ? answer('ok', op as IssuesOperation) : { ok: true }
  },
}

Object.assign(dom, {
  api: new Proxy(api, { get: (target, name) => target[String(name)] ?? (async () => null) }),
})

let mounts = 0

mock.module('../../../components/agent/AgentPanel', () => ({
  AgentPanel: ({ sessionId }: { sessionId: string }) => {
    const [mounted] = useState(() => ++mounts)

    return createElement('textarea', { 'data-chat': sessionId, 'data-mount': mounted }, undefined)
  },
}))
mock.module('../../../components/ui/select', () => ({ AppSelect: () => null }))
mock.module('../../plugins/queries', () => ({ usePlugins: () => ({ data: undefined }) }))
mock.module('../useAreaData', () => ({
  linkedConnections: () => [],
  areaKeys: { area: () => ['area'], external: () => ['external'] },
  useNativeTasks: () => ({ byProject: new Map(), settled: true }),
  useExternalTasks: () => ({
    settled: true,
    byProject: new Map(),
    failed: false,
    behindSince: undefined,
  }),
  useProjectArea: () => ({
    area: { groups: [], placements: [] },
    refetch: () => Promise.resolve(),
  }),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { ProjectsPage } = await import('../ProjectsPage')

const ISSUE = ISSUES.find((issue) => issue.identifier === 'LOJ-30')!.id
const page = () => dom.document.body as unknown as HTMLElement
const settle = (ms = 700) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)))
const find = <T extends Element = HTMLElement>(selector: string) =>
  page().querySelector(selector) as T | null
const button = (name: RegExp) =>
  [...page().querySelectorAll<HTMLElement>('button')].find(
    (each) =>
      !each.closest('[inert]') &&
      name.test(each.getAttribute('aria-label') ?? each.textContent ?? ''),
  )
const press = async (element: HTMLElement | null | undefined) => {
  assert.ok(element, 'the control is on screen')
  await act(async () => {
    element.focus()
    element.click()
  })
  await settle()
}
const key = async (target: Element, name: string) => {
  await act(async () => {
    target.dispatchEvent(
      new dom.KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        cancelable: true,
      }) as unknown as Event,
    )
  })
  await settle(100)
}

let at = ''
let unmount = () => Promise.resolve()

async function open(filter: string) {
  const box = dom.document.createElement('div')
  const root = createRoot(box as unknown as HTMLElement)

  function Screen() {
    const [now, setNow] = useState(filter)

    at = now

    return createElement(ProjectsPage, {
      teamId: 'team',
      filter: now,
      onFilterChange: setNow,
      onOpenConversation: () => undefined,
      onOpenAgentChat: () => undefined,
    })
  }

  dom.document.body.append(box)
  unmount = () => act(async () => root.unmount())
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          CurrentUserContext.Provider,
          { value: { id: 'ana', name: 'Ana' } as never },
          createElement(Screen),
        ),
      ),
    ),
  )
  await settle(1500)
}

afterEach(async () => {
  await unmount()
  queryClient.clear()
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  dom.localStorage.setItem('nuphos.locale', 'en')
  sent = []
  keeps = true
})

const asked = () => sent.filter((op) => op.kind.startsWith('projectIssue'))

test('a server without the issues keeps the panel as it was, and the address shows the chat', async () => {
  keeps = false
  await open(`${P}/issues`)

  assert.equal(find('[role="tab"]'), null)
  assert.equal(find('.project-home-issues'), null)
  assert.ok(find('textarea[data-chat="bot"]'))
  assert.equal(find('.project-home-chat')?.getAttribute('data-covered'), 'false')
  assert.equal(asked().length, 0)
})

test('from the tab to an issue and back lands where the person was, the chat untouched', async () => {
  await open(P)
  assert.equal(asked().length, 0)
  await press(button(/^Issues$/))
  const row = () => find(`[data-panel-issue="${ISSUE}"]`)
  const mounted = find('[data-chat]')!.getAttribute('data-mount')

  await press(row())
  assert.equal(at, `${P}/issues/${ISSUE}`)
  assert.equal(find('.project-home-chat')?.getAttribute('data-covered'), 'true')
  assert.ok(find('.project-home-issues')?.contains(dom.document.activeElement as never))
  await press(button(/^Back to the issues$/))
  assert.equal(at, `${P}/issues`)
  await press(button(/^Back to the project$/))
  assert.equal(at, P)
  assert.equal(find('.project-home-issues'), null)
  assert.equal(find('[data-chat]')!.getAttribute('data-mount'), mounted)
  assert.equal(dom.document.activeElement as unknown, row())
})

test('the tabs leave the panel its height, and the workspace button its corner', async () => {
  const style = dom.document.createElement('style')

  style.textContent = `${readFileSync(new URL('project-home.css', import.meta.url), 'utf8')}
    .flex { display: flex }
    div.project-home { --project-bar-end: 44px }`
  dom.document.body.append(style)
  await open(P)
  const shown = () =>
    [...page().querySelectorAll('.project-home-side [role="tabpanel"]')].map(
      (panel) => dom.getComputedStyle(panel as never).display,
    )

  assert.deepEqual(shown(), ['flex', 'none'])
  assert.equal(
    dom.getComputedStyle(find('.project-home-side .project-home-bar') as never).paddingRight,
    '44px',
  )
  await press(button(/^Issues$/))
  assert.deepEqual(shown(), ['flex'])
})

test('the last tab is remembered for the project', async () => {
  await open(P)
  await press(button(/^Issues$/))
  await unmount()
  dom.document.body.innerHTML = ''
  await open(P)

  assert.equal(find('[role="tab"][aria-selected="true"]')?.textContent, 'Issues')
})

test('the keys of the issues are silent in the chat and with the area closed', async () => {
  await open(P)
  const dialog = () => find('[role="dialog"]')

  await key(find('[data-chat]')!, 'c')
  await key(dom.document.body as unknown as Element, 'c')
  assert.equal(dialog(), null)
  await press(button(/^Issues$/))
  await press(button(/^See list and board$/))
  await key(find('[data-chat]')!, 'c')
  assert.equal(dialog(), null)
  await key(find('.project-home-issues [data-open]')!, '?')
  assert.ok(dialog())
})

test('a Task started from the tab opens inside the project', async () => {
  await open(P)
  await press(button(/^Issues$/))
  await press(button(/^Start a Job on /))
  await press(
    [...page().querySelectorAll<HTMLElement>('[role="dialog"] button')].find(
      (each) => each.textContent === 'Start Job',
    ),
  )

  assert.equal(at, `${P}/work/started`)
  assert.ok(find('[data-chat="started"]'))
})
