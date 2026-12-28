// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The link the provider's page comes back with, by the door each system uses: Windows and Linux start
// the app again with it among the arguments, macOS hands it over with `open-url`.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { before, beforeEach, mock, test } from 'node:test'

import { appLink } from '../../../backend/src/mexerica/app-link.ts'

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && !/\.[a-z]+$/u.test(specifier)) {
      try {
        return next(`${specifier}.ts`, context)
      } catch {
        return next(specifier, context)
      }
    }

    return next(specifier, context)
  },
})

const LINK = `${appLink('mail-sign-in-callback')}?state=s&code=c`
const calls: string[] = []
const sent: { channel: string; payload: unknown }[] = []
let links: typeof import('../main/deep-links.ts')
let signIn: typeof import('./mail-sign-in.ts')
let page: string

class AtlasHttpError extends Error {}

const nothing = () => undefined
const win = {
  isDestroyed: () => false,
  webContents: {
    isLoading: () => false,
    send: (channel: string, { payload }: { payload: unknown }) => sent.push({ channel, payload }),
  },
}

before(async () => {
  mock.module('electron', {
    namedExports: {
      app: { isReady: () => true, on: nothing, getPath: () => '/nowhere', isPackaged: true },
      BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
      ipcMain: { on: nothing, handle: nothing },
      shell: { openExternal: async () => undefined },
      net: {},
      safeStorage: { isEncryptionAvailable: () => false },
      session: {},
    },
  })
  mock.module('../analytics.ts', { namedExports: { captureMain: nothing } })
  mock.module('../atlas.ts', { namedExports: { completePersonalCredential: nothing } })
  mock.module('../main/account-for-link.ts', { namedExports: { openInTeamAccount: nothing } })
  mock.module('../agent/http.ts', {
    namedExports: {
      AtlasHttpError,
      agentAccount: async () => ({
        userId: 'ana',
        api: 'https://api.example.invalid',
        token: 't',
        signal: new AbortController().signal,
      }),
      callJson: async (_method: string, path: string) => {
        calls.push(path)

        return path.endsWith('/complete') ? { account: { id: 'g' } } : { authorizeUrl: page }
      },
    },
  })
  links = await import('../main/deep-links.ts')
  signIn = await import('./mail-sign-in.ts')
  links.initDeepLinkWindowHooks({
    focusedAppWindow: () => win as never,
    showMainWindow: () => win as never,
  })
})

beforeEach(() => {
  calls.length = 0
  sent.length = 0
})

const finished = async () => {
  for (let turn = 0; turn < 50 && !sent.length; turn++)
    await new Promise((done) => setTimeout(done, 5))

  return sent[0]
}

test('Windows and Linux find the link among the arguments', () => {
  for (const argv of [
    [String.raw`C:\Program Files\Mexerica\Mexerica.exe`, LINK],
    ['/opt/Mexerica/mexerica', '--allow-file-access-from-files', LINK],
    ['/opt/Mexerica/mexerica', `${appLink('mail-sign-in-callback')}?error=access_denied`],
  ])
    assert.equal(links.findDeepLinkInArgv(argv), argv.at(-1))
  for (const other of [
    LINK.replace('mail-sign-in-callback', 'mail-sign-in-callback.evil.example'),
    LINK.replace(/^[^:]+:/u, 'https:'),
    LINK.replace(/^[^:]+:/u, 'nuphos:'),
  ])
    assert.equal(links.findDeepLinkInArgv(['app', other]), null)
})

const PAGES = {
  gmail: 'https://accounts.google.com/o/oauth2/v2/auth?state=s',
  outlook: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=s',
}

for (const [system, open] of [
  ['Windows and Linux', (url: string) => links.findDeepLinkInArgv(['app', url])],
  ['macOS', (url: string) => url],
] as const)
  for (const provider of ['gmail', 'outlook'] as const)
    test(`${system}: the link finishes the ${provider} sign-in and the page hears of it`, async () => {
      page = PAGES[provider]
      await signIn.startMailSignIn('ana', 'team', { provider, access: ['read'], displayName: '' })
      const url = open(LINK)

      assert.ok(url)
      links.handleDeepLink(url)
      assert.deepEqual(await finished(), {
        channel: 'deep-link:mail-sign-in',
        payload: { userId: 'ana', teamId: 'team', account: { id: 'g' } },
      })
      assert.deepEqual(calls, [
        '/mexerica-mail/v1/team/sign-in',
        '/mexerica-mail/v1/team/sign-in/complete',
      ])
    })
