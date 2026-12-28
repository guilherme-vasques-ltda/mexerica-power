import assert from 'node:assert/strict'

import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { Component, StrictMode, act, createElement, useEffect, useRef, useState } from 'react'

import type { AtlasTeam } from '../../types'
import type { WorkspaceProps } from './workspaceProps'
import type { ReactNode } from 'react'
import type { Root } from 'react-dom/client'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
for (const [key, value] of Object.entries({
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const doc = (accepted: boolean) => ({
  requiredVersion: '1',
  version: accepted ? '1' : null,
  accepted,
  acceptedAt: null,
  updatedAt: null,
})
const team = (name: string) => ({ id: 'a'.repeat(24), name }) as AtlasTeam
const nothing = () => null

let accepted = true
let requests = 0
let answer: () => Promise<AtlasTeam[]>
let panes = 1
let paneUser: string | null = null
let paneFails = false
/** Requests already sent when the first pane rendered. */
let sentBeforePane: number | null = null
let shown: string[] = []
let unreachable = false
let pane: { loadTeams: () => Promise<void> }
let retries: { run: () => void; ms: number }[] = []

Object.defineProperty(dom, 'api', {
  configurable: true,
  value: {
    mexericaLegalConsentRead: () =>
      Promise.resolve({
        supported: true,
        status: {
          version: '1',
          terms: doc(accepted),
          privacy: doc(accepted),
          allAccepted: accepted,
        },
      }),
    mexericaLegalConsentSave: () => {
      accepted = true

      return Promise.resolve({
        version: '1',
        terms: doc(true),
        privacy: doc(true),
        allAccepted: true,
      })
    },
    onMexericaLegalConsentChanged: () => nothing,
    atlasListTeams: () => {
      requests += 1

      return answer()
    },
  },
})

const { createWorkspaceState } = await import('./store/workspaceState')
const { createWorkspaceStore } = await import('./store/workspaceStore')
const { useWorkspaceTeams } = await import('./useWorkspaceTeams')

const setTeams = (teams: AtlasTeam[]) => {
  shown = teams.map((each) => each.name)
}
const setBackendUnreachable = (value: boolean) => {
  unreachable = value
}

// The pane's own teams hook, without the rest of the workspace around it.
function Pane({ user }: WorkspaceProps) {
  sentBeforePane ??= requests
  if (paneFails) throw new Error('pane')
  const [store] = useState(() => createWorkspaceStore(createWorkspaceState()))
  const ws = useWorkspaceTeams({
    user: paneUser ? { ...user, id: paneUser } : user,
    setTeams,
    workspaceStore: store,
    workspaceActions: store.actions,
    setError: nothing,
    setTeamsLoading: nothing,
    setBackendUnreachable,
    backendRetryTimerRef: useRef(null),
    loadTeamsTokenRef: useRef(0),
    setTeamsLoaded: nothing,
    updateActiveTab: nothing,
  } as never)

  useEffect(() => {
    pane = ws
  })

  return null
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    return this.state.failed ? null : this.props.children
  }
}

mock.module('./WorkspaceSplits', () => ({
  WorkspaceSplits: (props: WorkspaceProps) =>
    Array.from({ length: panes }, (_, index) =>
      createElement(Boundary, { key: index, children: createElement(Pane, props) }),
    ),
}))

const { Workspace } = await import('./Workspace')
const { LegalConsentGate } = await import('../../mexerica/legal-consent/LegalConsentGate')
const { createRoot } = await import('react-dom/client')

const body = dom.document.body
const click = (el: unknown) =>
  act(async () => {
    ;(el as HTMLElement).click()
  })

let root: Root
let users = 0
let userId = ''

async function open({ strict = false } = {}) {
  const host = dom.document.createElement('div')

  body.append(host)
  root = createRoot(host as unknown as HTMLElement)
  const gate = createElement(LegalConsentGate, {
    userId,
    onLogout: nothing,
    children: createElement(Workspace, {
      user: { id: userId } as never,
      onLogout: () => Promise.resolve(),
      onUserUpdated: nothing,
    }),
  })

  await act(async () => root.render(strict ? createElement(StrictMode, null, gate) : gate))
}

beforeEach(() => {
  body.innerHTML = ''
  // Each test is a page of its own: the early listing goes out once per account.
  users += 1
  userId = `user-${String(users)}`
  accepted = true
  requests = 0
  answer = () => Promise.resolve([team('Pomar')])
  panes = 1
  paneUser = null
  paneFails = false
  sentBeforePane = null
  shown = []
  unreachable = false
  retries = []
  dom.setTimeout = ((run: () => void, ms: number) => {
    retries.push({ run, ms })

    return retries.length
  }) as never
})

afterEach(async () => {
  await act(async () => root.unmount())
})

test('a normal start asks for the teams once, before the panes render', async () => {
  await open()

  assert.equal(sentBeforePane, 1)
  assert.equal(requests, 1)
  assert.deepEqual(shown, ['Pomar'])
})

test('nothing is asked before the consent, nor while its form is shown', async () => {
  accepted = false
  await open()
  assert.ok(body.querySelector('#legal-consent-terms'))
  assert.equal(requests, 0)

  for (const id of ['terms', 'privacy']) await click(body.querySelector(`#legal-consent-${id}`))
  assert.equal(requests, 0)
  await click(
    [...body.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Accept and continue',
    ),
  )
  assert.equal(requests, 1)
  assert.deepEqual(shown, ['Pomar'])
})

test('a network failure of the early request retries after 1.5 s with a new one', async () => {
  answer = () => Promise.reject(new Error('TypeError: fetch failed'))
  await open()
  assert.equal(requests, 1)
  assert.equal(unreachable, true)
  assert.deepEqual(
    retries.map((retry) => retry.ms),
    [1500],
  )

  answer = () => Promise.resolve([team('Pomar')])
  await act(async () => retries[0].run())
  assert.equal(requests, 2)
  assert.equal(unreachable, false)
  assert.deepEqual(shown, ['Pomar'])
})

test('loading the teams again makes a new request', async () => {
  await open()
  answer = () => Promise.resolve([team('Horta')])
  await act(() => pane.loadTeams())
  assert.equal(requests, 2)
  assert.deepEqual(shown, ['Horta'])
})

test('an early result of another account is not used', async () => {
  paneUser = 'someone-else'
  answer = () => Promise.resolve([team(requests === 1 ? 'Pomar' : 'Horta')])
  await open()
  assert.equal(requests, 2)
  assert.deepEqual(shown, ['Horta'])
})

test('a listing no pane took is not kept for later', async () => {
  paneFails = true
  await open()
  assert.equal(requests, 1)
  await act(async () => root.unmount())

  paneFails = false
  answer = () => Promise.resolve([team('Horta')])
  await open()
  assert.equal(requests, 2)
  assert.deepEqual(shown, ['Horta'])
})

test('two split panes ask twice, once for each', async () => {
  panes = 2
  await open()
  assert.equal(requests, 2)
})

test('StrictMode, which runs the effect twice, asks twice', async () => {
  await open({ strict: true })
  assert.equal(requests, 2)
})
