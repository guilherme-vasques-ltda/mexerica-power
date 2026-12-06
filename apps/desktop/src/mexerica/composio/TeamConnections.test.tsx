import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { CatalogCapabilities } from './contract'

const calls: { name: string; args: unknown[] }[] = []
let role: string | undefined = 'ADMINISTRATOR'

const ids = {
  gmail: '64b5f1c2e4b0a1d2c3e4f5c1',
  drive: '64b5f1c2e4b0a1d2c3e4f5c2',
  notion: '64b5f1c2e4b0a1d2c3e4f5c4',
}
const team = {
  version: 1,
  connections: [
    {
      id: ids.gmail,
      toolkit: 'gmail',
      serviceName: 'Gmail',
      status: 'active',
      displayName: 'Gmail 1',
      name: null,
      number: 1,
      memberAllowList: ['u1'],
      listRevision: 4,
      authorizedBy: 'u9',
      viewerIsOwner: true,
      fromShare: true,
    },
    {
      id: ids.notion,
      toolkit: 'notion',
      serviceName: 'Notion',
      status: 'active',
      displayName: 'Notion 1',
      name: null,
      number: 1,
      memberAllowList: [],
      listRevision: 1,
      authorizedBy: 'u2',
      viewerIsOwner: false,
      fromShare: true,
    },
    {
      id: ids.drive,
      toolkit: 'googledrive',
      serviceName: 'Google Drive',
      status: 'active',
      displayName: 'Drive 1',
      name: null,
      number: 1,
      memberAllowList: [],
      listRevision: 0,
      authorizedBy: null,
      orphanedAt: '2026-12-01T00:00:00.000Z',
    },
  ],
}
const requests = {
  version: 1,
  requests: [
    {
      connectionId: '64b5f1c2e4b0a1d2c3e4f5c3',
      requestedBy: 'u1',
      createdAt: '2026-12-01T00:00:00.000Z',
      toolkit: 'notion',
      serviceName: 'Notion',
      identity: 'ana@example.test',
      preview: { name: 'Docs', number: 2, displayName: 'Docs', nameAvailable: false, revision: 9 },
    },
  ],
}

const { parseShareRequests, parseTeamConnections } = await import('./team-contract')

const record =
  (name: string, reply?: unknown) =>
  async (...args: unknown[]) => {
    calls.push({ name, args })

    return reply
  }

mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => role }))
mock.module('../../lib/bindingAccess', () => ({
  memberDisplayName: (member: { name: string }) => member.name,
  useTeamMembers: () => [
    { id: 'u1', name: 'Ana', username: 'ana', email: '', role: 'MEMBER' },
    { id: 'u2', name: 'Bruno', username: 'bruno', email: '', role: 'MEMBER' },
  ],
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (...args: unknown[]) => calls.push({ name: 'toast', args }),
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: () => {},
  },
}))

const windowApi = {
  atlasTeamConnections: record('team', parseTeamConnections(team)),
  atlasShareRequests: record('requests', parseShareRequests(requests)),
  atlasConnectionNames: record('names', null),
  atlasSetTeamConnectionMembers: record('members', null),
  atlasApproveShare: record('approve'),
  atlasDeclineShare: record('decline'),
  atlasStartTeamConnection: record('start'),
  atlasCatalogCapabilities: record('caps', { catalog: true, connections: true }),
}

const { TeamConnections } = await import('./TeamConnections')
const { queryClient } = await import('../../lib/query/client')

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  return dom
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })

async function render(capabilities: CatalogCapabilities) {
  queryClient.clear()
  calls.length = 0
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(TeamConnections, { teamId: 'team', capabilities })))
  await settle()
  const click = async (label: string) => {
    const button = [...dom.document.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === label,
    )

    assert.ok(button, label)
    await act(async () => {
      ;(button as unknown as HTMLElement).click()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
  }

  return { dom, container, click, unmount: () => act(() => root.unmount()) }
}

test('an older server: nothing shows and no team route is read', async () => {
  const view = await render({ catalog: true, connections: true })

  assert.equal(view.container.textContent, '')
  assert.deepEqual(
    calls.filter(({ name }) => name === 'team' || name === 'requests'),
    [],
  )
  await view.unmount()
})

test('team connections without share requests: the list shows, no request is read', async () => {
  const view = await render({ catalog: true, connections: true, teamConnections: true })
  const text = view.container.textContent ?? ''

  assert.ok(text.includes('Team connections'))
  assert.ok(text.includes('Gmail 1'))
  assert.ok(text.includes('Members who can use it: 1'))
  assert.ok(text.includes('Stopped, needs reconnecting'))
  assert.ok(!text.includes('Make private'))
  assert.equal(calls.filter(({ name }) => name === 'requests').length, 0)
  assert.equal(text.includes('Composio'), false)
  await view.unmount()
})

test('a member sees only what lists them, with no administrator action', async () => {
  role = 'MEMBER'
  try {
    const view = await render({ catalog: true, connections: true, teamConnections: true })
    const labels = [...view.container.querySelectorAll('button')].map((b) => b.textContent?.trim())

    assert.ok((view.container.textContent ?? '').includes('Gmail 1'))
    assert.ok(!labels.includes('Connect for the team'))
    assert.ok(!labels.includes('Members'))
    assert.ok(!labels.includes('Remove'))
    assert.ok(!labels.includes('Reconnect'))
    await view.unmount()
  } finally {
    role = 'ADMINISTRATOR'
  }
})

test('the member list is saved with the revision it was read at', async () => {
  const view = await render({ catalog: true, connections: true, teamConnections: true })

  await view.click('Members')
  const bruno = [...view.dom.document.querySelectorAll('label')].find((row) =>
    row.textContent?.includes('Bruno'),
  )
  const box = bruno?.querySelector('input[type="checkbox"]') as HTMLElement | null

  assert.ok(box)
  await act(async () => {
    box.click()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  await view.click('Save')
  assert.deepEqual(calls.find(({ name }) => name === 'members')?.args, [
    'team',
    ids.gmail,
    ['u1', 'u2'],
    4,
  ])
  await view.unmount()
})

test('a request whose name is taken cannot be approved until another name is chosen', async () => {
  const view = await render({
    catalog: true,
    connections: true,
    teamConnections: true,
    shareRequests: true,
  })
  const text = view.container.textContent ?? ''

  assert.ok(text.includes('Requests to share'))
  assert.ok(text.includes('ana@example.test'))
  assert.ok(text.includes('Requested by Ana'))
  await view.click('Review')
  const approve = [...view.dom.document.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === 'Approve',
  ) as unknown as HTMLButtonElement

  assert.equal(approve.disabled, true)
  const input = view.dom.document.querySelector(
    'input[placeholder="Docs"]',
  ) as unknown as HTMLInputElement | null

  assert.ok(input)
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set

    setter?.call(input, 'Docs team')
    input.dispatchEvent(new view.dom.Event('input', { bubbles: true }) as unknown as Event)
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  await view.click('Approve')
  assert.deepEqual(calls.find(({ name }) => name === 'approve')?.args, [
    'team',
    '64b5f1c2e4b0a1d2c3e4f5c3',
    9,
    'Docs team',
  ])
  await view.unmount()
})

const shares = { catalog: true, connections: true, teamConnections: true, shareRequests: true }
const privateButtons = (view: Awaited<ReturnType<typeof render>>) =>
  [...view.container.querySelectorAll('button')].filter(
    (b) => b.textContent?.trim() === 'Make private',
  ).length

test('a server without ownership: "Make private" shows on every active row, as before', async () => {
  const view = await render(shares)

  assert.equal(privateButtons(view), 2)
  await view.unmount()
})

test('a server with ownership: "Make private" shows only on what the reader shared', async () => {
  const view = await render({ ...shares, teamOwnership: true })

  assert.equal(privateButtons(view), 1)
  const row = [...view.container.querySelectorAll('button')]
    .find((b) => b.textContent?.trim() === 'Make private')
    ?.closest('div')

  assert.ok(row?.textContent?.includes('Gmail 1'))
  await view.unmount()
})

test('Reconnect opens a new connection unless the server reconnects in place', async () => {
  const before = await render({ catalog: true, connections: true, teamConnections: true })

  await before.click('Reconnect')
  assert.deepEqual(calls.find(({ name }) => name === 'start')?.args, [
    'team',
    'googledrive',
    undefined,
  ])
  await before.unmount()

  const after = await render({
    catalog: true,
    connections: true,
    teamConnections: true,
    teamReconnect: true,
  })

  await after.click('Reconnect')
  assert.deepEqual(calls.find(({ name }) => name === 'start')?.args, [
    'team',
    'googledrive',
    ids.drive,
  ])
  await after.unmount()
})
