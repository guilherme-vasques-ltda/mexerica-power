// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { before, mock, test } from 'node:test'

import type { BrowserCall } from './browser-stream.ts'
import type { runBrowserCall as RunBrowserCall } from './browser-tabs.ts'
import type { closeDockTab as CloseDockTab } from './dock-mirror.ts'

type Tab = { id: string; kind: string; title: string; href: string; url?: string }

/** One app window; its renderer answers as the workspace store would, and records what it was asked. */
function appWindow(docks: Record<string, Tab[]>) {
  const asked: string[] = []
  const window = {
    asked,
    sent: [] as unknown[][],
    isDestroyed: () => false,
    isMinimized: () => false,
    restore: () => {},
    isVisible: () => true,
    show: () => {},
    focus: () => {},
    webContents: {
      send: (...args: unknown[]) => window.sent.push(args),
      executeJavaScript: async (script: string) => {
        const [, fn = '', rawArgs = ''] =
          /^window\.(\w+)\?\.\((.*)\) \?\? null$/s.exec(script) ?? []
        const args = JSON.parse(`[${rawArgs}]`) as unknown[]
        const session = String(args[0])

        asked.push(fn)
        if (fn === 'nuphosDockMirror')
          return {
            tabs: docks[session] ?? [],
            activeTabId: docks[session]?.[0]?.id ?? null,
            recent: [{ href: '/teams/t/runtimes', title: 'Runtimes' }],
          }
        if (fn === 'nuphosCloseDockTab') {
          const before = docks[session]?.length ?? 0

          docks[session] = (docks[session] ?? []).filter((tab) => tab.id !== args[1])

          return docks[session].length < before
        }
        if (fn === 'nuphosOpenDockTab') return 'new-tab'

        return null
      },
    },
  }

  return window
}

const browser: Tab = {
  id: 'b1',
  kind: 'team.browser',
  title: 'Create your account',
  href: '/teams/t/browser?url=https%3A%2F%2Fexample.com%2Fsignup',
  url: 'https://example.com/signup',
}
const terminal: Tab = {
  id: 'term',
  kind: 'team.terminal',
  title: 'Local terminal',
  href: '/teams/t/terminal',
}
let window = appWindow({})
let runBrowserCall: typeof RunBrowserCall
let closeDockTab: typeof CloseDockTab

before(async () => {
  mock.module('electron', {
    namedExports: {
      app: { on: () => {}, off: () => {} },
      BrowserWindow: { getAllWindows: () => [window] },
      ipcMain: { on: () => {} },
      nativeImage: {},
      net: { request: () => ({}) },
      session: { fromPartition: () => ({}) },
      webContents: { getAllWebContents: () => [] },
    },
  })
  mock.module('../browser-extensions/manage.ts', { namedExports: { browserSession: () => ({}) } })
  mock.module('../windows.ts', {
    namedExports: { createWindow: () => window, focusedAppWindow: () => window },
  })
  mock.module('./download-notice.ts', { namedExports: { showDownloadNotice: () => {} } })
  ;({ runBrowserCall } = await import('./browser-tabs.ts'))
  ;({ closeDockTab } = await import('./dock-mirror.ts'))
})

const call = (fields: Partial<BrowserCall>): BrowserCall => ({
  action: 'dock',
  team: 't',
  session: 'mine',
  ...fields,
})
const answer = async (fields: Partial<BrowserCall>) => {
  const result = await runBrowserCall(call(fields))
  const text = (result.content as { text: string }[])[0]?.text ?? 'null'

  return { result, value: result.isError ? text : (JSON.parse(text) as unknown) }
}

test("dock mirrors the conversation's whole dock, any page, with the front tab and Recent", async () => {
  window = appWindow({ mine: [browser, terminal], other: [{ ...terminal, id: 'x' }] })

  assert.deepEqual((await answer({})).value, {
    tabs: [browser, terminal],
    activeTabId: 'b1',
    recent: [{ href: '/teams/t/runtimes', title: 'Runtimes' }],
  })
})

test('focus shows any kind of dock tab, only one in this conversation', async () => {
  window = appWindow({ mine: [browser, terminal] })

  assert.equal(
    (await answer({ action: 'focus', session: 'other', dockTab: 'term' })).result.isError,
    true,
  )
  assert.deepEqual(window.sent, [])
  assert.equal((await answer({ action: 'focus', dockTab: 'term' })).result.isError, undefined)
  assert.deepEqual(window.sent, [
    ['agent:focus-session', { sessionId: 'mine', teamId: 't', dockTab: 'term' }],
  ])
})

test("close closes the conversation's own dock tab and nothing else", async () => {
  const docks = { mine: [browser, terminal], other: [{ ...terminal, id: 'theirs' }] }

  window = appWindow(docks)
  assert.equal((await answer({ action: 'close', dockTab: 'theirs' })).result.isError, true)
  assert.deepEqual((await answer({ action: 'close', dockTab: 'b1' })).value, { closed: 'b1' })
  assert.deepEqual(
    docks.mine.map((tab) => tab.id),
    ['term'],
  )
  assert.equal(docks.other.length, 1)
})

test('dock_open opens an app path or a workspace page, and needs one of them', async () => {
  window = appWindow({ mine: [] })

  assert.deepEqual((await answer({ action: 'dock_open', href: '/teams/t/files' })).value, {
    id: 'new-tab',
  })
  assert.deepEqual((await answer({ action: 'dock_open', page: 'team.plans' })).value, {
    id: 'new-tab',
  })
  assert.equal((await answer({ action: 'dock_open' })).result.isError, true)
})

test('closeDockTab revokes uncommitted lease on timeout and keeps waiting if already committed (MEP-909)', async () => {
  const docks = { mine: [browser] }
  let leaseState: 'pending' | 'revoked' | 'committed' = 'pending'
  let releaseDelayedClose!: () => void
  const delayedClose = new Promise<void>((resolve) => {
    releaseDelayedClose = resolve
  })
  const confirmCalls: string[] = []

  window = {
    ...appWindow(docks),
    webContents: {
      send: () => 0,
      executeJavaScript: async (script: string) => {
        const [, fn = '', rawArgs = ''] =
          /^window\.(\w+)\?\.\((.*)\) \?\? null$/s.exec(script) ?? []
        const args = JSON.parse(`[${rawArgs}]`) as unknown[]

        if (fn === 'nuphosDockMirror') {
          return { tabs: docks.mine, activeTabId: 'b1', recent: [] }
        }
        if (fn === 'nuphosCloseDockTab') {
          const opts = args[2] as { closeRequestId?: string } | undefined

          await delayedClose
          confirmCalls.push(opts?.closeRequestId ?? '')
          if (leaseState !== 'pending') return false
          leaseState = 'committed'
          docks.mine = []

          return true
        }

        return null
      },
    },
  }

  // Timeout fires BEFORE renderer confirms -> onTimeout revokes the lease so delayed executeJavaScript cannot close.
  const timedOut = await closeDockTab(call({ action: 'close', dockTab: 'b1' }), {
    onlyIfHidden: true,
    closeRequestId: 'req-timeout',
    timeoutMs: 15,
    onTimeout: () => {
      if (leaseState === 'committed') return false
      leaseState = 'revoked'

      return true
    },
  })

  assert.equal(timedOut.isError, true)
  assert.equal(leaseState, 'revoked')
  releaseDelayedClose()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(confirmCalls, ['req-timeout'])
  assert.equal(docks.mine.length, 1)

  // Converse: once committed BEFORE timeout, closeDockTab waits boundedly (postCommitTimeoutMs) and finishes when answered.
  leaseState = 'committed'
  let releaseCommitted!: () => void
  const committedGate = new Promise<void>((resolve) => {
    releaseCommitted = resolve
  })
  let boundTarget: unknown

  window = {
    ...appWindow(docks),
    webContents: {
      send: () => 0,
      executeJavaScript: async (script: string) => {
        if (script.includes('nuphosDockMirror')) {
          return { tabs: docks.mine, activeTabId: 'b1', recent: [] }
        }
        await committedGate
        docks.mine = []

        return true
      },
    },
  }

  let settled = false
  const committedClose = closeDockTab(call({ action: 'close', dockTab: 'b1' }), {
    onlyIfHidden: true,
    closeRequestId: 'req-committed',
    timeoutMs: 15,
    postCommitTimeoutMs: 200,
    onTargetWindow: (target) => {
      boundTarget = target
    },
    onTimeout: () => false,
  }).then((res) => {
    settled = true

    return res
  })

  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(boundTarget, window.webContents)
  assert.equal(settled, false)
  releaseCommitted()
  const finalResult = await committedClose

  assert.equal(finalResult.isError, undefined)
  assert.equal(docks.mine.length, 0)

  // If the renderer hangs indefinitely AFTER commit, postCommitTimeoutMs bounds the wait cleanly.
  docks.mine = [browser]
  window = {
    ...appWindow(docks),
    webContents: {
      send: () => 0,
      executeJavaScript: async (script: string) => {
        if (script.includes('nuphosDockMirror')) {
          return { tabs: docks.mine, activeTabId: 'b1', recent: [] }
        }

        return new Promise<boolean | null>(() => {})
      },
    },
  }

  const hungResult = await closeDockTab(call({ action: 'close', dockTab: 'b1' }), {
    onlyIfHidden: true,
    closeRequestId: 'req-hung-post-commit',
    timeoutMs: 10,
    postCommitTimeoutMs: 20,
    onTimeout: () => false,
  })

  assert.equal(hungResult.isError, true)
})

test('closeDockTab fires onConfirmedNotClosed only on explicit false and handles late confirmation (MEP-909)', async () => {
  const docks = { mine: [browser] }

  // Case 1: Renderer explicitly returns false after commit -> onConfirmedNotClosed fires immediately.
  let notClosedCount = 0

  window = {
    ...appWindow(docks),
    webContents: {
      send: () => 0,
      executeJavaScript: async (script: string) => {
        if (script.includes('nuphosDockMirror')) {
          return { tabs: docks.mine, activeTabId: 'b1', recent: [] }
        }

        return false
      },
    },
  }
  const confirmedFalse = await closeDockTab(call({ action: 'close', dockTab: 'b1' }), {
    onlyIfHidden: true,
    closeRequestId: 'req-explicit-false',
    onTimeout: () => false,
    onConfirmedNotClosed: () => {
      notClosedCount += 1
    },
  })

  assert.equal(confirmedFalse.isError, true)
  assert.equal(notClosedCount, 1)

  // Case 2: executeJavaScript rejects (crashed/lost response) -> indeterminate, does NOT fire onConfirmedNotClosed.
  notClosedCount = 0
  window = {
    ...appWindow(docks),
    webContents: {
      send: () => 0,
      executeJavaScript: async (script: string) => {
        if (script.includes('nuphosDockMirror')) {
          return { tabs: docks.mine, activeTabId: 'b1', recent: [] }
        }

        throw new Error('renderer crashed')
      },
    },
  }
  const crashedResult = await closeDockTab(call({ action: 'close', dockTab: 'b1' }), {
    onlyIfHidden: true,
    closeRequestId: 'req-crashed',
    onTimeout: () => false,
    onConfirmedNotClosed: () => {
      notClosedCount += 1
    },
  })

  assert.equal(crashedResult.isError, true)
  assert.equal(notClosedCount, 0)

  // Case 3: Post-commit timeout leaves result indeterminate (0 calls), then a late explicit false fires it.
  notClosedCount = 0
  let resolveLate!: (value: boolean | null) => void
  const lateAnswer = new Promise<boolean | null>((resolve) => {
    resolveLate = resolve
  })

  window = {
    ...appWindow(docks),
    webContents: {
      send: () => 0,
      executeJavaScript: async (script: string) => {
        if (script.includes('nuphosDockMirror')) {
          return { tabs: docks.mine, activeTabId: 'b1', recent: [] }
        }

        return lateAnswer
      },
    },
  }
  const timedOutResult = await closeDockTab(call({ action: 'close', dockTab: 'b1' }), {
    onlyIfHidden: true,
    closeRequestId: 'req-late-false',
    timeoutMs: 10,
    postCommitTimeoutMs: 20,
    onTimeout: () => false,
    onConfirmedNotClosed: () => {
      notClosedCount += 1
    },
  })

  assert.equal(timedOutResult.isError, true)
  assert.equal(notClosedCount, 0)

  resolveLate(false)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(notClosedCount, 1)
})

test('closeDockTab fires onConfirmedClosed on late true and aborts waitForCommittedExit across repeated timeout+false cycles (MEP-909)', async () => {
  const docks = { mine: [browser] }
  const guest = new EventEmitter()

  // Simulate 3 repeated post-commit timeout + late `false` cycles on the same live guest.
  for (let cycle = 0; cycle < 3; cycle += 1) {
    let resolveLate!: (value: boolean | null) => void
    const lateAnswer = new Promise<boolean | null>((resolve) => {
      resolveLate = resolve
    })
    let notClosedCalls = 0

    window = {
      ...appWindow(docks),
      webContents: {
        send: () => 0,
        executeJavaScript: async (script: string) => {
          if (script.includes('nuphosDockMirror')) {
            return { tabs: docks.mine, activeTabId: 'b1', recent: [] }
          }

          return lateAnswer
        },
      },
    }
    const result = await closeDockTab(call({ action: 'close', dockTab: 'b1' }), {
      onlyIfHidden: true,
      closeRequestId: `req-cycle-${String(cycle)}`,
      timeoutMs: 10,
      postCommitTimeoutMs: 20,
      onTimeout: () => false,
      waitForCommittedExit: (signal) =>
        new Promise<void>((resolve) => {
          const onDestroyed = () => {
            signal.removeEventListener('abort', onAbort)
            resolve()
          }
          const onAbort = () => {
            guest.off('destroyed', onDestroyed)
            resolve()
          }

          guest.once('destroyed', onDestroyed)
          signal.addEventListener('abort', onAbort, { once: true })
        }),
      onConfirmedNotClosed: () => {
        notClosedCalls += 1
      },
    })

    assert.equal(result.isError, true)
    // AbortSignal cleaned up the destroyed listener when askClose settled -> zero accumulation.
    assert.equal(guest.listenerCount('destroyed'), 0)
    resolveLate(false)
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(notClosedCalls, 1)
    assert.equal(guest.listenerCount('destroyed'), 0)
  }

  // Late `true` after post-commit timeout fires onConfirmedClosed (not onConfirmedNotClosed).
  let confirmedClosed = 0
  let confirmedNotClosed = 0
  let resolveLateTrue!: (value: boolean | null) => void
  const lateTrue = new Promise<boolean | null>((resolve) => {
    resolveLateTrue = resolve
  })

  window = {
    ...appWindow(docks),
    webContents: {
      send: () => 0,
      executeJavaScript: async (script: string) => {
        if (script.includes('nuphosDockMirror')) {
          return { tabs: docks.mine, activeTabId: 'b1', recent: [] }
        }

        return lateTrue
      },
    },
  }
  const timedOut = await closeDockTab(call({ action: 'close', dockTab: 'b1' }), {
    onlyIfHidden: true,
    closeRequestId: 'req-late-true',
    timeoutMs: 10,
    postCommitTimeoutMs: 20,
    onTimeout: () => false,
    onConfirmedClosed: () => {
      confirmedClosed += 1
    },
    onConfirmedNotClosed: () => {
      confirmedNotClosed += 1
    },
  })

  assert.equal(timedOut.isError, true)
  assert.equal(confirmedClosed, 0)
  resolveLateTrue(true)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(confirmedClosed, 1)
  assert.equal(confirmedNotClosed, 0)
})
