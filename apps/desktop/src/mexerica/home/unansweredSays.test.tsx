// A Berga or Home action that failed without words of the server says why, once, through the real
// main-side request, the real components and the real toast. What the app sends by itself, and a
// request that outlived its account, stay quiet. An approval that may have been recorded is never
// said to have failed.
import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { afterAll, afterEach, mock, spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { BergaOperation, BergaProposal } from '../berga/contract'
import type { DirectorView } from '../berga/director/director-types'
import type { HomeOperation } from './contract'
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

mock.module('electron', () => ({
  app: {
    getPath: () => '/nowhere',
    getSystemLocale: () => 'en-US',
    isPackaged: false,
    on: () => 0,
  },
  BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
  dialog: {},
  ipcMain: {},
  net: {},
  safeStorage: {},
  shell: {},
  systemPreferences: { getUserDefault: () => '' },
}))
mock.module('../../hooks/useThisComputer', () => ({ useThisComputer: () => null }))

const { authSession } = await import('../../../electron/auth-session.ts')
const { runBerga } = await import('../../../electron/mexerica/berga.ts')
const { runHome } = await import('../../../electron/mexerica/home.ts')
let answer: () => Response = () => new Response()
let sent: string[] = []
const server = Bun.serve({
  port: 0,
  fetch: async (request) => {
    sent.push(await request.text())

    return answer()
  },
})
const closed = Bun.serve({ port: 0, fetch: () => new Response() })
const nobody = closed.url.origin

await closed.stop(true)
afterAll(() => server.stop(true))
afterEach(() => mock.restore())

const team = 'a'.repeat(24)
const id = 'b'.repeat(24)
const user = 'me'
const noop = () => Promise.resolve()
const zoned = { preferencesSaved: false, preferences: { timeZone: 'Pacific/Apia' }, items: [] }
const proposal = (kind: 'bot' | 'handoff' | 'loop_control', name: string) =>
  ({
    id,
    kind,
    name,
    role: 'x',
    originSessionId: 's',
    createdAt: '2026-12-19T00:00:00Z',
    ...(kind === 'loop_control' && {
      operation: 'pause',
      loopId: id,
      loopSummary: {
        reason: name,
        status: 'active',
        checks: 1,
        maxChecks: 9,
        nextCheckAt: null,
        deadlineAt: '2026-12-29T00:00:00Z',
      },
    }),
  }) as BergaProposal
const sending = new Set<object>()
/** What a page has already read when its action fails. */
const read: Record<string, unknown> = {
  automationPermissions: {
    state: 'ready',
    permissions: [{ id, kind: 'open_site', target: 'example.com', current: false }],
  },
  tower: {
    items: [],
    nextCursor: null,
    requests: [],
    bots: [],
    asOf: '',
    proposals: [proposal('bot', 'Ana')],
    loopProposals: [proposal('loop_control', 'News')],
  },
}
const through =
  <Op extends { kind: string }>(run: (team: string, op: Op) => Promise<unknown>) =>
  async (at: string, op: Op) => {
    if (op.kind === 'capabilities') return { ok: true, value: { automationPermissions: 1 } }
    if (op.kind in read) return { ok: true, value: read[op.kind] }
    const request = {}

    sending.add(request)

    return run(at, op)
      .then((reply) => structuredClone(reply))
      .finally(() => sending.delete(request))
  }

Object.assign(dom, {
  api: {
    mexericaBerga: through<BergaOperation>(runBerga),
    mexericaHome: through<HomeOperation>(runHome),
  },
})

const { t } = await import('../../i18n')
const { toast, toastManager } = await import('../../components/ui/toast')
const { queryClient, retryRead } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')
const berga = await import('../berga/client')
const { removeDirectorLesson } = await import('../berga/director/director-client')
const { useDirectorWrites } = await import('../berga/director/useDirectorWrites')
const { BergaInlineProposals } = await import('../berga/BergaInlineProposals')
const { ProposalCard } = await import('../berga/ProposalCard')
const { bergaKeys } = await import('../berga/queries')
const { useOpenBergaChat } = await import('../berga/shell')
const { useBrief } = await import('../berga/useBrief')
const { actOnLoop, readLoops } = await import('../loops/client')
const { AlwaysInAutomation } = await import('../trigger-editor/AlwaysInAutomation')
const { AutomationPermissions } = await import('../trigger-editor/AutomationPermissions')
const { testGate } = await import('../trigger-editor/readsGateClient')
const shown: string[] = []

toastManager.add = (options) => {
  shown.push([options.title, options.description].filter(Boolean).join(' / '))

  return ''
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 15))
const settle = () =>
  act(async () => {
    do await pause()
    while (sending.size > 0)
    await pause()
  })

/** Renders `node`, runs `then` and leaves once everything it sent was answered. */
async function on(node: ReactNode, then: () => unknown) {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  await act(async () =>
    root.render(createElement(QueryClientProvider, { client: queryClient }, node)),
  )
  await settle()
  await act(async () => void then())
  await settle()
  await act(async () => root.unmount())
  host.remove()
}

async function pressing(label: string, node: ReactNode) {
  await on(node, () => {
    const button = [...dom.document.querySelectorAll('button')].find(
      (each) => each.getAttribute('aria-label') === label || each.textContent === label,
    )

    assert.ok(button, `a "${label}" button`)
    button.click()
  })
}

/** Uses a hook the way a page does. */
async function using<T>(hook: () => T, then: (value: T) => unknown) {
  let value: T | undefined
  const Page = () => {
    value = hook()

    return null
  }

  await on(createElement(Page), () => then(value as T))
}
const inline = () =>
  createElement(BergaInlineProposals, {
    teamId: team,
    userId: user,
    sessionId: 's',
    visible: true,
    responseRevision: '1',
  })
const permissions = () =>
  createElement(AutomationPermissions, { teamId: team, triggerId: id, unsaved: false })
const useDirector = () =>
  useDirectorWrites(team, user, { revision: 1, mode: 'learning' } as DirectorView)
const failing = (title: string, run: () => Promise<unknown>) => () =>
  run().then(
    () => assert.fail('it cannot go through'),
    (error: unknown) => void toast.apiError(title, error),
  )
const CONFIRM = 'Could not confirm your decision. Check the Control tower before trying again.'

/** Its title, the way to fail it, and what is said instead of the title when no reply came. */
const actions: [string, () => Promise<unknown>, unsure?: 'decision' | 'permission'][] = [
  [
    'Could not open Berga',
    () =>
      using(
        () => useOpenBergaChat(team, user, noop),
        ({ open }) => open(),
      ),
  ],
  [
    'Could not save',
    () =>
      using(
        () => useBrief({ teamId: team, userId: user }).write,
        (write) => write.mutate({ kind: 'prefs', prefs: { focus: true } }),
      ),
  ],
  ['Could not answer the proposal', () => pressing('Create: Ana', inline()), 'decision'],
  ['Could not answer the proposal', () => pressing('Not now: News', inline()), 'decision'],
  [
    'Could not answer the proposal',
    () =>
      pressing(
        'Approve handoff',
        createElement(ProposalCard, {
          proposal: proposal('handoff', 'Ana'),
          teamId: team,
          refresh: noop,
          onOpenSession: noop,
        }),
      ),
    'decision',
  ],
  [
    'Could not stop the request',
    failing('Could not stop the request', () => berga.stopRequest(team, id)),
  ],
  [
    'Could not save the rule',
    failing('Could not save the rule', () => berga.saveRoute(team, 'bot', 0, null)),
  ],
  [
    'Could not save the Director settings.',
    () => using(useDirector, ({ save }) => save.mutate({ mode: 'off' })),
  ],
  ['Could not check the tasks.', () => using(useDirector, ({ wake }) => wake.mutate('now'))],
  ['Could not restart the conversation.', () => using(useDirector, ({ reset }) => reset.mutate())],
  [
    'Could not save the lesson.',
    failing('Could not save the lesson.', () => removeDirectorLesson(team, id)),
  ],
  [
    'Could not change the loop',
    failing('Could not change the loop', () => actOnLoop(team, 'pauseLoop', id)),
  ],
  [
    'Could not change the loop',
    failing('Could not change the loop', () => actOnLoop(team, 'removeLoop', id)),
  ],
  ['Could not allow it. Try again.', () => pressing('Allow again', permissions()), 'permission'],
  [
    'Could not remove it. It is still allowed.',
    () => pressing('Stop allowing example.com', permissions()),
    'permission',
  ],
  [
    'Could not allow it. Try again.',
    () =>
      pressing(
        'Always in this automation',
        createElement(AlwaysInAutomation, {
          teamId: team,
          offer: { triggerId: id, kind: 'open_site', target: 'example.com', basis: 'c'.repeat(64) },
          onAllowed: () => assert.fail('nothing was allowed'),
        }),
      ),
    'permission',
  ],
  [
    'Could not test the check. Try again.',
    failing('Could not test the check. Try again.', () =>
      testGate(team, id, { steps: [{}] } as never),
    ),
  ],
]
const signIn = (api: string) => authSession.use(api, crypto.randomUUID(), user)

/** What each action shows on screen when it fails on this server. */
async function told(api: string, signedIn = true) {
  const all: string[][] = []

  for (const [, run] of actions) {
    signIn(api)
    if (!signedIn) authSession.set(null, null)
    queryClient.clear()
    shown.length = 0
    await run()
    all.push([...shown])
  }

  return all
}
const unanswered = (reason: string) =>
  actions.map(([title, , unsure]) => {
    if (unsure) return [unsure === 'decision' ? CONFIRM : reason]

    return [`${t(title)} / ${reason}`]
  })
const quiet = actions.map(() => [])

test('with no connection, a timeout, or a proxy answering for a stopped server, each action says so once', async () => {
  const reason = unanswered('Check your connection and try again.')

  assert.deepEqual(await told(nobody), reason)
  answer = () => new Response('<html>Bad gateway</html>', { status: 502 })
  assert.deepEqual(await told(server.url.origin), reason)
  spyOn(globalThis, 'fetch').mockRejectedValue(
    new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
  )
  assert.deepEqual(await told(server.url.origin), reason)
})

test('an answer nobody can read says so too', async () => {
  answer = () => new Response('<html>Welcome</html>')
  assert.deepEqual(await told(server.url.origin), unanswered('Something went wrong. Try again.'))
})

test('what the server answers is still what the person reads', async () => {
  answer = () =>
    Response.json({ error: { code: 'new_code', message: 'Said so.' } }, { status: 403 })
  assert.deepEqual(
    await told(server.url.origin),
    actions.map(([title]) => [`${t(title)} / Said so.`]),
  )
  answer = () =>
    Response.json(
      { error: { code: 'route_not_found', message: 'Route POST /x not found' } },
      { status: 404 },
    )
  assert.deepEqual(await told(server.url.origin), quiet)
})

test('an action that outlived its account, or was aborted, stays quiet', async () => {
  for (const next of ['another', null]) {
    answer = () => {
      authSession.set(next, next && 'someone')

      return Response.json({})
    }
    assert.deepEqual(await told(server.url.origin), quiet)
  }
  assert.deepEqual(await told(server.url.origin, false), quiet, 'signed out already')
  spyOn(globalThis, 'fetch').mockRejectedValue(
    new DOMException('This operation was aborted', 'AbortError'),
  )
  assert.deepEqual(await told(server.url.origin), quiet)
})

test('what the app sends by itself never shows a message', async () => {
  sent = []
  const alone = async (reply: () => Response) => {
    answer = reply
    signIn(server.url.origin)
    queryClient.clear()
    queryClient.setQueryData(bergaKeys.brief(team, user), zoned)
    shown.length = 0
    await using(
      () => useBrief({ teamId: team, userId: user }, true).write,
      (write) => write.mutate({ kind: 'opened', id: 'digest.1' }),
    )

    return [...shown]
  }

  assert.deepEqual(await alone(() => new Response('<html>Bad gateway</html>', { status: 502 })), [])
  assert.deepEqual(
    await alone(() => Response.json({ error: { code: 'x', message: 'No.' } }, { status: 403 })),
    [],
  )
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions()
  const own = [{ preferences: { timeZone } }, { openedId: 'digest.1' }]

  assert.deepEqual(
    sent.map((body) => JSON.parse(body) as unknown),
    [...own, ...own],
  )
})

test('a read that failed is still tried once more, and never for an account that is gone', async () => {
  const again = async (api: string) => {
    const tries: boolean[] = []

    for (const run of [readLoops, berga.readRoute]) {
      signIn(api)
      await run(team, 'bot').then(
        () => assert.fail('the read cannot go through'),
        (error: unknown) => tries.push(retryRead(0, error), retryRead(1, error)),
      )
    }

    return tries
  }
  const once = [true, false, true, false]
  const never = [false, false, false, false]

  assert.deepEqual(await again(nobody), once)
  answer = () => new Response('<html>Bad gateway</html>', { status: 502 })
  assert.deepEqual(await again(server.url.origin), once)
  answer = () => Response.json({ error: { code: 'forbidden', message: 'No.' } }, { status: 403 })
  assert.deepEqual(await again(server.url.origin), never)
  answer = () => {
    authSession.set('another', 'someone')

    return Response.json({})
  }
  assert.deepEqual(await again(server.url.origin), never)
})
