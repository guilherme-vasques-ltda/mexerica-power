// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { guardSettings } from '../../../../src/mexerica/skyberga/settings-guard.ts'
import { createSkybergaPreloadApi } from '../../../preload-parts/skyberga.ts'

import { preferences } from './preferences.ts'
import { registerSkybergaSettingsIpc } from './settings-ipc.ts'
import { DEFAULT_QUICK_SETTINGS, effectiveQuickSettings, SETTINGS_IPC } from './settings-wire.ts'

import type { SkybergaSettingsPatch } from './settings-wire.ts'
import type { IpcMain, IpcMainInvokeEvent, Protocol, WebContents, WebFrameMain } from 'electron'

const accountFile = (dir: string, account: string) =>
  join(dir, `skyberga-${createHash('sha256').update(account).digest('hex')}.json`)

const noop = () => {
  /* intentionally empty */
}
const noopAsync = async () => {
  /* intentionally empty */
}
const subscribeNoop = () => noop

test('fresh account offers Quick and respects the master switch hierarchy', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-quick-prefs-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const prefs = preferences(dir)
  const initial = prefs.load('acct-1')

  assert.deepEqual(initial.quick, DEFAULT_QUICK_SETTINGS)
  assert.equal(initial.enabled, true)
  assert.equal(initial.liveConsent, false)
  assert.equal(initial.decision.consent, false)
  assert.equal(effectiveQuickSettings(initial).enabled, true)
  prefs.update('acct-1', { quick: { enabled: false } })

  // Cannot enable a child flag while Quick parent flag is off.
  assert.throws(
    () => prefs.update('acct-1', { quick: { ink: true } }),
    /Skyberga Quick is disabled/,
  )

  // Enable Quick parent and two child flags, then verify persistence across reload.
  const enabled = prefs.update('acct-1', { quick: { enabled: true, ink: true, verify: true } })

  assert.equal(enabled.quick?.enabled, true)
  assert.equal(enabled.quick?.ink, true)
  assert.equal(enabled.quick?.verify, true)
  assert.equal(enabled.quick?.instant, true)
  assert.equal(effectiveQuickSettings(enabled).ink, true)
  assert.equal(effectiveQuickSettings(enabled).verify, true)

  const reloaded = preferences(dir).load('acct-1')

  assert.equal(reloaded.quick?.enabled, true)
  assert.equal(reloaded.quick?.ink, true)
  assert.equal(reloaded.quick?.verify, true)

  // Master Skyberga switch off immediately overrides all Quick flags.
  const masterOff = prefs.update('acct-1', { enabled: false })
  const effectiveOff = effectiveQuickSettings(masterOff)

  assert.equal(effectiveOff.enabled, false)
  assert.equal(effectiveOff.ink, false)
  assert.equal(effectiveOff.verify, false)

  // Cannot turn Quick flags on while master Skyberga switch is off.
  assert.throws(() => prefs.update('acct-1', { quick: { enabled: true } }), /Skyberga is disabled/)
})

test('an account that never chose starts on, and one turned off by choice stays off', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-quick-legacy-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const legacy = {
    enabled: false,
    allowAct: false,
    listenWhilePointing: false,
    userApps: [],
    shortcuts: { pointAndAsk: 'ctrl+shift', focusHud: 'ctrl+shift+space' },
    decision: { source: 'cloud', consent: false, availability: 'offline' },
    cloudSpend: null,
  }

  writeFileSync(accountFile(dir, 'legacy-acct'), JSON.stringify(legacy), { mode: 0o600 })
  const loaded = preferences(dir).load('legacy-acct')

  assert.equal(loaded.enabled, true)
  assert.equal(loaded.allowAct, false, 'the other saved choices stay as they were')
  assert.deepEqual(loaded.quick, DEFAULT_QUICK_SETTINGS)
  preferences(dir).update('legacy-acct', { shortcuts: { focusHud: 'ctrl+shift+k' } })
  assert.equal(preferences(dir).load('legacy-acct').enabled, true)
  preferences(dir).update('legacy-acct', { enabled: false })
  assert.equal(preferences(dir).load('legacy-acct').enabled, false)
  preferences(dir).update('legacy-acct', { allowAct: true })
  assert.equal(preferences(dir).load('legacy-acct').enabled, false)
})

test('listening while pointing starts on only without saved settings, and an old choice stays', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-listen-legacy-'))
  const listens = (account: string) => preferences(dir).load(account).listenWhilePointing

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  assert.equal(listens('new-acct'), true)
  for (const saved of [false, true]) {
    const account = 'saved-' + String(saved)

    writeFileSync(
      accountFile(dir, account),
      JSON.stringify({
        enabled: true,
        allowAct: true,
        listenWhilePointing: saved,
        userApps: [],
        shortcuts: { pointAndAsk: 'ctrl+shift', focusHud: 'ctrl+shift+space' },
        decision: { source: 'cloud', consent: false, availability: 'offline' },
        cloudSpend: null,
      }),
      { mode: 0o600 },
    )
    assert.equal(listens(account), saved)
    preferences(dir).update(account, { allowAct: false })
    assert.equal(listens(account), saved, 'another setting does not change it')
    preferences(dir).update(account, { listenWhilePointing: !saved })
    assert.equal(listens(account), !saved, 'only the person changes it')
  }
  for (const [account, text] of [
    ['broken', '{'],
    ['incomplete', '{"enabled":true}'],
  ] as const) {
    writeFileSync(accountFile(dir, account), text, { mode: 0o600 })
    assert.equal(listens(account), false, 'a file nobody can read turns no microphone on')
    preferences(dir).update(account, { enabled: true })
    assert.equal(listens(account), false)
  }
})

test('corrupted quick settings in persisted JSON fail closed', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-quick-corrupt-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const corrupt = {
    enabled: true,
    allowAct: false,
    listenWhilePointing: false,
    userApps: [],
    shortcuts: { pointAndAsk: 'ctrl+shift', focusHud: 'ctrl+shift+space' },
    decision: { source: 'cloud', consent: false, availability: 'offline' },
    cloudSpend: null,
    quick: { enabled: 'yes', extra: true },
  }

  writeFileSync(accountFile(dir, 'corrupt-acct'), JSON.stringify(corrupt), { mode: 0o600 })
  const loaded = preferences(dir).load('corrupt-acct')

  assert.equal(loaded.enabled, false)
  assert.deepEqual(loaded.quick, DEFAULT_QUICK_SETTINGS)
})

test('Quick settings flow safely through IPC, preload and guardSettings and reject bad patches', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-quick-ipc-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const prefs = preferences(dir)
  const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>()
  const ipc = {
    handle: (ch: string, fn: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) =>
      handlers.set(ch, fn),
    removeHandler: (ch: string) => handlers.delete(ch),
  } as Pick<IpcMain, 'handle' | 'removeHandler'>
  const frame = { url: 'file:///trusted.html', send: noop } as unknown as WebFrameMain
  const sender = { isDestroyed: () => false, mainFrame: frame } as unknown as WebContents
  const event = { sender, senderFrame: frame } as IpcMainInvokeEvent
  const person = { deviceId: 'desk', userId: 'person', conversationId: 'chat' }

  const reg = registerSkybergaSettingsIpc(ipc, {
    trusted: (value) =>
      value === sender
        ? { url: frame.url, owner: () => person, approvalFocused: () => false }
        : undefined,
    controller: {
      snapshot: () => null,
      readCropPreview: () => null,
      subscribe: subscribeNoop,
      pointProtectionChanged: noop,
    },
    protocol: { handle: noop, unhandle: noop } as Pick<Protocol, 'handle' | 'unhandle'>,
    load: async (owner) => prefs.load(owner.userId),
    update: async (owner, patch, status) => {
      prefs.update(owner.userId, patch, status)
    },
    keychain: { get: async () => null, set: noopAsync },
    openCredential: async () => false,
    pickApp: async () => null,
    cloudTest: async () => ({ ok: false, reason: 'offline' }),
    byokTest: async () => ({ ok: false, reason: 'offline' }),
  })

  t.after(() => reg.dispose())

  const preload = createSkybergaPreloadApi(
    {
      invoke: async (channel, ...args) => handlers.get(channel)?.(event, ...args),
      on: noop,
      removeListener: noop,
    },
    true,
  )

  assert.ok(preload)
  const guarded = guardSettings(preload.settings)
  const loaded = await guarded.load()

  assert.deepEqual(loaded.quick, DEFAULT_QUICK_SETTINGS)
  assert.equal(loaded.enabled, true)

  const updated = await guarded.update({ quick: { enabled: true, ink: true } })

  assert.equal(updated.quick?.enabled, true)
  assert.equal(updated.quick?.ink, true)

  // Malformed Quick patch is rejected before mutating state.
  await assert.rejects(() =>
    guarded.update({ quick: { bogus: true } } as unknown as SkybergaSettingsPatch),
  )
  // Direct IPC call with unknown key also returns null (fail-closed).
  const rawResult = await handlers.get(SETTINGS_IPC.update)?.(event, { quick: { bogus: true } })

  assert.equal(rawResult, null)
})
