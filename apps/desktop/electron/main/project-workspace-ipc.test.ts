// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { before, test, mock } from 'node:test'

import type { IpcMainInvokeEvent } from 'electron'

let auth: AbortController
let handler: typeof import('./project-workspace-ipc.ts').handler
let checkTeam: (team: string) => Promise<unknown>

before(async () => {
  mock.module('../agent/http.ts', {
    namedExports: {
      agentAccount: () =>
        Promise.resolve({ api: 'https://example.invalid', userId: 'user', signal: auth.signal }),
    },
  })
  mock.module('../consent.ts', {
    namedExports: {
      requireMainProcessConsent: () => Promise.resolve(false),
    },
  })
  mock.module('./local-ipc-owner.ts', {
    namedExports: {
      owner: (event: IpcMainInvokeEvent) => {
        if (!event.senderFrame) throw new Error('Invalid origin')

        return event.sender
      },
    },
  })
  mock.module('../project-workspaces/service.ts', {
    namedExports: {
      projectScope: () => 'scope',
      verifyTeam: (_account: unknown, team: string) => checkTeam(team),
      worktreesFor: () => ({}),
    },
  })
  ;({ handler } = await import('./project-workspace-ipc.ts'))
})

function event() {
  const page = Object.assign(new EventEmitter(), { isDestroyed: () => false })

  return { page, ipc: { sender: page, senderFrame: {} } as unknown as IpcMainInvokeEvent }
}

test('rejects unauthorized origins and teams before entering a feature handler', async () => {
  auth = new AbortController()
  checkTeam = () => Promise.reject(new Error('Team forbidden'))
  let called = false
  const request = handler('project-workspaces:list', () => {
    called = true
  })

  await assert.rejects(request({} as IpcMainInvokeEvent, 'other-team', null), /origin/)
  const { ipc, page } = event()

  await assert.rejects(request(ipc, 'other-team', null), /forbidden/)
  assert.equal(called, false)
  assert.equal(page.listenerCount('destroyed'), 0)
})

test('drops late replies on logout and when the originating renderer navigates', async () => {
  for (const change of ['account', 'page']) {
    auth = new AbortController()
    checkTeam = () => Promise.resolve([])
    const { ipc, page } = event()
    let resolvePending!: (value: string) => void
    let resolveStarted!: () => void
    const pending = new Promise<string>((resolve) => {
      resolvePending = resolve
    })
    const started = new Promise<void>((resolve) => {
      resolveStarted = resolve
    })
    const request = handler('project-workspaces:list', () => {
      resolveStarted()

      return pending
    })
    const reply = request(ipc, 'team', null)

    await started
    if (change === 'account') auth.abort()
    else page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    resolvePending('old account data')
    await assert.rejects(reply, /changed/i)
    assert.equal(page.listenerCount('destroyed'), 0)
  }
})

test('the usage channel needs an object request and stops when the page goes away', async () => {
  auth = new AbortController()
  checkTeam = () => Promise.resolve([])
  const { ipc, page } = event()
  const request = handler('project-workspaces:usage', () => ({ bytes: 1 }))

  await assert.rejects(request(ipc, 'team', null as never), /Invalid project request/)
  assert.equal(page.listenerCount('destroyed'), 0)
  const second = event()
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  let started!: () => void
  const begun = new Promise<void>((resolve) => {
    started = resolve
  })
  const slow = handler('project-workspaces:usage', async ({ guard }) => {
    started()
    await pending
    guard()

    return { bytes: 1 }
  })
  const reply = slow(second.ipc, 'team', { id: 'x' })

  await begun
  second.page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  release()
  await assert.rejects(reply, /changed/i)
})
