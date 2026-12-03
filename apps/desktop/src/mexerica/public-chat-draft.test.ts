import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { mock, test } from 'node:test'

import { appLink } from '../../../backend/src/mexerica/app-link.ts'

import type { AgentChatDeepLinkPayload } from '../../electron/agent-chat-deeplink.ts'
import type { DeepLinkEnvelope } from '../../electron/main/deep-link-delivery.ts'

registerHooks({
  resolve: (specifier, context, next) =>
    /^\.{1,2}\/[^.]+$/u.test(specifier.replace(/^(\.\.\/)+/u, './'))
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})

const chat = appLink('fixture-chat')
const oauth = `${appLink('fixture-oauth')}?state=fixture`
const payload: AgentChatDeepLinkPayload = {
  prompt: 'Fixture draft',
  files: ['fixture.txt'],
  cwd: 'fixture',
  source: 'fixture',
  teamId: 'fixture-team',
  autoSend: true,
}
const ipc = new Map<string, (_event: unknown, value: number) => void>()
const captureMain = mock.fn()
const handleCallback = mock.fn()
const openInTeamAccount = mock.fn(
  (_team: string | null, open: (switched: boolean) => Promise<void>) => open(switched),
)
let ready = false
let switched = false
let pendingOAuth = false

mock.module('electron', {
  namedExports: {
    app: { isReady: () => ready },
    BrowserWindow: {},
    ipcMain: { on: ipc.set.bind(ipc) },
  },
})
mock.module('../../electron/analytics.ts', { namedExports: { captureMain } })
mock.module('../../electron/atlas.ts', {
  namedExports: { completePersonalCredential: assert.fail },
})
mock.module('../../electron/main/account-for-link.ts', {
  namedExports: { openInTeamAccount },
})
mock.module('../../electron/agent-chat-deeplink.ts', {
  namedExports: {
    isAgentChatUrl: (url: string) => url === chat,
    parseAgentChatUrl: () => ({ ...payload }),
  },
})
mock.module('../../electron/github-install.ts', {
  namedExports: {
    isCallbackUrl: (url: string) => url === oauth,
    hasPending: (state: string) => pendingOAuth && state === 'fixture',
    handleCallback,
  },
})
for (const connector of [
  'asana',
  'cloudflare',
  'discord',
  'figma',
  'gitlab',
  'jira',
  'linear',
  'plaud',
  'posthog',
  'sentry',
  'slack',
  'supabase',
  'trello',
  'vercel',
]) {
  mock.module(`../../electron/${connector}-install.ts`, {
    namedExports: { isCallbackUrl: () => false },
  })
}
mock.method(globalThis, 'fetch', () => assert.fail('No network access in this test'))
mock.module('react', {
  namedExports: {
    useLayoutEffect: (effect: () => void) => {
      effect()
    },
  },
})
Object.defineProperty(globalThis, 'requestAnimationFrame', {
  value: (callback: (time: number) => void) => {
    callback(0)

    return 0
  },
})

const { findDeepLinkInArgv, flushPendingDeepLinks, handleDeepLink, initDeepLinkWindowHooks } =
  await import('../../electron/main/deep-links.ts')
const { useComposerSeed } = await import('../components/agent/panel/useComposerSeed.ts')

function windowFixture() {
  const deliveries: { channel: string; payload: unknown }[] = []
  const win = {
    isDestroyed: () => false,
    webContents: {
      isLoading: () => !ready,
      send: (channel: string, envelope: DeepLinkEnvelope) => {
        deliveries.push({ channel, payload: envelope.payload })
        const ack = ipc.get('deep-link:ack')

        assert.ok(ack)
        ack(null, envelope.deliveryId)
      },
    },
  } as unknown as ReturnType<Parameters<typeof initDeepLinkWindowHooks>[0]['showMainWindow']>
  const show = mock.fn(() => win)

  initDeepLinkWindowHooks({ focusedAppWindow: () => (ready ? win : null), showMainWindow: show })

  return { deliveries, show }
}

function fromArgv(url: string) {
  const link = findDeepLinkInArgv(['desktop', '--fixture', url])

  assert.equal(link, url)
  handleDeepLink(link)
}

for (const cold of [true, false]) {
  for (const switchAccount of [false, true]) {
    test(`public chat opens as a draft (${cold ? 'cold' : 'warm'}, ${switchAccount ? 'switched' : 'active'} account)`, () => {
      ready = !cold
      switched = switchAccount
      const { deliveries, show } = windowFixture()

      if (cold) {
        fromArgv(chat)
        assert.deepEqual(deliveries, [])
        ready = true
        flushPendingDeepLinks()
      } else {
        handleDeepLink(chat)
        assert.equal(show.mock.callCount(), 1)
      }

      assert.equal(openInTeamAccount.mock.calls.at(-1)?.arguments[0], payload.teamId)
      assert.equal(deliveries.length, 1)
      assert.equal(deliveries[0]?.channel, 'deep-link:agent-chat')
      const draft = deliveries[0]?.payload as AgentChatDeepLinkPayload
      const upload = mock.fn()
      const send = mock.fn((_text: string, files: string[]) => {
        for (const file of files) upload(file)

        return true
      })
      const insertText = mock.fn()
      let filePaths: string[] = []
      const state = {
        seedAlreadySeen: () => false,
        setFilePaths: (update: (previous: string[]) => string[]) => {
          filePaths = update(filePaths)
        },
      } as unknown as Parameters<typeof useComposerSeed>[0]

      useComposerSeed(state, {
        readOnly: false,
        sendBlocked: false,
        streaming: false,
        pendingSeed: {
          text: draft.prompt,
          filePaths: draft.files,
          autoSend: draft.autoSend,
          nonce: 1,
        },
        onSend: send,
        clearDraft: mock.fn(),
        insertText,
        insertMention: assert.fail,
      })

      assert.equal(send.mock.callCount(), 0, 'the composer must wait for a user action')
      assert.equal(upload.mock.callCount(), 0)
      assert.deepEqual(draft, { ...payload, autoSend: false })
      assert.deepEqual(insertText.mock.calls[0]?.arguments, [payload.prompt, { appendToEnd: true }])
      assert.deepEqual(filePaths, payload.files)
      assert.equal(captureMain.mock.calls.at(-1)?.arguments[1]?.auto_send, false)
    })
  }
}

test('cold launch accepts an app-open link and raises the ready window', () => {
  ready = true
  const { deliveries, show } = windowFixture()

  fromArgv(appLink('open'))
  assert.equal(show.mock.callCount(), 1)
  assert.deepEqual(deliveries, [])
})

test('cold launch routes a pending OAuth callback without opening chat', () => {
  ready = true
  pendingOAuth = true
  const { deliveries, show } = windowFixture()

  fromArgv(oauth)
  assert.deepEqual(handleCallback.mock.calls[0]?.arguments, [oauth])
  assert.equal(show.mock.callCount(), 1)
  assert.deepEqual(deliveries, [])
})

test('cold launch reports an OAuth callback with no pending attempt', () => {
  ready = true
  pendingOAuth = false
  handleCallback.mock.resetCalls()
  const { deliveries } = windowFixture()

  fromArgv(oauth)
  assert.equal(handleCallback.mock.callCount(), 0)
  assert.deepEqual(deliveries, [
    { channel: 'deep-link:connector-stale', payload: { name: 'GitHub' } },
  ])
})
