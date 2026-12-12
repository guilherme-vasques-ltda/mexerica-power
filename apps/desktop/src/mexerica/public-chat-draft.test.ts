import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { mock, test } from 'node:test'

import { Window } from 'happy-dom'
import { act, createElement } from 'react'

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
  files: ['fixture.png'],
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
  'canva',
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
const readImageAttachment = mock.fn(async (_path: string) => ({ url: 'data:image/png;base64,' }))

mock.module('../api.ts', {
  namedExports: { api: { readImageAttachment }, isNetworkError: assert.fail },
})
mock.module('../i18n/index.ts', { namedExports: { t: (message: string) => message } })
mock.module('../components/agent/panel/composerSerialize.ts', {
  namedExports: {
    focusAtEndSoon: assert.fail,
    readEditorText: () => '',
    renumberImageRefs: assert.fail,
    restoreEditorText: mock.fn(),
  },
})
const dom = new Window()

Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (callback: (time: number) => void) => {
    callback(0)

    return 0
  },
  cancelAnimationFrame: mock.fn(),
})

const { createRoot } = await import('react-dom/client')
const { findDeepLinkInArgv, flushPendingDeepLinks, handleDeepLink, initDeepLinkWindowHooks } =
  await import('../../electron/main/deep-links.ts')
const { useComposerSeed } = await import('../components/agent/panel/useComposerSeed.ts')
const { useComposerState } = await import('../components/agent/panel/useComposerState.ts')
const { useComposerDraft } = await import('../components/agent/panel/useComposerDraft.ts')
const { claimComposerDrafts, loadComposerDraft, saveComposerDraft } =
  await import('../components/agent/panel/composerDrafts.ts')
const { publicChatDraft } = await import('./public-chat-draft.ts')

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
    test(`public chat opens an unread draft (${cold ? 'cold' : 'warm'}, ${switchAccount ? 'switched' : 'active'} account)`, async () => {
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
      const seed = publicChatDraft(draft, 1)
      const upload = mock.fn()
      const send = mock.fn((_text: string, files: string[]) => {
        for (const file of files) upload(file)

        return true
      })
      const insertText = mock.fn()
      const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
      let composer: ReturnType<typeof useComposerState> | undefined

      readImageAttachment.mock.resetCalls()

      function Fixture() {
        composer = useComposerState({
          hero: false,
          readOnly: false,
          streaming: false,
          autoFocus: false,
        })
        useComposerSeed(composer, {
          readOnly: false,
          sendBlocked: false,
          streaming: false,
          pendingSeed: seed,
          onSend: send,
          clearDraft: mock.fn(),
          insertText,
          insertMention: assert.fail,
        })

        return null
      }

      try {
        await act(() => root.render(createElement(Fixture)))
        assert.equal(send.mock.callCount(), 0, 'the composer must wait for a user action')
        assert.equal(upload.mock.callCount(), 0)
        assert.deepEqual(draft, { ...payload, autoSend: false })
        assert.deepEqual(insertText.mock.calls[0]?.arguments, [
          'Fixture draft\n\nWorking directory: fixture\n\nSource: fixture',
          { appendToEnd: true },
        ])
        assert.deepEqual(composer?.filePaths, payload.files)
        assert.equal(captureMain.mock.calls.at(-1)?.arguments[1]?.auto_send, false)
        assert.equal(
          readImageAttachment.mock.callCount(),
          0,
          'no preview read before a user action',
        )
        const localImage = 'picked.png'

        await act(async () => {
          composer?.setFilePaths((paths) => [...paths, localImage])
        })
        assert.deepEqual(
          readImageAttachment.mock.calls.map((call) => call.arguments[0]),
          [localImage],
        )
        readImageAttachment.mock.resetCalls()
        await act(async () => {
          composer?.allowAttachmentPreviews(payload.files)
        })
        assert.deepEqual(
          readImageAttachment.mock.calls.map((call) => call.arguments[0]),
          payload.files,
        )
      } finally {
        await act(() => root.unmount())
      }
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

test('restoring a draft keeps each link attachment unread until it is selected for preview', async () => {
  const files = ['first.png', 'second.png'] as const
  const key = 'fixture-draft'

  claimComposerDrafts('fixture-user')
  saveComposerDraft(key, {
    text: '',
    filePaths: [...files],
    folderPaths: [],
    deferredPreviewPaths: [...files],
  })
  readImageAttachment.mock.resetCalls()
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  let composer: ReturnType<typeof useComposerState> | undefined

  function Fixture() {
    composer = useComposerState({
      hero: false,
      readOnly: false,
      streaming: false,
      autoFocus: false,
    })
    useComposerDraft(composer, key)

    return createElement('div', { ref: composer.ref })
  }

  try {
    await act(async () => {
      root.render(createElement(Fixture))
    })
    assert.deepEqual(composer?.filePaths, files)
    assert.equal(readImageAttachment.mock.callCount(), 0)
    await act(async () => {
      composer?.allowAttachmentPreviews([files[0]])
    })
    assert.deepEqual(
      readImageAttachment.mock.calls.map((call) => call.arguments[0]),
      [files[0]],
    )
    assert.deepEqual(composer?.deferredPreviewPaths, [files[1]])
  } finally {
    await act(() => root.unmount())
  }
})

test('a previous Desktop can load the text without seeing unconfirmed link attachments', async () => {
  const key = 'rollback-fixture'
  const [firstImage, secondImage] = ['linked-first.png', 'linked-second.png'] as const
  const pickedFile = 'picked.txt'
  const draft = {
    text: 'A draft that survives rollback',
    filePaths: [firstImage, pickedFile, secondImage],
    deferredPreviewPaths: [firstImage, secondImage],
    folderPaths: [],
  }

  claimComposerDrafts('fixture-user')
  saveComposerDraft(key, draft)
  const stored = JSON.parse(localStorage.getItem('nuphos.agent.composerDrafts.v1') ?? '{}')
  const legacyDraft = { text: stored.drafts[key].text, filePaths: stored.drafts[key].filePaths }

  readImageAttachment.mock.resetCalls()
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  let composer: ReturnType<typeof useComposerState> | undefined

  function Fixture() {
    composer = useComposerState({
      hero: false,
      readOnly: false,
      streaming: false,
      autoFocus: false,
    })

    return null
  }

  try {
    await act(async () => {
      root.render(createElement(Fixture))
    })
    await act(async () => {
      composer?.setFilePaths(legacyDraft.filePaths)
    })
    assert.equal(legacyDraft.text, draft.text)
    assert.equal(
      readImageAttachment.mock.callCount(),
      0,
      'old-format paths must not trigger a read',
    )
    assert.deepEqual(legacyDraft.filePaths, [pickedFile])
    assert.deepEqual(loadComposerDraft(key), draft)
  } finally {
    await act(() => root.unmount())
  }
})
