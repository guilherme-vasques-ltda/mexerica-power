// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { skybergaFixtures } from '../../../../../../packages/skyberga/src/fixtures.ts'
import { isPointingSelection, JEV_MODELS } from '../../../../../../packages/skyberga/src/v1.3.ts'
import { guardSettings } from '../../../../src/mexerica/skyberga/settings-guard.ts'
import { createSkybergaPreloadApi } from '../../../preload-parts/skyberga.ts'

import { testTypeSafeConnection } from './decision-providers.ts'
import { createDecisionCredentials } from './decision-credentials.ts'
import { ownDecision, ownDecisionPatch } from './byok-settings.ts'
import { jevKeyAccount } from './decision-http.ts'
import { SafetyGate } from './safety-gate.ts'
import { SkybergaSessionController } from './session-controller.ts'
import { registerSkybergaSettingsIpc } from './settings-ipc.ts'
import { OPENROUTER_KEY_ACCOUNT, TYPESAFE_KEY_ACCOUNT } from './decision-client.ts'
import { DEFAULT_QUICK_SETTINGS, SETTINGS_IPC, isCropRef } from './settings-wire.ts'

import type { JevKeySource, SessionSnapshot } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  MutableSettings,
  SkybergaSettingsPatch,
  SkybergaSettingsState,
} from './settings-wire.ts'
import type { IpcMain, IpcMainInvokeEvent, Protocol, WebContents, WebFrameMain } from 'electron'
import type { TestContext } from 'node:test'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })

  return { promise, resolve }
}

const person = { deviceId: 'desk', userId: 'person', conversationId: 'chat' }
const mandatory = { bundleId: 'com.apple.keychainaccess', name: 'Keychain Access' }

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
type HandlerProtocol = (request: Request) => Response
type Listener = (event: unknown, data: unknown) => void
function setup(
  liveController?: (
    userApps: () => readonly string[],
    now: () => number,
  ) => SkybergaSessionController,
  provider?: () => Promise<unknown>,
  directTest?: (source: 'gemini' | 'openai', key: string, signal: AbortSignal) => Promise<unknown>,
  beforeKeyRead?: () => Promise<void>,
  installed = false,
) {
  const handlers = new Map<string, Handler>()
  const push = new Map<string, Listener>()
  let auth = new AbortController()
  let engine: unknown = { state: 'ready', version: '0.76.7' }
  const protocol = new Map<string, HandlerProtocol>()
  const ipc = {
    handle: (ch: string, handler: Handler) => handlers.set(ch, handler),
    removeHandler: (ch: string) => handlers.delete(ch),
  } as Pick<IpcMain, 'handle' | 'removeHandler'>
  const frame = {
    url: 'file:///trusted.html',
    send: (channel: string, value: unknown) => push.get(channel)?.({}, value),
  } as unknown as WebFrameMain
  const sender = { isDestroyed: () => false, mainFrame: frame } as unknown as WebContents
  const event = { sender, senderFrame: frame } as IpcMainInvokeEvent
  let values: Omit<SkybergaSettingsState, 'mandatoryApps' | 'keySaved'> = {
    enabled: false,
    allowAct: false,
    listenWhilePointing: false,
    shortcuts: { pointAndAsk: 'ctrl+shift', focusHud: 'ctrl+shift+space' },
    userApps: [],
    decision: { source: 'cloud', consent: false, availability: 'available' },
    cloudSpend: null,
  }
  const keys = new Map<string, string>()
  const mexerica = new Map<string, string>()
  const connectedWithOAuth = new Set<string>()
  const reused: string[] = []
  const keyReads: string[] = []
  const readDedicated = async (account: string) => {
    keyReads.push(account)
    await beforeKeyRead?.()

    return keys.get(account) ?? null
  }
  const credentials = createDecisionCredentials(
    {
      get: readDedicated,
      has: async (account) => keys.has(account),
    },
    {
      at: (source) => ({
        account: source,
        oauth: connectedWithOAuth.has(source),
        ...(mexerica.has(source)
          ? {
              saved: {
                baseUrl:
                  source === 'gemini'
                    ? 'https://generativelanguage.googleapis.com/v1beta'
                    : 'https://api.openai.com/v1',
              },
            }
          : {}),
      }),
      store: {
        get: async (account) => {
          reused.push(account)

          return mexerica.get(account) ?? null
        },
        has: async (account) => mexerica.has(account),
      },
    },
  )
  let openrouter = 0
  let opened = 0
  const prompts: unknown[] = []
  const patches: SkybergaSettingsPatch[] = []
  let cloud = 0
  let byok = 0
  let active: SessionSnapshot | null = Object.values(skybergaFixtures).find(
    (s) => s.state === 'confirming_crop',
  ) as SessionSnapshot

  assert.equal(active?.state, 'confirming_crop')
  let clock = active.selection.createdAt
  const controller = liveController?.(
    () => values.userApps.map(({ bundleId }) => bundleId),
    () => clock,
  )
  let publish: ((snapshot: SessionSnapshot) => void) | undefined
  let look: (() => Promise<null>) | undefined
  const native = registerSkybergaSettingsIpc(ipc, {
    authSignal: () => auth.signal,
    trusted: (value) =>
      value === sender
        ? { url: frame.url, owner: () => person, approvalFocused: () => false }
        : undefined,
    controller: controller ?? {
      pointProtectionChanged() {},
      snapshot: () => active,
      readCropPreview: (_owner, ref) => {
        const capturedAt =
          active?.state === 'confirming_crop' && active.selection.cropPreviewRef === ref
            ? active.selection.createdAt
            : active?.pins?.find(({ cropRef }) => cropRef === ref)?.capturedAt

        return capturedAt !== undefined && clock < capturedAt + 60_000
          ? new Uint8Array([137, 80, 78, 71])
          : null
      },
      subscribe: (listener) => {
        publish = listener

        return () => {
          publish = undefined
        }
      },
    },
    protocol: {
      handle: (ch: string, handler: HandlerProtocol) => protocol.set(ch, handler),
      unhandle: (ch: string) => protocol.delete(ch),
    } as Pick<Protocol, 'handle' | 'unhandle'>,
    now: () => clock,
    get look() {
      return look
    },
    ...(directTest ? { credentials, directTest } : {}),
    ...(installed && {
      manageDecisionKey: async (_sender, key, revoke, current) => {
        prompts.push(key)
        await revoke()
        if (!current()) return false
        keys.set(jevKeyAccount(key.source), 'fixture-installed-key')

        return true
      },
    }),
    load: async () => (installed ? { ...values, decision: ownDecision(values, true) } : values),
    update: async (_user, incoming) => {
      patches.push(incoming)
      const patch = installed
        ? ownDecisionPatch(incoming, () => ownDecision(values, true))
        : incoming
      const { source, consent, shortcuts, quick, ...rest } = patch
      const selected = source ?? values.decision.source

      values = {
        ...values,
        ...rest,
        shortcuts: { ...values.shortcuts, ...shortcuts },
        ...(quick ? { quick: { ...DEFAULT_QUICK_SETTINGS, ...values.quick, ...quick } } : {}),
        decision: {
          ...(installed && selected === 'byok'
            ? { source: selected, model: JEV_MODELS.byok }
            : { source: selected }),
          consent: consent ?? values.decision.consent,
          availability: 'available',
        },
      }
    },
    keychain: {
      get: readDedicated,
      set: async (account, value) => {
        keys.set(account, value)
      },
    },
    openCredential: async (_sender, { slot: source, save, current }) => {
      opened++

      return save(
        source === 'byok' ? 'fixture-key-kept-in-main' : 'fixture-' + source + '-key',
        current,
      )
    },
    pickApp: async () => mandatory,
    cloudTest: async () => {
      cloud++
      if (provider) return provider()

      return { ok: true, latencyMs: 1 }
    },
    byokTest: async (value) => {
      assert.equal(value, keys.get(TYPESAFE_KEY_ACCOUNT))
      byok++
      if (provider) return provider()

      return { ok: true, latencyMs: 2 }
    },
    openrouterTest: async (value, model) => {
      assert.equal(value, keys.get(OPENROUTER_KEY_ACCOUNT))
      openrouter++

      if (provider) return provider()

      return { ok: true, latencyMs: 3, model }
    },
    engine: async () => engine,
  })
  const renderer = {
    invoke: async (channel: string, ...args: unknown[]) => handlers.get(channel)?.(event, ...args),
    on: (channel: string, listener: Listener) => push.set(channel, listener),
    removeListener: (channel: string) => push.delete(channel),
  }
  const api = createSkybergaPreloadApi(renderer, true)!

  return {
    api,
    keys,
    mexerica,
    connectedWithOAuth,
    reused,
    keyReads,
    prompts,
    patches,
    switchAccount() {
      auth.abort()
      auth = new AbortController()
    },
    selectSource: (
      source: MutableSettings['decision']['source'],
      reuse?: 'geminiReuseMexericaKey' | 'openaiReuseMexericaKey',
    ) => {
      if (reuse) values[reuse] = true
      values.decision = { source, consent: true, availability: 'available' }
    },
    controller,
    renderer,
    native,
    sender,
    event,
    handlers,
    protocol,
    calls: () => [opened, cloud, byok],
    /** Holds the look at the window in front, until what is returned is called. */
    holdLook() {
      let release = () => {}
      const held = new Promise<null>((resolve) => {
        release = () => resolve(null)
      })

      look = () => held

      return () => release()
    },
    setEngine: (value: unknown) => {
      engine = value
    },
    openrouterCalls: () => openrouter,
    ref: active.selection.cropPreviewRef,
    elapse: (ms: number) => {
      clock += ms
    },
    setPin(keep: boolean) {
      const idle = Object.values(skybergaFixtures).find((state) => state.state === 'idle')

      assert.ok(idle)
      active = keep
        ? {
            ...idle,
            pins: [
              {
                pinId: 'pin',
                index: 1,
                kind: 'region',
                appName: 'Finder',
                elementLabel: '',
                capturedAt: clock,
                bounds: { x: 0, y: 0, width: 18, height: 20 },
                cropRef: 'crop-pin',
              },
            ],
          }
        : idle
      publish?.(active)
    },
    discard: () => {
      active = null
      const next = Object.values(skybergaFixtures).find(
        (snapshot) => snapshot.state === 'paused_human',
      )

      assert.ok(next)
      publish?.(next)
    },
  }
}

test('main alone opens and saves the native key, never leaks it or probes automatically', async () => {
  const p = setup()

  assert.equal(createSkybergaPreloadApi(p.renderer, false), null)
  assert.equal(
    await p.handlers.get(SETTINGS_IPC.openKeyPrompt)?.(p.event, 'renderer-supplied-key'),
    null,
  )
  const prompt = await p.api.settings.openKeyPrompt()

  assert.deepEqual(Object.keys(prompt).sort(), ['saved', 'settings'])
  assert.equal(prompt.saved, true)
  assert.equal(prompt.settings.keySaved, true)
  assert.doesNotMatch(JSON.stringify(prompt), /fixture-key|renderer-supplied/)
  assert.deepEqual(p.calls(), [1, 0, 0])
  assert.deepEqual(await p.api.settings.testConnection('byok'), {
    ok: false,
    reason: 'consent_required',
  })
  assert.deepEqual(p.calls(), [1, 0, 0])
  await p.api.settings.update({ source: 'byok', consent: true })
  assert.deepEqual(await p.api.settings.testConnection('byok'), { ok: true, latencyMs: 2 })
  assert.deepEqual(p.calls(), [1, 0, 1])
  await p.api.settings.update({ source: 'cloud', consent: true })
  assert.deepEqual(await p.api.settings.testConnection('cloud'), { ok: true, latencyMs: 1 })
  assert.deepEqual(p.calls(), [1, 1, 1])
  p.native.dispose()
})

test('installed settings allow only the four dedicated sources and probe only the consented selection', async (t) => {
  const directCalls: JevKeySource[] = []
  const p = setup(
    undefined,
    undefined,
    async (source, key) => {
      assert.equal(key, 'fixture-installed-key')
      directCalls.push(source)

      return { ok: true, model: JEV_MODELS[source], latencyMs: 1 }
    },
    undefined,
    true,
  )
  const settings = p.api.settings
  const raw = (channel: string, payload: unknown) => p.handlers.get(channel)!(p.event, payload)
  const model = 'google/gemini-decision-2'

  t.after(() => p.native.dispose())
  assert.equal((await settings.load()).decision.source, 'byok')
  assert.equal((await settings.load()).decision.consent, false)
  for (const patch of [
    { source: 'cloud' },
    { openrouterModel: 'unlisted-model' },
    { geminiReuseMexericaKey: true },
    { openaiReuseMexericaKey: false },
  ])
    assert.equal(await raw(SETTINGS_IPC.update, patch), null)
  assert.equal(await raw(SETTINGS_IPC.openKeyPrompt, 'cloud'), null)
  assert.equal(await raw(SETTINGS_IPC.testConnection, 'cloud'), null)
  assert.equal((await settings.update({ openrouterModel: model })).openrouterModel, model)
  const slots = [
    ['byok', 'keySaved'],
    ['openrouter', 'openrouterKeySaved'],
    ['gemini', 'geminiKeySaved'],
    ['openai', 'openaiKeySaved'],
  ] as const

  p.mexerica.set('gemini', 'fixture-unrelated-key')
  for (const [source, keyStatus] of slots) {
    const selected = await settings.update({ source })

    assert.equal(selected.decision.source, source)
    assert.equal(selected.decision.model, source === 'openrouter' ? model : JEV_MODELS[source])
    assert.equal(selected.decision.consent, false)
    assert.equal(await raw(SETTINGS_IPC.update, { consent: true }), null)
    const opened = await settings.openKeyPrompt(source)

    assert.equal(opened.saved, true)
    assert.equal(opened.settings[keyStatus], true)
    assert.doesNotMatch(JSON.stringify(opened), /fixture-installed-key|fixture-unrelated-key/)
    assert.deepEqual(p.prompts.at(-1), { source, openrouterModel: model })
    assert.deepEqual(p.patches.at(-1), { consent: false })
    assert.equal((await settings.update({ consent: true })).decision.consent, true)
    assert.equal((await settings.testConnection(source)).ok, true)
    for (const [other] of slots) {
      if (other !== source)
        assert.deepEqual(await settings.testConnection(other), {
          ok: false,
          reason: 'consent_required',
        })
    }
  }
  assert.deepEqual(directCalls, ['gemini', 'openai'])
  assert.deepEqual(p.reused, [])
  assert.deepEqual(p.calls(), [0, 0, 1])
  assert.equal(p.openrouterCalls(), 1)
  assert.equal((await settings.update({ source: 'byok', consent: true })).decision.consent, false)
  assert.deepEqual(p.patches.at(-1), { source: 'byok', consent: false })
  assert.equal((await settings.update({ consent: true })).decision.consent, true)
})

for (const change of ['provider', 'account'] as const) {
  test(`a pending installed consent check is revoked when the ${change} changes`, async (t) => {
    const reading = deferred<void>()
    const release = deferred<void>()
    let wait = true
    const p = setup(
      undefined,
      undefined,
      undefined,
      async () => {
        if (!wait) return
        wait = false
        reading.resolve()
        await release.promise
      },
      true,
    )
    const { api, event, handlers } = p

    t.after(() => p.native.dispose())
    p.keys.set(jevKeyAccount('byok'), 'fixture-installed-key')
    const pending = handlers.get(SETTINGS_IPC.update)!(event, { consent: true })

    await reading.promise
    if (change === 'provider')
      assert.equal((await api.settings.update({ source: 'openai' })).decision.consent, false)
    else p.switchAccount()
    release.resolve()
    assert.equal(await pending, null)
    assert.equal((await api.settings.load()).decision.consent, false)
  })
}

test('settings use only the authorized document and cannot remove mandatory apps or claim Control+Option', async () => {
  const p = setup()
  const subframe = {
    ...p.event,
    senderFrame: { url: p.event.senderFrame!.url },
  } as IpcMainInvokeEvent

  assert.equal(await p.handlers.get(SETTINGS_IPC.load)?.(subframe), null)
  assert.equal(await p.handlers.get(SETTINGS_IPC.update)?.(p.event, { mandatoryApps: [] }), null)
  await assert.rejects(p.api.settings.update({ shortcuts: { pointAndAsk: 'ctrl+alt+shift' } }))
  await assert.rejects(p.api.settings.update({ shortcuts: { pointAndAsk: 'ctrl+option' } }))
  const updated = await p.api.settings.update({
    userApps: [mandatory],
    shortcuts: { focusHud: 'ctrl+shift+j' },
  })

  assert.ok(updated.mandatoryApps.some(({ bundleId }) => bundleId === mandatory.bundleId))
  assert.ok(updated.mandatoryApps.some(({ bundleId }) => bundleId === 'com.bitwarden.desktop'))
  assert.deepEqual(updated.userApps, [])
  assert.equal(updated.shortcuts.focusHud, 'ctrl+shift+j')
  p.native.dispose()
})

test('preload permits only a live local crop capability and forwards just the typed HUD focus target', async () => {
  const p = setup()

  assert.equal(await p.api.getCropPreviewSrc('file:///etc/passwd'), null)
  const address = await p.api.getCropPreviewSrc(p.ref)

  assert.ok(address)
  const fetchPreview = p.protocol.get('skyberga-crop')!
  const loaded = fetchPreview(new Request(address))

  assert.equal(loaded.headers.get('cache-control'), 'no-store')
  assert.deepEqual(new Uint8Array(await loaded.arrayBuffer()), Uint8Array.from([137, 80, 78, 71]))
  p.elapse(60_000)
  assert.equal(fetchPreview(new Request(address)).status, 404)
  assert.equal(await p.api.getCropPreviewSrc(p.ref), null)
  p.elapse(-60_000)
  const other = await p.api.getCropPreviewSrc(p.ref)

  assert.ok(other)
  p.discard()
  assert.equal(fetchPreview(new Request(other)).status, 404)
  const events: string[] = []
  const off = p.api.onFocusRequest((target) => events.push(target))

  p.native.requestFocus(p.sender, 'approval')
  p.event.senderFrame?.send(SETTINGS_IPC.focus, { target: 'composer', key: 'secret' })
  off()
  p.native.requestFocus(p.sender, 'composer')
  assert.deepEqual(events, ['approval'])
  p.native.dispose()
})

test('a crop dropped, expired or of another account while the window is looked at is never handed out', async () => {
  for (const change of ['discard', 'elapse', 'account'] as const) {
    const p = setup()
    const address = await p.api.getCropPreviewSrc(p.ref)

    assert.ok(address)
    const release = p.holdLook()
    const loading = p.protocol.get('skyberga-crop')!(new Request(address))
    const asking = p.api.getCropPreviewSrc(p.ref)

    if (change === 'discard') p.discard()
    else if (change === 'elapse') p.elapse(60_000)
    else p.switchAccount()
    release()
    if (change !== 'account') assert.equal((await loading).status, 404)
    assert.equal(await asking, null)
    p.native.dispose()
  }
})

test('C.1 crop preview handles use the frozen selection limit of 123 characters after the prefix', () => {
  const confirming = Object.values(skybergaFixtures).find(
    (snapshot) => snapshot.state === 'confirming_crop',
  )

  assert.ok(confirming)
  for (const [suffix, expected] of [
    ['a'.repeat(123), true],
    ['a'.repeat(124), false],
    ['', false],
    ['a.b', false],
  ] as const) {
    const cropPreviewRef = `crop-${suffix}`
    const acceptedByContract = isPointingSelection({ ...confirming.selection, cropPreviewRef })

    assert.equal(acceptedByContract, expected)
    assert.equal(isCropRef(cropPreviewRef), acceptedByContract)
  }
})

test('pin crop capabilities share the local preview broker and are revoked when the pin is removed', async () => {
  const p = setup()

  p.setPin(true)
  const src = await p.api.getCropPreviewSrc('crop-pin')

  assert.ok(src)
  const fetchPreview = p.protocol.get('skyberga-crop')!

  assert.equal(fetchPreview(new Request(src)).status, 200)
  p.setPin(false)
  assert.equal(fetchPreview(new Request(src)).status, 404)
  assert.equal(await p.api.getCropPreviewSrc('crop-pin'), null)
  p.setPin(true)
  const expiring = await p.api.getCropPreviewSrc('crop-pin')

  assert.ok(expiring && expiring !== src)
  p.elapse(60_000)
  assert.equal(fetchPreview(new Request(expiring)).status, 404)
  p.native.dispose()
})

async function pointSetup(t: TestContext, waitForCrop?: (signal: AbortSignal) => Promise<void>) {
  const app = { bundleId: 'com.apple.calculator', name: 'Calculator' }
  const bounds = { x: 10, y: 10, width: 20, height: 20 }
  const surface = {
    ...app,
    windowId: 1,
    appPid: 20,
    identity: 'calculator-window',
    appName: app.name,
    windowTitle: app.name,
    category: 'ordinary' as const,
    focused: true,
  }
  const buffers: Uint8Array[] = []
  const timers = new Set<number>()
  let nextTimer = 0
  let secureInput = false
  const p = setup((userApps, now) => {
    const gate = new SafetyGate({
      enabled: () => true,
      currentGrant: () => controller.grant(),
      health: () => ({ tapActive: true, secureInput, human: false }),
      surface: () => surface,
      userForbiddenApps: userApps,
      browserAllowed: () => false,
      hadSurfaceRead: () => false,
      consumeExecApproval: () => false,
    })

    const controller: SkybergaSessionController = new SkybergaSessionController({
      enabled: () => true,
      blockingReason: () => null,
      captureGate: (grant) => gate.capture(grant),
      actionGate: (intent) => gate.action(intent),
      observe: async () => null,
      dispatch: async () => 'not_dispatched',
      interrupt: async () => true,
      capturePointing: async (recipient, signal, expected) => {
        const bytes = Buffer.from([8, 7, 6])

        buffers.push(bytes)
        const selection = {
          windowId: expected.windowId,
          appPid: expected.appPid,
          displayId: 'display',
          bounds,
          scale: 2,
          selectionId: 'individual',
          cropPreviewRef: 'crop-individual',
          createdAt: now(),
          recipientName: recipient.name,
          redactionCount: 0,
          ax: null,
          confirmation: 'pending' as const,
        }

        await waitForCrop?.(signal)

        return { bytes, selection }
      },
      confirmCrop() {},
      now,
      monotonicNow: now,
      setTimer: () => {
        timers.add(++nextTimer)

        return nextTimer
      },
      clearTimer: (timer) => timers.delete(Number(timer)),
      pointPinCapture: {
        locate: async () => ({
          bounds,
          windowBounds: bounds,
          appName: app.name,
          elementLabel: 'Display',
          geometryExpiresAt: now() + 1000,
        }),
        crop: async () => {
          const bytes = Buffer.from([8, 7, 6])

          buffers.push(bytes)

          return bytes
        },
      },
    })

    return controller
  })

  t.after(() => p.native.dispose())
  const controller = p.controller!

  await controller.command(person, { type: 'start', conversationId: person.conversationId })
  controller.beginPointing()
  await new Promise<void>((resolve) => setImmediate(resolve))
  const { sessionId, generation } = controller.snapshot(person)!
  const scope = { sessionId, generation }

  controller.setPointingRecipient({ id: 'target', name: 'Recipient' })

  return {
    ...p,
    controller,
    app,
    buffers,
    timers,
    pin: () => controller.pointPins(person, { ...scope, type: 'addAxPin' }),
    confirm: () =>
      controller.command(person, {
        ...scope,
        type: 'confirmPointingCrop',
        selectionId: 'individual',
        confirmed: true,
      }),
    preview: p.protocol.get('skyberga-crop')!,
    secureInput: (enabled: boolean) => {
      secureInput = enabled
    },
  }
}

test('protecting an app revokes both pin buffers and preview URLs even after removing protection', async (t) => {
  const { api, controller, app, buffers, timers, pin, preview } = await pointSetup(t)

  assert.equal((await pin()).ok, true)
  assert.equal((await pin()).ok, true)
  const before = controller.snapshot(person)!
  const refs = before.pins!.map(({ cropRef }) => cropRef!)
  const urls = await Promise.all(refs.map((ref) => api.getCropPreviewSrc(ref)))

  for (const url of urls) {
    assert.ok(url)
    assert.equal(preview(new Request(url)).status, 200)
  }
  assert.equal(timers.size, 2)

  await api.settings.update({ userApps: [app] })
  assert.equal(controller.snapshot(person)?.pins, undefined)
  assert.ok(controller.snapshot(person)!.revision > before.revision)
  assert.deepEqual(await pin(), { ok: false, error: 'policy_denied' })
  await api.settings.update({ userApps: [] })

  assert.deepEqual(
    buffers.map((bytes) => [...bytes]),
    [
      [0, 0, 0],
      [0, 0, 0],
    ],
  )
  assert.equal(timers.size, 0)
  assert.deepEqual(await Promise.all(refs.map((ref) => api.getCropPreviewSrc(ref))), [null, null])
  for (const url of urls) assert.equal(preview(new Request(url!)).status, 404)
})

for (const withPin of [false, true]) {
  test(`app protection revokes an individual crop ${
    withPin ? 'and a simultaneous pin' : 'in confirmation'
  }`, async (t) => {
    const p = await pointSetup(t)

    if (withPin) assert.equal((await p.pin()).ok, true)
    assert.equal(await p.controller.capturePointing(), true)
    const before = p.controller.snapshot(person)!

    assert.equal(before.state, 'confirming_crop')
    const refs = ['crop-individual', ...(before.pins ?? []).map(({ cropRef }) => cropRef!)]
    const urls = await Promise.all(refs.map((ref) => p.api.getCropPreviewSrc(ref)))

    for (const url of urls) {
      assert.ok(url)
      assert.equal(p.preview(new Request(url)).status, 200)
    }
    assert.equal(p.timers.size, refs.length)

    await p.api.settings.update({ userApps: [p.app] })
    const after = p.controller.snapshot(person)!

    assert.equal(after.selection, null)
    assert.equal(after.pins, undefined)
    assert.ok(after.revision > before.revision)
    assert.equal(p.timers.size, 0)
    await p.api.settings.update({ userApps: [] })

    assert.deepEqual(
      p.buffers.map((bytes) => [...bytes]),
      refs.map(() => [0, 0, 0]),
    )
    assert.deepEqual(
      await Promise.all(refs.map((ref) => p.api.getCropPreviewSrc(ref))),
      refs.map(() => null),
    )
    for (const url of urls) assert.equal(p.preview(new Request(url!)).status, 404)
    assert.equal((await p.confirm()).ok, false)
  })
}

for (const affected of [true, false]) {
  test(`policy changes during individual capture ${
    affected ? 'wipe a late result' : 'preserve an unrelated app'
  }`, async (t) => {
    let captureSignal: AbortSignal | undefined
    let release!: () => void
    const wait = new Promise<void>((resolve) => {
      release = resolve
    })
    const p = await pointSetup(t, (signal) => {
      captureSignal = signal

      return wait
    })
    const capture = p.controller.capturePointing({ endOnFailure: true })

    assert.ok(captureSignal)
    const app = affected ? p.app : { bundleId: 'com.apple.finder', name: 'Finder' }

    await p.api.settings.update({ userApps: [app] })
    assert.equal(captureSignal.aborted, affected)
    await p.api.settings.update({ userApps: [] })

    release()
    assert.equal(await capture, !affected)
    assert.deepEqual([...p.buffers[0]!], affected ? [0, 0, 0] : [8, 7, 6])
    const src = await p.api.getCropPreviewSrc('crop-individual')

    if (affected) {
      assert.equal(src, null)
      assert.equal(p.controller.snapshot(person)?.selection, null)
      assert.equal(p.controller.snapshot(person)?.state, 'pointing')
      assert.equal(p.timers.size, 0)
      assert.equal((await p.confirm()).ok, false)
    } else {
      assert.ok(src)
      assert.equal(p.preview(new Request(src)).status, 200)
      assert.equal((await p.confirm()).ok, true)
    }
  })
}

test('Secure Input found by pin preview admission also revokes the individual crop', async (t) => {
  const p = await pointSetup(t)

  assert.equal((await p.pin()).ok, true)
  assert.equal(await p.controller.capturePointing(), true)
  const pinRef = p.controller.snapshot(person)!.pins![0]!.cropRef!
  const src = await p.api.getCropPreviewSrc('crop-individual')

  assert.ok(src)
  p.secureInput(true)
  assert.equal(await p.api.getCropPreviewSrc(pinRef), null)
  p.secureInput(false)
  assert.equal(p.preview(new Request(src)).status, 404)
  assert.equal((await p.confirm()).ok, false)
  assert.deepEqual(
    p.buffers.map((bytes) => [...bytes]),
    [
      [0, 0, 0],
      [0, 0, 0],
    ],
  )
})

for (const source of ['cloud', 'byok'] as const) {
  test(`a revoked ${source} test cannot return success after regrant in main`, async (t) => {
    let enter!: () => void
    let finish!: (value: unknown) => void
    const entered = new Promise<void>((resolve) => {
      enter = resolve
    })
    const response = new Promise<unknown>((resolve) => {
      finish = resolve
    })
    const { api, native } = setup(undefined, () => {
      enter()

      return response
    })

    t.after(() => native.dispose())
    await api.settings.update({ source, consent: true })
    if (source === 'byok') await api.settings.openKeyPrompt()
    const pending = api.settings.testConnection(source)

    await entered
    await api.settings.update({ consent: false })
    await api.settings.update({ consent: true })
    const success = { ok: true, latencyMs: 12 }

    finish(success)
    assert.deepEqual(await pending, { ok: false, reason: 'consent_required' })
    assert.deepEqual(await api.settings.testConnection(source), success)
  })
}

test('OpenRouter prompt and consent stay on their own Keychain account through IPC and preload', async (t) => {
  const p = setup()

  t.after(() => p.native.dispose())
  const { settings } = await p.api.settings.openKeyPrompt('openrouter')

  assert.equal(settings.openrouterKeySaved, true)
  assert.equal(settings.keySaved, false)
  assert.ok(!JSON.stringify(settings).includes('fixture-openrouter-key'))
  assert.deepEqual(p.calls(), [1, 0, 0])
  assert.equal(p.openrouterCalls(), 0)
  assert.deepEqual(await p.api.settings.testConnection('openrouter'), {
    ok: false,
    reason: 'consent_required',
  })
  await p.api.settings.update({ source: 'openrouter', consent: true })
  assert.deepEqual(await p.api.settings.testConnection('openrouter'), {
    ok: true,
    latencyMs: 3,
    model: 'typesafe/jev-1.14',
  })
  assert.deepEqual(await p.api.settings.testConnection('byok'), {
    ok: false,
    reason: 'consent_required',
  })
  assert.equal(p.openrouterCalls(), 1)
  assert.deepEqual(p.calls(), [1, 0, 0])
})

test('B5 the optional preload source treats undefined as BYOK and rejects extra arguments', async (t) => {
  const p = setup()

  t.after(() => p.native.dispose())
  const prompt = p.api.settings.openKeyPrompt

  assert.equal((await prompt(undefined)).settings.keySaved, true)
  assert.equal((await p.api.settings.load()).openrouterKeySaved, false)

  const invalidCall = prompt as (...args: unknown[]) => ReturnType<typeof prompt>

  await assert.rejects(invalidCall('byok', 'openrouter'), TypeError)
  await assert.rejects(invalidCall('cloud'), TypeError)
  assert.deepEqual(p.calls(), [1, 0, 0])
})

test('v1.3 IPC exposes boolean API key and OAuth discovery and keeps credential dialogs isolated', async (t) => {
  const calls: string[] = []
  const r = setup(undefined, undefined, async (source, key) => {
    calls.push(source)
    assert.equal(key, 'fixture-' + source + '-key')

    return { ok: true, latencyMs: 1 }
  })

  t.after(() => r.native.dispose())
  const { settings } = r.api

  r.connectedWithOAuth.add('gemini')
  r.connectedWithOAuth.add('openai')
  const oauthOnly = await settings.load()

  assert.equal(oauthOnly.geminiOAuthOnly, true)
  assert.equal(oauthOnly.openaiOAuthOnly, true)
  assert.equal(oauthOnly.geminiMexericaKeyAvailable, false)
  assert.equal(oauthOnly.openaiMexericaKeyAvailable, false)
  await settings.update({ source: 'gemini', consent: true })
  await assert.rejects(settings.update({ geminiReuseMexericaKey: true }), /settings unavailable/)
  assert.equal((await settings.load()).geminiReuseMexericaKey, undefined)
  assert.deepEqual(await settings.testConnection('gemini'), { ok: false, reason: 'missing_key' })
  assert.deepEqual(r.reused, [])
  r.mexerica.set('gemini', 'saved-google-api-key-not-for-renderer')
  r.mexerica.set('openai', 'saved-openai-api-key-not-for-renderer')
  const both = await settings.load()

  assert.equal(both.geminiMexericaKeyAvailable, true)
  assert.equal(both.openaiMexericaKeyAvailable, true)
  assert.equal(both.geminiOAuthOnly, false)
  assert.equal(both.openaiOAuthOnly, false)
  assert.doesNotMatch(JSON.stringify(both), /not-for-renderer/)
  assert.deepEqual(r.reused, [])
  for (const [source, account, status] of [
    ['gemini', 'SKYBERGA_GEMINI_API_KEY', 'geminiKeySaved'],
    ['openai', 'SKYBERGA_OPENAI_API_KEY', 'openaiKeySaved'],
  ] as const) {
    await settings.update({ source, consent: true })
    const prompt = await settings.openKeyPrompt(source)

    assert.equal(prompt.saved, true)
    assert.equal(prompt.settings[status], true)
    assert.doesNotMatch(JSON.stringify(prompt), /fixture-|not-for-renderer/)
    assert.equal(r.keys.get(account), 'fixture-' + source + '-key')
    assert.ok((await settings.testConnection(source)).ok)
  }
  assert.deepEqual(calls, ['gemini', 'openai'])
  assert.deepEqual(r.reused, [])
})

for (const [source, reuseField] of [
  ['gemini', 'geminiReuseMexericaKey'],
  ['openai', 'openaiReuseMexericaKey'],
] as const) {
  test(
    source + ' never reads the dedicated account when the selected store is unavailable',
    async (t) => {
      const r = setup()

      t.after(() => r.native.dispose())
      r.selectSource(source, reuseField)
      assert.deepEqual(await r.api.settings.testConnection(source), {
        ok: false,
        reason: 'missing_key',
      })
      assert.deepEqual(r.keyReads, [])
    },
  )

  test(source + ' rejects late IPC probes after reuse is disabled then reenabled', async (t) => {
    const started = deferred<AbortSignal>()
    const release = deferred<void>()
    const r = setup(undefined, undefined, async (provider, key, signal) => {
      assert.equal(provider, source)
      assert.equal(key, 'saved-api-key')
      started.resolve(signal)
      await release.promise

      return { ok: true, latencyMs: 1 }
    })

    t.after(() => r.native.dispose())
    r.mexerica.set(source, 'saved-api-key')
    await r.api.settings.update({ source, consent: true })
    assert.deepEqual(await r.api.settings.testConnection(source), {
      ok: false,
      reason: 'missing_key',
    })
    assert.deepEqual(r.reused, [])
    await r.api.settings.update({ [reuseField]: true })
    const pending = r.api.settings.testConnection(source)
    const signal = await started.promise

    await r.api.settings.update({ [reuseField]: false })
    await r.api.settings.update({ [reuseField]: true })
    assert.equal(signal.aborted, true)
    release.resolve()
    assert.deepEqual(await pending, { ok: false, reason: 'consent_required' })
    assert.deepEqual(r.reused, [source])
  })
}

for (const [source, other, field, account] of [
  ['gemini', 'openai', 'geminiReuseMexericaKey', 'SKYBERGA_GEMINI_API_KEY'],
  ['openai', 'gemini', 'openaiReuseMexericaKey', 'SKYBERGA_OPENAI_API_KEY'],
] as const) {
  test(
    source + ' accepts only the explicit reuse field with live API key and consent',
    async (t) => {
      const seen: string[] = []
      const r = setup(undefined, undefined, async (_, key) => {
        seen.push(key)

        return { ok: true, latencyMs: 1 }
      })

      t.after(() => r.native.dispose())
      const { settings } = r.api

      r.connectedWithOAuth.add(source)
      await settings.update({ source, consent: true })
      await assert.rejects(settings.update({ [field]: true }), /settings unavailable/)
      r.mexerica.set(source, 'mexerica-key')
      await settings.update({ consent: false })
      await assert.rejects(settings.update({ [field]: true }), /settings unavailable/)
      assert.equal((await settings.load())[field], undefined)
      const update = settings.update as (patch: unknown) => ReturnType<typeof settings.update>

      await assert.rejects(update({ reuseMexericaKey: true }), /Invalid Skyberga settings/)
      await assert.rejects(update({ [field]: 'true' }), /Invalid Skyberga settings/)
      assert.equal(
        await r.handlers.get(SETTINGS_IPC.update)?.(r.event, { reuseMexericaKey: true }),
        null,
      )
      const enabled = await settings.update({ consent: true, [field]: true })

      assert.equal(enabled[field], true)
      assert.equal(Object.hasOwn(enabled, 'reuseMexericaKey'), false)
      r.keys.set(account, 'dedicated-key')
      assert.ok((await settings.testConnection(source)).ok)
      r.mexerica.delete(source)
      assert.deepEqual(await settings.testConnection(source), { ok: false, reason: 'missing_key' })
      assert.deepEqual(seen, ['mexerica-key'])
      assert.deepEqual(r.keyReads, [])
    },
  )

  test(source + ' checks the selected origin before reading, sending and accepting', async (t) => {
    const reading = deferred<void>()
    const releaseRead = deferred<void>()
    const sending = deferred<void>()
    const releaseSend = deferred<void>()
    const r = setup(
      undefined,
      undefined,
      async () => {
        sending.resolve()
        await releaseSend.promise

        return { ok: true, latencyMs: 1 }
      },
      async () => {
        reading.resolve()
        await releaseRead.promise
      },
    )
    const { settings } = r.api
    const denied = { ok: false, reason: 'consent_required' }

    t.after(() => r.native.dispose())
    r.keys.set(account, 'stored-key')
    r.selectSource(other)
    assert.deepEqual(await settings.testConnection(source), denied)
    assert.deepEqual(r.keyReads, [])

    r.selectSource(source)
    const pendingRead = settings.testConnection(source)

    await reading.promise
    r.selectSource(other)
    releaseRead.resolve()
    assert.deepEqual(await pendingRead, denied)

    r.selectSource(source)
    const pendingSend = settings.testConnection(source)

    await sending.promise
    r.selectSource(other)
    releaseSend.resolve()
    assert.deepEqual(await pendingSend, denied)
  })

  test(source + ' discards a successful probe from before a Keychain replacement', async (t) => {
    const started = deferred<AbortSignal>()
    const release = deferred<void>()
    const used: string[] = []
    const r = setup(undefined, undefined, async (_, key, signal) => {
      used.push(key)
      if (key === 'old-key') {
        started.resolve(signal)
        await release.promise
      }

      return { ok: true, latencyMs: 1 }
    })

    t.after(() => r.native.dispose())
    const { settings } = r.api

    await settings.update({ source, consent: true })
    r.keys.set(account, 'old-key')
    const pending = settings.testConnection(source)
    const signal = await started.promise

    assert.equal((await settings.openKeyPrompt(source)).saved, true)
    assert.equal(signal.aborted, true)
    release.resolve()
    assert.deepEqual(await pending, { ok: false, reason: 'consent_required' })
    assert.ok((await settings.testConnection(source)).ok)
    assert.deepEqual(used, ['old-key', 'fixture-' + source + '-key'])
  })
}

test('Gemini HTTP 400 API_KEY_INVALID survives Settings IPC, preload and renderer guards', async (t) => {
  const r = setup(undefined, undefined, (source, key, signal) =>
    testTypeSafeConnection(
      key,
      async () =>
        Response.json(
          {
            error: { details: [{ reason: 'API_KEY_INVALID' }] },
          },
          { status: 400 },
        ),
      source,
      { signal },
    ),
  )

  t.after(() => r.native.dispose())
  const settings = guardSettings(r.api.settings)

  await settings.update({ source: 'gemini', consent: true })
  await settings.openKeyPrompt('gemini')
  assert.deepEqual(await settings.testConnection('gemini'), {
    ok: false,
    reason: 'gemini_invalid_key',
    status: 400,
  })
})

test('OpenRouter model patches pass preload and abort even a round-trip model change during a probe', async (t) => {
  const sent = deferred<void>()
  const reply = deferred<unknown>()
  const p = setup(undefined, () => {
    sent.resolve()

    return reply.promise
  })

  t.after(() => p.native.dispose())
  const { settings } = p.api

  await settings.openKeyPrompt('openrouter')
  await settings.update({ source: 'openrouter', consent: true })
  const pending = settings.testConnection('openrouter')

  await sent.promise
  const openrouterModel = 'google/gemini-decision-2'

  assert.equal((await settings.update({ openrouterModel })).openrouterModel, openrouterModel)
  await settings.update({ openrouterModel: 'typesafe/jev-1.14' })
  reply.resolve({ ok: true, latencyMs: 10, model: 'typesafe/jev-1.14' })
  assert.deepEqual(await pending, { ok: false, reason: 'consent_required' })
  await settings.update({ openrouterModel })
  assert.deepEqual(await settings.testConnection('openrouter'), { ok: false, reason: 'offline' })
  await assert.rejects(settings.update({ openrouterModel: 'auto' as never }))
})

test('the engine card reads main only from the settings document, in its exact shape (MEP-1078)', async () => {
  const p = setup()
  const subframe = {
    ...p.event,
    senderFrame: { url: p.event.senderFrame!.url },
  } as IpcMainInvokeEvent

  assert.deepEqual(await p.api.settings.engine?.(), { state: 'ready', version: '0.76.7' })
  assert.equal(await p.handlers.get(SETTINGS_IPC.engine)?.(subframe), null)
  p.setEngine({ state: 'missing', looked: '/Applications/Mexerica.app' })
  assert.equal(await p.api.settings.engine?.(), null)
  p.native.dispose()
})
