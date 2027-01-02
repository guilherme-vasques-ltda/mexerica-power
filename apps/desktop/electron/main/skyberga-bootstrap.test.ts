// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, mock } from 'node:test'

import {
  isSessionSnapshot,
  SKYBERGA_IPC,
  SKYBERGA_POINT_IPC,
} from '../../../../packages/skyberga/src/v1.2.ts'

import { SKYBERGA_LIVE_IPC } from '../../../../packages/skyberga/src/v1.4.ts'
import { createSkybergaPreloadApi } from '../preload-parts/skyberga.ts'
import { resolveSkybergaPreloadApi } from '../../src/mexerica/skyberga/preload-adapter.ts'
import * as entry from './mexerica/skyberga/entry.ts'
import { AVAILABILITY_IPC, CHAT_IPC, HOST_IPC } from './mexerica/skyberga/host-wire.ts'
import { HUD_URL } from './mexerica/skyberga/hud-window.ts'
import { isSettingsState, SETTINGS_IPC } from './mexerica/skyberga/settings-wire.ts'
import * as liveAudio from './skyberga/live/live-audio.ts'

import type { AsrEngine, AsrEvent } from './mexerica/skyberga/voice/asr.ts'
import type { Events as LiveEvents } from './skyberga/live/live-transport.ts'

test('main bootstrap binds one authenticated pane, opens a private passive HUD on start and tears down IPC', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'skyberga-main-'))

  t.after(() => rmSync(root, { recursive: true, force: true }))
  const handlers = new Map<string, (event: unknown, value?: unknown) => Promise<unknown>>()
  const protocols = new Set<string>()
  let ended = 0
  let guards = 0
  let returnedFocus = 0
  let panels = 0
  let shows = 0
  let enabled = false
  let shortcut = false
  let liveStops = 0
  let liveStarts = 0
  const stopped: string[] = []
  const win = new EventEmitter()
  const sent: unknown[] = []
  const frame = {
    url: 'app://./index.html',
    send: (ch: string, v: unknown) => {
      if (ch === HOST_IPC) sent.push(v)
    },
  }
  const sender = {
    isDestroyed: () => false,
    mainFrame: frame,
    once: () => {},
    getURL: () => frame.url,
  }

  Object.assign(win, { webContents: sender, isDestroyed: () => false })
  const event = { sender, senderFrame: frame }
  const snapshots: unknown[] = []
  const panelFrame = {
    url: HUD_URL,
    send(channel: string, value: unknown) {
      if (channel === SKYBERGA_IPC.snapshot) snapshots.push(value)
      else frame.send(channel, value)
    },
  }
  const panel = Object.assign(new EventEmitter(), {
    webContents: { ...sender, mainFrame: panelFrame },
    isDestroyed: () => false,
    destroy: () => {
      ended++
    },
  })
  const ipcMain = {
    handle: (ch: string, fn: never) => handlers.set(ch, fn),
    removeHandler: (ch: string) => handlers.delete(ch),
  }
  const protocol = {
    handle: (scheme: string) => protocols.add(scheme),
    unhandle: (scheme: string) => protocols.delete(scheme),
  }
  const stub = (id: string, namedExports: Record<string, unknown>) =>
    mock.module(id, { namedExports })

  const screens = new EventEmitter()
  const power = new EventEmitter()

  stub('electron', {
    shell: {},
    protocol,
    net: {},
    nativeImage: {},
    app: { getPath: () => root },
    ipcMain,
    dialog: {},
    clipboard: {},
    nativeImage: {},
    Tray: undefined,
    Menu: {},
    screen: screens,
    powerMonitor: power,
    safeStorage: { isEncryptionAvailable: () => false },
    systemPreferences: { getMediaAccessStatus: () => 'granted' },
    globalShortcut: {
      register: () => {
        shortcut = true

        return true
      },
      unregister: () => {
        shortcut = false
      },
    },
    BrowserWindow: {
      getAllWindows: () => [],
      fromWebContents: (wc: unknown) => (wc === sender ? win : panel),
    },
    session: {
      fromPartition: (key: string) => {
        assert.equal(key, 'skyberga-hud')

        return { protocol }
      },
    },
  })
  stub('./mexerica/skyberga/entry.ts', { ...entry, skybergaEnabled: () => enabled })
  let signedIn = false
  let accountChanged = () => {}

  stub('../auth-session.ts', {
    authSession: {
      context: () => ({
        api: 'https://example.invalid',
        token: signedIn ? 'test' : null,
        userId: signedIn ? 'owner' : null,
        signal: new AbortController().signal,
      }),
      subscribe: (listener: () => void) => {
        accountChanged = listener

        return () => {}
      },
    },
  })
  const chrome: { conversationId: string; state: string }[] = []

  stub('../atlas/client.ts', {
    call: async (_method: string, route: string, body: (typeof chrome)[number]) => {
      if (route === '/teams/team/skyberga/chat') return { conversationId: 'chat' }
      await new Promise((resolve) => setTimeout(resolve, 20))
      chrome.push(body)

      return { stopped: true }
    },
  })
  stub('../auth/token-store.ts', {
    keychainFor: () => ({
      get: async (name: string) => (name.startsWith('TYPESAFE_API_KEY:') ? 'fixture-key' : null),
    }),
    secureStorageEnabled: () => false,
  })
  stub('./env.ts', { isDev: false })
  // The window shows a Bot's conversation all along, and Skyberga's own is another one.
  stub('./window-session.ts', { activeWindowPane: () => ({ sessionId: 'bot', teamId: 'team' }) })
  const asked: { sessionId: string; teamId?: string; words: string }[] = []
  const rooms = new Set<string>()
  let onAir: LiveEvents | undefined

  stub('../agent/chat-abort.ts', { abortChat: async () => ({ status: 'local' }) })
  stub('../agent/chat.ts', {
    startChat: async (args: { sessionId: string; teamId?: string; messages: unknown[] }) => {
      const { sessionId, teamId, messages } = args

      asked.push({ sessionId, teamId, words: JSON.stringify(messages) })
      rooms.add(sessionId)
    },
  })
  stub('./local-runtime/index.ts', {
    localProviderCredentials: { get: async () => null, has: async () => false },
    bundleRoot: () => root,
    getLocalRuntimeState: () => ({ connection: 'online', deviceId: 'mac', userId: 'owner' }),
  })
  stub('./local-runtime/cua-stream.ts', {
    cuaDriverConfig: () => ({ releaseInputOnInterrupt: () => {} }),
  })
  stub('./local-runtime/mac-screen-app.ts', {
    computerGate: () => () => true,
    askAccessibility: () => {},
  })
  stub('./local-runtime/computer-access.ts', { onComputerAccessRevoked: () => () => {} })
  stub('../window-raise.ts', { raiseWindow: () => {} })
  stub('./skyberga/live/live-provider.ts', {
    liveAccounts: {},
    sameLiveAccount: () => false,
    validLiveKey: () => false,
    createLiveProvider: () => async (_: unknown, signal: AbortSignal, events: LiveEvents) => {
      onAir = events
      liveStarts++
      signal.addEventListener('abort', () => stopped.push('abort'))

      return { close: () => stopped.push('transport') }
    },
  })
  stub('./skyberga/live/live-audio.ts', {
    ...liveAudio,
    nativeLiveAudio: () => async () => ({ mute: () => {}, close: () => stopped.push('audio') }),
  })
  const surface = {
    windowId: 3,
    appPid: 88,
    identity: 'calc',
    appName: 'Calculator',
    bundleId: 'com.apple.calculator',
    category: 'ordinary',
    windowTitle: 'Calculator',
    focused: true,
  }
  let drawn = 0
  let cleared = 0

  stub('./mexerica/skyberga/driver.ts', {
    desktopDriver: () => ({
      surface: () => surface,
      probe: async () => surface,
      holdProbe: () => {},
      glance: () => surface,
      look: async () => surface,
      metadata: () => ({
        ...surface,
        windowFrame: { x: 0, y: 0, width: 400, height: 200 },
        displayId: 'display',
      }),
      browser: { allows: () => false, interrupt: async () => true },
      close: async () => {
        ended++
      },
    }),
  })
  stub('./mexerica/skyberga/overlay-host.ts', {
    createOverlayHost: () => ({
      render: () => {},
      restart: () => {},
      watchInk: async () => true,
      onInkLoss: () => () => undefined,
      ink: async () => {
        drawn++

        return { ok: true, drawnIds: ['fixture'], erased: 0, cleared: 0 }
      },
      clearInk: async () => {
        cleared++

        return { cleared: 1 }
      },
      dispose: () => {
        ended++
      },
    }),
  })
  stub('./mexerica/skyberga/input-guard.ts', {
    bindSkybergaInputGuard: () => {
      guards++

      return {
        guard: {
          setChord: () => true,
          giveBackX11: () => ++returnedFocus,
          live: async () => true,
          health: () => ({ secureInput: false, tapActive: true, human: false }),
          isAvailable: () => true,
          blockingReason: () => null,
          interrupt: async () => true,
        },
        dispose: () => {
          ended++
        },
      }
    },
    dispatchWithInputGuard: () => {},
    startSkybergaInputGuard: () => {},
  })
  let resized = 0
  const behind: unknown[] = []

  stub('./mexerica/skyberga/stays-behind.ts', {
    giveKeyboardInPlace: () => {},
    staysBehind: (win: unknown) => {
      assert.equal(shows, behind.length, 'macOS has to know before the bar is seen')
      behind.push(win)
    },
  })
  stub('./mexerica/skyberga/hud-window.ts', {
    HUD_URL,
    createSkybergaHudWindow: (
      _: unknown,
      options: { document: string; onUnavailable: (win: typeof panel) => void },
    ) => {
      assert.equal(options.document, HUD_URL)
      panels++
      options.onUnavailable(panel)

      return {
        win: panel,
        ready: Promise.resolve(),
        comesUp: () => {},
        show: () => {
          shows++
        },
        captureExclusion: () => 99,
        setClickThrough: () => {},
        resizeContent: () => {
          resized++
        },
      }
    },
  })
  let pending: Promise<void> | undefined
  let serverStatus = 200
  let statusReads = 0

  t.mock.method(globalThis, 'fetch', async () => {
    await pending
    statusReads++
    if (serverStatus !== 200) return new Response(null, { status: serverStatus })

    return Response.json({ enabled: true, cloud: false })
  })
  const listeners = new Set<(event: AsrEvent) => void>()
  const hear = (event: AsrEvent) => {
    for (const listener of listeners) listener(event)
  }

  let cropTaken: (place: unknown, part: unknown) => void = () => {}
  let cropHost: ((grant: unknown) => { conversationId: string } | null) | undefined

  stub('./mexerica/skyberga/crop-delivery.ts', {
    createCropDelivery: (options: { accept: typeof cropTaken; host: typeof cropHost }) => {
      cropTaken = options.accept
      cropHost = options.host

      return { send: async () => {} }
    },
  })
  stub('./mexerica/skyberga/voice/asr.ts', {
    createAppleSpeechAsrEngine: (): AsrEngine => ({
      id: 'fake',
      onEvent: (listener) => {
        listeners.add(listener)

        return () => void listeners.delete(listener)
      },
      start: async () => {
        hear({ type: 'ready' })

        return true
      },
      stop: async () => hear({ type: 'final', text: 'não envia isso para a Ana?' }),
      cancel: () => {},
    }),
  })
  const turns: string[] = []
  let mayTalk: (() => boolean) | undefined
  let hushed = 0

  stub('./mexerica/skyberga/voice/speech.ts', {
    createSpeech: ({ allowed }: { allowed: () => boolean }) => {
      mayTalk = allowed

      return {
        onEvent: () => () => {},
        off: () => !allowed(),
        speaking: () => false,
        saying: () => null,
        talkedOver: () => false,
        turned: () => {},
        say: () => null,
        more: () => false,
        warm: () => {},
        stop: () => {
          hushed++
        },
        dispose: () => {},
      }
    },
  })
  stub('./mexerica/skyberga/voice/answer-aloud.ts', {
    createAnswerAloud: () => ({
      over: () => true,
      hush: () => {},
      hear: () => {},
      turn: (by: string, on: boolean) => void turns.push(`${by} ${String(on)}`),
    }),
  })
  const { createReadyWindow } = await import('./mexerica/skyberga/ready-window.ts')
  let mayWait: (() => boolean) | undefined
  let rests = 0

  stub('./mexerica/skyberga/ready-window.ts', {
    createReadyWindow: (...args: Parameters<typeof createReadyWindow>) => {
      const ready = createReadyWindow(...args)

      mayWait = args[1]

      return {
        ...ready,
        rest: () => {
          rests++
          ready.rest()
        },
      }
    },
  })
  const { startSkyberga } = await import('./mexerica/skyberga/bootstrap.ts')

  assert.equal(startSkyberga(), undefined)
  assert.equal(handlers.size, 0)
  enabled = true
  const app = startSkyberga({
    stopLive: () => {
      liveStops++
    },
  })!

  try {
    assert.ok(handlers.has(SKYBERGA_POINT_IPC.reply))
    assert.ok(protocols.has('skyberga-crop'))
    assert.equal(guards + panels, 0)
    assert.equal(mayWait?.(), false, 'the app opens before anybody signs in')
    signedIn = true
    accountChanged()
    assert.deepEqual([mayWait(), rests], [true, 1], 'and the pill waits from the sign-in on')
    const start = () =>
      handlers.get(SKYBERGA_IPC.command)!(event, { type: 'start', conversationId: 'chat' })

    const update = (patch: unknown) => handlers.get(SETTINGS_IPC.update)!(event, patch)

    const load = () => handlers.get(SETTINGS_IPC.load)!(event) as Promise<{ enabled: boolean }>

    const availability = () => handlers.get(AVAILABILITY_IPC)!(event)

    const chat = (team: unknown, from: unknown = event) =>
      (handlers.get(CHAT_IPC) as (...args: unknown[]) => Promise<unknown>)(from, team)

    assert.equal((await load()).enabled, true)
    assert.equal(await availability(), 'failed', 'its conversation was not opened yet')
    assert.deepEqual(await start(), { ok: false, error: 'policy_denied' })
    assert.deepEqual(await chat('team', { sender, senderFrame: { ...frame } }), {
      refused: 'failed',
    })
    assert.deepEqual(await chat('../other'), { refused: 'failed' })
    assert.deepEqual(await chat('team'), { conversationId: 'chat' })
    assert.equal(guards + panels + liveStarts, 0, 'on opens nothing by itself')
    await update({ enabled: false })
    assert.equal(await availability(), 'off')
    await update({ enabled: true })
    assert.equal((await load()).enabled, true)
    assert.equal(await availability(), 'ready')
    assert.equal(
      await handlers.get(AVAILABILITY_IPC)!({ sender, senderFrame: { ...frame } }),
      'failed',
    )
    serverStatus = 403
    assert.deepEqual(await start(), { ok: false, error: 'policy_denied' })
    const reads = statusReads

    assert.equal(await availability(), 'not_seen')
    assert.equal(statusReads, reads, 'the refusal just read is not asked for again')
    serverStatus = 200
    assert.equal(await availability(), 'ready')
    assert.equal(guards + panels, 0, 'checking opens nothing')
    let resume!: () => void

    pending = new Promise<void>((resolve) => {
      resume = resolve
    })
    const stale = start()

    await new Promise<void>((resolve) => setImmediate(resolve))
    await update({ enabled: false })
    await update({ enabled: true })
    resume()
    assert.deepEqual(await stale, { ok: false, error: 'policy_denied' })
    assert.equal(panels, 0)
    assert.equal(guards, 0)
    const selected = await update({
      source: 'openrouter',
      openrouterModel: 'google/gemini-decision-2',
      consent: true,
    })

    assert.ok(isSettingsState(selected))
    assert.deepEqual(selected.decision, {
      source: 'openrouter',
      model: 'google/gemini-decision-2',
      consent: false,
      availability: 'available',
    })
    assert.equal(await update({ consent: true }), null)
    await update({ source: 'byok' })
    await update({ consent: true })
    const result = (await start()) as {
      ok: boolean
      snapshot: { sessionId: string; generation: number; mode: string }
    }

    assert.equal(result.ok, true)
    assert.equal(result.snapshot.mode, 'act')
    assert.equal(liveStarts, 0)
    assert.equal(entry.skybergaLocked(), true)
    assert.equal(await availability(), 'busy')
    assert.equal(guards, 1)
    assert.equal(shows, 1)
    const request = entry.withSkyberga(undefined)
    const consent = async () => {
      const reply = (await request({
        method: 'skyberga',
        op: 'status',
        teamId: 'team',
        owner: { userId: 'owner', deviceId: 'mac', conversationId: 'chat' },
      })) as { skyberga: { cloudConsent: boolean } }

      return reply.skyberga.cloudConsent
    }

    assert.ok(isSessionSnapshot(result.snapshot))
    assert.deepEqual(result.snapshot.decision, {
      source: 'byok',
      model: 'jev-1.16.0',
      consent: true,
      availability: 'available',
    })
    assert.equal(await consent(), false)
    const { sessionId, generation, revision } = result.snapshot
    const hudEvent = { sender: panel.webContents, senderFrame: panelFrame }

    await handlers.get(SKYBERGA_IPC.getSnapshot)!(hudEvent)
    await update({ consent: false })
    const revoked = snapshots.at(-1)

    assert.ok(isSessionSnapshot(revoked))
    assert.equal(revoked.generation, generation)
    assert.ok(revoked.revision > revision)
    assert.equal(revoked.jevSource, 'byok')
    assert.equal(revoked.decision.consent, false)
    assert.equal(await update({ source: 'cloud' }), null)
    assert.equal(await consent(), false)
    await update({ consent: true })
    assert.equal(await consent(), false)

    for (const enabled of [true, false]) {
      await handlers.get(SKYBERGA_IPC.command)!(event, {
        type: 'configureDecision',
        source: 'byok',
        consent: enabled,
        sessionId,
        generation,
      })
      assert.equal(await consent(), false)
    }
    const host = handlers.get(HOST_IPC)! as (...args: unknown[]) => Promise<unknown>
    const inkDevice = {
      method: 'skyberga',
      teamId: 'team',
      owner: { userId: 'owner', deviceId: 'mac', conversationId: 'chat' },
      grant: {
        userId: 'owner',
        deviceId: 'mac',
        conversationId: 'chat',
        sessionId,
        generation,
        mode: 'act',
      },
      turnId: 'turn',
    }
    const ticket = (await request({ ...inkDevice, op: 'ink-frame' })) as {
      skyberga: Record<string, unknown>
    }
    const draw = { ...ticket.skyberga, ops: [{ op: 'box', x: 20, y: 20, w: 30, h: 30 }] }

    assert.ok(ticket.skyberga.frameId)
    assert.equal(
      ((await request({ ...inkDevice, op: 'ink', request: draw })) as { skyberga: { ok: boolean } })
        .skyberga.ok,
      true,
    )
    await host(hudEvent, { type: 'clearInk' })
    assert.equal(cleared, 1)
    assert.equal(
      ((await request({ ...inkDevice, op: 'ink', request: draw })) as { skyberga: { ok: boolean } })
        .skyberga.ok,
      false,
    )
    assert.equal(drawn, 1)
    const beforeOptOut = (await request({ ...inkDevice, op: 'ink-frame' })) as {
      skyberga: Record<string, unknown>
    }

    assert.ok(beforeOptOut.skyberga.frameId)
    await update({ quick: { ink: false } })
    await update({ quick: { ink: true } })
    assert.equal(
      (
        (await request({
          ...inkDevice,
          op: 'ink',
          request: { ...draw, ...beforeOptOut.skyberga },
        })) as { skyberga: { ok: boolean } }
      ).skyberga.ok,
      false,
    )
    assert.equal(drawn, 1)
    Object.assign(surface, { appName: '1Password', bundleId: 'com.1password.1password' })
    assert.equal(
      ((await request({ ...inkDevice, op: 'ink-frame' })) as { skyberga: unknown }).skyberga,
      null,
    )
    Object.assign(surface, { appName: 'Calculator', bundleId: 'com.apple.calculator' })

    assert.equal(await host(hudEvent, { type: 'context' }), 'chat')
    const message = { type: 'send', text: 'Question' }

    await host(event, message)
    await host({ ...hudEvent, senderFrame: frame }, message)
    await host(hudEvent, { ...message, token: 'extra' })
    await host(event, { type: 'transcript', text: 'stale' }, 'old-session')
    assert.equal(returnedFocus, 0)
    assert.deepEqual(sent, [])
    assert.equal(asked.length, 0)
    const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

    await host(hudEvent, message)
    assert.equal(returnedFocus, process.platform === 'linux' ? 1 : 0)
    await settle()
    assert.equal(asked.length, 1)
    assert.equal(asked[0]?.sessionId, 'chat')
    assert.equal(asked[0].teamId, 'team')
    assert.match(asked[0].words, /"text":"Question"/)
    await host(event, { type: 'transcript', text: 'voice' }, sessionId)
    assert.deepEqual(sent, [{ type: 'transcript', text: 'voice' }], 'no window hears the request')
    // "Again" is about the last quick command only until something goes to the conversation.
    const again = async () => {
      asked.length = 0
      await host(hudEvent, { type: 'send', text: 'de novo' })
      await settle()

      return asked.length > 0
    }

    await host(hudEvent, { type: 'send', text: 'desce' })
    assert.equal(await again(), false)
    cropTaken({ teamId: 'team', conversationId: 'chat' }, { groupId: 'crop' })
    assert.equal(await again(), true, 'after pointing at something')
    await host(hudEvent, { type: 'send', text: 'desce' })
    asked.length = 0
    await host(hudEvent, { type: 'startVoice' })
    assert.ok(turns.includes('button true'))
    await host(hudEvent, { type: 'stopVoice' })
    await settle()
    assert.ok(turns.includes('button false'))
    assert.equal(turns.at(-1), 'talking false')
    assert.ok(JSON.stringify(asked).includes('não envia isso para a Ana?'))
    assert.equal(await again(), true, 'after a request by voice')
    await host(event, { type: 'transcript', text: 'pela voz da conta', send: true }, sessionId)
    await settle()
    assert.match(asked.at(-1)!.words, /pela voz da conta/)
    await update({ quick: { voiceContinuous: true } })
    await settle()
    turns.length = 0
    hear({ type: 'partial', text: 'uma conversa na sala' })
    assert.ok(!turns.includes('talking true'), 'no voice nearby is a turn')
    hear({ type: 'partial', text: 'Skyberga, escreve' })
    assert.equal(turns.at(-1), 'talking true', 'called by its name, it says nothing over them')
    hear({ type: 'final', text: 'Skyberga, escreve para o Rui' })
    await settle()
    assert.match(asked.at(-1)!.words, /escreve para o Rui/)
    assert.equal(turns.at(-1), 'talking false')
    assert.equal(mayTalk?.(), true)
    hushed = 0
    power.emit('lock-screen')
    assert.deepEqual([mayTalk?.(), hushed > 0], [false, true], 'nobody is there to hear it')
    power.emit('unlock-screen')
    assert.equal(mayTalk?.(), true)
    await settle()
    hear({ type: 'partial', text: 'Skyberga, escreve' })
    assert.equal(turns.at(-1), 'talking true')
    hear({ type: 'error', code: 'voice_unavailable' })
    await settle()
    assert.equal(turns.at(-1), 'talking false', 'a recognizer that fails holds nobody back')
    await update({ quick: { voiceContinuous: false } })
    const resize = handlers.get(SETTINGS_IPC.resize)!

    await resize(event, { width: 410, height: 210 })
    assert.equal(resized, 0)
    await resize(
      { sender: panel.webContents, senderFrame: panelFrame },
      { width: 410, height: 210 },
    )
    assert.equal(resized, 1)
    assert.equal(shortcut, true)
    const startLive = {
      type: 'startLive',
      sessionId,
      generation,
      config: {
        provider: 'gemini_live',
        credentialSource: 'byok',
        voiceEnabled: true,
        videoEnabled: true,
        maxFps: 1,
      },
    }
    const apiFor = (caller: unknown) => {
      const preload = createSkybergaPreloadApi(
        {
          invoke: async (name, ...args) => handlers.get(name)?.(caller, ...args),
          on: () => undefined,
          removeListener: () => undefined,
        },
        true,
      )

      return resolveSkybergaPreloadApi({ mexericaSkyberga: preload })
    }
    const settings = apiFor(event)?.settings
    const feed = apiFor(hudEvent)?.live

    assert.ok(settings && feed)
    const begin = {
      ...startLive,
      type: 'startLive',
      config: { ...startLive.config, provider: 'gemini_live', credentialSource: 'byok' },
    } as const

    assert.equal((await feed.command(begin)).ok, false)
    const saved = await settings.update({ liveConfig: begin.config })

    assert.deepEqual(saved.liveConfig, begin.config)
    assert.equal(saved.liveConsent, true)
    assert.equal(
      (await feed.command({ ...begin, config: { ...begin.config, credentialSource: 'cloud' } })).ok,
      false,
    )
    assert.equal((await feed.command(begin)).ok, true)
    assert.equal(liveStarts, 1)
    assert.equal((await feed.getSnapshot())?.broadcast.state, 'live_listening')
    onAir!.caption!('user', 'manda a referência para a Ana')
    assert.deepEqual(await onAir!.tool({ id: 'call', tool: 'ask_bot', input: {} }), { ok: true })
    await settle()
    assert.match(asked.at(-1)!.words, /manda a referência para a Ana/)
    assert.deepEqual([...rooms], ['chat'], 'no voice of Skyberga reaches the Bot on the screen')
    assert.doesNotMatch(JSON.stringify(sent), /conta|Rui|Ana/, 'no window hears any of it')
    const revoking = settings.update({ liveConsent: false })

    assert.deepEqual(stopped, ['audio', 'abort', 'transport'])
    await revoking
    assert.equal((await feed.getSnapshot())?.broadcast.pausedReason, 'consent_revoked')
    assert.equal((await feed.command(begin)).ok, false)
    stopped.length = 0
    await settings.update({ liveConsent: true, liveConsentFor: begin.config })
    assert.equal((await feed.command(begin)).ok, true)
    const blockingLive = settings.update({ quick: { voiceLocalOnly: true } })

    assert.deepEqual(stopped, ['audio', 'abort', 'transport'])
    await blockingLive
    assert.equal((await feed.command(begin)).ok, false)
    assert.equal(liveStarts, 2)
    await settings.update({ quick: { voiceLocalOnly: false } })
    assert.equal(liveStarts, 2)
    stopped.length = 0
    assert.deepEqual(await feed.command(begin), {
      ok: true,
      snapshot: await handlers.get(SKYBERGA_LIVE_IPC.getSnapshot)!(event),
    })
    const liveCommand = handlers.get(SKYBERGA_LIVE_IPC.command)!

    const disabling = update({ enabled: false })

    assert.deepEqual(stopped, ['audio', 'abort', 'transport'])
    await disabling
    assert.deepEqual(await liveCommand(hudEvent, startLive), {
      ok: false,
      error: 'live_policy_denied',
    })
    assert.equal(liveStops, 3)
    assert.equal(entry.skybergaLocked(), false)
    assert.equal(shortcut, false)
    assert.equal((await load()).enabled, false)
    assert.deepEqual(await start(), { ok: false, error: 'policy_denied' })
    assert.equal(shows, 1)
    await update({ enabled: true })
    const reopened = (await start()) as typeof result

    assert.equal(reopened.ok, true)
    assert.equal(reopened.snapshot.mode, 'act')
    assert.equal(shows, 2)
    assert.deepEqual(behind, [panel, panel])
    assert.equal(shortcut, true)
    await handlers.get(SKYBERGA_IPC.command)!(event, {
      type: 'stop',
      sessionId: reopened.snapshot.sessionId,
      generation: reopened.snapshot.generation,
    })
    await update({ allowAct: false })
    const shown = (await start()) as typeof result

    assert.equal(shown.ok, true)
    assert.equal(shown.snapshot.mode, 'show')
    const opened = shown.snapshot
    const paused = (await handlers.get(SKYBERGA_IPC.command)!(event, {
      type: 'pause',
      sessionId: opened.sessionId,
      generation: opened.generation,
    })) as typeof result
    const crop = {
      userId: 'owner',
      deviceId: 'mac',
      conversationId: 'chat',
      sessionId: opened.sessionId,
      mode: 'show',
    }

    assert.equal(
      cropHost?.({ ...crop, generation: paused.snapshot.generation })?.conversationId,
      'chat',
      'a crop is sent with the session paused',
    )
    assert.equal(cropHost?.({ ...crop, generation: opened.generation }), null)
    await new Promise((resolve) => setTimeout(resolve, 60))
    assert.equal(chrome.pop()?.state, 'paused')
  } finally {
    await app.dispose()
    await app.dispose()
  }
  assert.deepEqual(
    chrome.map(({ conversationId, state }) => [conversationId, state]),
    Array.from({ length: 3 }, () => ['chat', 'ended']),
    'closing the app waits for the server to hear that the last session ended',
  )
  assert.equal(handlers.size + protocols.size, 0)
  assert.deepEqual(screens.eventNames(), [])
  assert.equal(entry.skybergaLocked(), false)
  assert.equal(ended, 12)
  assert.equal(shortcut, false)
})
