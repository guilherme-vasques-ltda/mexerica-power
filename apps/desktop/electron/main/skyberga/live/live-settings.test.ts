// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { preferences } from '../../mexerica/skyberga/preferences.ts'
import { isSettingsPatch, SETTINGS_IPC } from '../../mexerica/skyberga/settings-wire.ts'
import { createSkybergaPreloadApi } from '../../../preload-parts/skyberga.ts'
import { resolveSkybergaPreloadApi } from '../../../../src/mexerica/skyberga/preload-adapter.ts'
import { createLiveKeyPrompt, testLiveKey } from './live-key-prompt.ts'
import { createCredentialFlow } from '../../mexerica/skyberga/credential-flow.ts'
import type { WebContents } from 'electron'
import { LIVE_KEY_PROMPT } from './live-key-wire.ts'
import { liveAccounts } from './live-provider.ts'
import { scopedDecisionKeychain, scopedItemName } from '../../mexerica/skyberga/byok-settings.ts'

test('choosing what goes live allows it, and the choice is remembered for that account', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'live-preferences-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const prefs = preferences(dir)
  const config = {
    provider: 'gemini_live',
    credentialSource: 'byok',
    voiceEnabled: true,
    videoEnabled: false,
    maxFps: 1,
  } as const
  const enable = { liveConsent: true, liveConsentFor: config }

  assert.equal(prefs.load('a').enabled, true)
  assert.equal(prefs.update('a', { liveConfig: config }).liveConsent, true)
  const next = preferences(dir)

  assert.equal(next.load('b').liveConsent, false)
  assert.deepEqual(next.load('a').liveConfig, config)
  assert.equal(next.load('a').liveConsent, true)
  assert.equal(
    next.update('a', { liveConfig: { ...config, videoEnabled: true } }).liveConsent,
    true,
  )
  assert.throws(() => next.update('a', enable))
  next.update('a', { liveConfig: config })
  next.update('a', { enabled: false })
  assert.throws(() => next.update('a', enable))
  assert.equal(preferences(dir).update('a', { enabled: true }).liveConsent, true)
  // Turned off by the person, it stays off across a restart too.
  next.update('a', { liveConsent: false })
  assert.equal(preferences(dir).load('a').liveConsent, false)
})

test('production preload and UI report dedicated Live keys independently of Decisions', async () => {
  const keys = new Map<string, string>()
  let trusted = true
  const prompt = createLiveKeyPrompt(
    {
      set: async (account, value) => {
        keys.set(account, value)
      },
    },
    () => {},
    async (_sender, options) => {
      const flow = createCredentialFlow(options)

      assert.equal(await flow.run('save', 'test-only-live-key'), 'untested')
      assert.equal(await flow.run('test', 'test-only-live-key'), 'tested')

      return (await flow.run('save', 'test-only-live-key')) === 'saved'
    },
    async () => true,
  )
  const preload = createSkybergaPreloadApi(
    {
      async invoke(channel, provider) {
        if (channel === LIVE_KEY_PROMPT) return prompt(provider, () => trusted, {} as WebContents)
        assert.equal(channel, SETTINGS_IPC.load)

        return {
          enabled: true,
          allowAct: false,
          listenWhilePointing: false,
          userApps: [],
          mandatoryApps: [],
          shortcuts: { pointAndAsk: 'ctrl+shift', focusHud: 'ctrl+shift+space' },
          decision: { source: 'cloud', consent: false, availability: 'offline' },
          cloudSpend: null,
          keySaved: false,
          geminiKeySaved: true,
          openaiKeySaved: true,
          geminiLiveKeySaved: keys.has(liveAccounts.gemini_live),
          openaiRealtimeKeySaved: keys.has(liveAccounts.openai_realtime),
        }
      },
      on: () => undefined,
      removeListener: () => undefined,
    },
    true,
  )
  const api = resolveSkybergaPreloadApi({ mexericaSkyberga: preload })

  assert.ok(api?.live && api.settings.openLiveKeyPrompt)
  const before = await api.settings.load()

  assert.equal(before.geminiLiveKeySaved, false)
  assert.equal(before.openaiRealtimeKeySaved, false)
  const result = await api.settings.openLiveKeyPrompt('gemini_live')

  assert.equal(result.saved, true)
  assert.equal(keys.get(liveAccounts.gemini_live), 'test-only-live-key')
  assert.equal(result.settings.geminiLiveKeySaved, true)
  assert.equal(result.settings.openaiRealtimeKeySaved, false)
  assert.ok(!JSON.stringify(result).includes('test-only-live-key'))
  trusted = false
  assert.equal((await api.settings.openLiveKeyPrompt('openai_realtime')).saved, false)
  assert.equal(keys.size, 1)
  trusted = true
  const openai = await api.settings.openLiveKeyPrompt('openai_realtime')

  assert.equal(openai.settings.openaiRealtimeKeySaved, true)
  assert.equal(keys.size, 2)
})

test('Live key tests obtain but never use a short-lived provider credential and send no media', async () => {
  const fakeCredential = 'fixture-only'
  const signal = new AbortController().signal

  for (const provider of ['gemini_live', 'openai_realtime'] as const) {
    const google = provider === 'gemini_live'

    assert.equal(
      await testLiveKey(provider, fakeCredential, signal, async (url, request) => {
        assert.equal(
          String(url),
          google
            ? 'https://generativelanguage.googleapis.com/v1beta/auth_tokens'
            : 'https://api.openai.com/v1/realtime/client_secrets',
        )
        assert.equal(request?.method, 'POST')
        assert.doesNotMatch(String(request?.body), /fixture-only|input_audio|image|conversationId/)
        assert.equal(request?.redirect, 'error')
        const headers = new Headers(request?.headers)

        assert.equal(
          headers.get(google ? 'x-goog-api-key' : 'authorization'),
          google ? fakeCredential : `Bearer ${fakeCredential}`,
        )

        return google
          ? Response.json({ name: 'fixture-grant' })
          : new Response(null, { status: 401 })
      }),
      google,
    )
  }
})

test('a cost cap patch is accepted only as whole cents within range', () => {
  assert.equal(isSettingsPatch({ liveCapCents: 100 }), true)
  for (const wrong of [0, 9, 2001, 1.5, '100', null])
    assert.equal(isSettingsPatch({ liveCapCents: wrong }), false, String(wrong))
})

test('the cost cap is kept per account and survives a restart', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'live-cap-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  preferences(dir).update('person', { liveCapCents: 500 })
  assert.equal(preferences(dir).load('person').liveCapCents, 500)
  assert.equal(preferences(dir).load('other').liveCapCents, undefined)
})

test('the key saved in Connect your AI is offered for Live, tested and copied only in main', async () => {
  const keys = new Map<string, string>()
  const probed: string[] = []
  let offered: boolean | undefined
  let available = true
  const existing = {
    hasExisting: async (source: 'gemini' | 'openai') => available && source === 'openai',
    existingKey: async (source: 'gemini' | 'openai', current: () => boolean) =>
      source === 'openai' && current() ? 'fixture-connect-ai-key' : null,
  }
  const prompt = createLiveKeyPrompt(
    {
      set: async (account, value) => {
        keys.set(account, value)
      },
    },
    () => {},
    async (_sender, options) => {
      offered = options.reuse !== undefined
      if (!options.reuse) return false
      const flow = createCredentialFlow(options)

      assert.equal(await flow.run('reuse', 'fixture-from-page'), 'denied')

      return (await flow.run('reuse')) === 'saved'
    },
    async (_provider, key) => {
      probed.push(key)

      return true
    },
    existing,
  )

  assert.deepEqual(await prompt('openai_realtime', () => true, {} as WebContents), { saved: true })
  assert.equal(offered, true)
  assert.deepEqual(probed, ['fixture-connect-ai-key'])
  assert.equal(keys.get(liveAccounts.openai_realtime), 'fixture-connect-ai-key')
  // Google has nothing saved there: nothing is offered and nothing is read.
  assert.deepEqual(await prompt('gemini_live', () => true, {} as WebContents), { saved: false })
  assert.equal(offered, false)
  available = false
  assert.deepEqual(await prompt('openai_realtime', () => true, {} as WebContents), { saved: false })
  assert.equal(offered, false)
  assert.equal(keys.size, 1)
})

test('a saved key the provider refuses is not copied for Live', async () => {
  const keys = new Map<string, string>()
  const prompt = createLiveKeyPrompt(
    {
      set: async (account, value) => {
        keys.set(account, value)
      },
    },
    () => {},
    async (_sender, options) => (await createCredentialFlow(options).run('reuse')) === 'saved',
    async () => false,
    {
      hasExisting: async () => true,
      existingKey: async () => 'fixture-refused-key',
    },
  )

  assert.deepEqual(await prompt('gemini_live', () => true, {} as WebContents), { saved: false })
  assert.equal(keys.size, 0)
})

test('a Live key copied for one account and server is never seen or used by another', async () => {
  const items = new Map<string, string>()
  const store = {
    get: async (name: string) => items.get(name) ?? null,
    set: async (name: string, value: string) => {
      items.set(name, value)
    },
    delete: async (name: string) => {
      items.delete(name)
    },
  }
  let signedIn = 'https://one.example.test#user-a'
  const keychain = scopedDecisionKeychain(store, () => signedIn)
  const prompt = createLiveKeyPrompt(
    keychain,
    () => {},
    async (_sender, options) => (await createCredentialFlow(options).run('reuse')) === 'saved',
    async () => true,
    { hasExisting: async () => true, existingKey: async () => 'fixture-account-a-key' },
  )

  assert.deepEqual(await prompt('openai_realtime', () => true, {} as WebContents), { saved: true })
  assert.equal(await keychain.get(liveAccounts.openai_realtime), 'fixture-account-a-key')
  assert.equal(await keychain.get(liveAccounts.openai_live), 'fixture-account-a-key')
  // Nothing lands on the name every account of this Mac profile would read.
  assert.equal(items.has(liveAccounts.openai_realtime), false)
  assert.deepEqual([...items.keys()], [scopedItemName(liveAccounts.openai_realtime, signedIn)])
  for (const other of ['https://one.example.test#user-b', 'https://two.example.test#user-a']) {
    signedIn = other
    assert.equal(await keychain.get(liveAccounts.openai_realtime), null, other)
    assert.equal(await keychain.get(liveAccounts.openai_live), null, other)
  }
  // An unscoped item left by an older version is not handed to whoever signs in.
  items.set(liveAccounts.gemini_live, 'fixture-ownerless-key')
  assert.equal(await keychain.get(liveAccounts.gemini_live), null)
})
