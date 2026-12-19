import { afterEach, expect, spyOn, test } from 'bun:test'

import { RTC_READY_FRAME, asksForRtc, unsupportedReason, webrtcTally } from './desktop-webrtc'

import type { WebrtcOutcome } from './desktop-webrtc'
import type { WebrtcConfig } from '@/config/webrtc'
import type { HolderMessage, LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { WSContext, WSEvents } from 'hono/ws'

import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { holderChannel, streamChannel } from '@/lib/agent/devices/local-runtime/protocol'
import { config } from '@/config'
import { runtimeDesktopEvents } from '@/lib/claude-code-preview/runtime-desktop-stream'
import * as observability from '@/lib/observability'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'

// Run with: cd apps/backend && bun test src/mexerica/desktop-webrtc.test.ts

useAgentDeviceStore({})
useAgentDb({})
useRuntimeCatalog({})

const hello = { tab: false, invited: false, servers: 1, webrtc: true }

test('a stream that never asked for WebRTC is not counted', () => {
  const seen: WebrtcOutcome[] = []

  webrtcTally((outcome) => seen.push(outcome)).end()
  expect(seen).toEqual([])
})

test('a stream counts once: live, fallback, or why it stayed on the WebSocket', () => {
  const seen: WebrtcOutcome[] = []
  const live = webrtcTally((outcome) => seen.push(outcome))
  const fallback = webrtcTally((outcome) => seen.push(outcome))
  const invitee = webrtcTally((outcome) => seen.push(outcome))

  live.hello(hello)
  live.live()
  live.end()
  live.end()
  fallback.hello(hello)
  fallback.end()
  invitee.hello({ ...hello, invited: true })
  invitee.live()
  invitee.end()
  expect(seen).toEqual([
    { outcome: 'live' },
    { outcome: 'fallback' },
    { outcome: 'unsupported', reason: 'invitee' },
  ])
})

test('the reason a viewer stays on the WebSocket follows the order the stream checks', () => {
  expect(unsupportedReason({ ...hello, tab: true, invited: true })).toBe('browser_view')
  expect(unsupportedReason({ ...hello, invited: true, servers: 0 })).toBe('invitee')
  expect(unsupportedReason({ ...hello, servers: 0, webrtc: false })).toBe('no_servers')
  expect(unsupportedReason({ ...hello, webrtc: false })).toBe('computer')
  expect(unsupportedReason(hello)).toBeUndefined()
})

test('only a viewer that opened with ?rtc=1 is told WebRTC is there', () => {
  expect(asksForRtc(new URL('wss://api.example.test/desktop?rtc=1'))).toBe(true)
  expect(asksForRtc(new URL('wss://api.example.test/desktop?binary=1'))).toBe(false)
  expect(asksForRtc(null)).toBe(false)
})

// The stream itself: the ready frame, the viewer's `live`, and one line in the log per stream.

const target = {
  userId: 'owner',
  deviceId: 'pc',
  teamId: 'team',
  sessionId: 'chat',
  display: 2,
  viewer: 'owner',
}
const webrtc: WebrtcConfig = {
  stunUrls: ['stun:stun.example.test:3478'],
  turnUrls: [],
  turnTtlSeconds: 600,
}
const closers: (() => void)[] = []

afterEach(() => {
  while (closers.length > 0) closers.pop()?.()
})

async function connect(
  status: Partial<LocalRuntimeStatus>,
  url: string,
  extra: Record<string, unknown> = {},
) {
  const presence = createMemoryPresenceStore()
  const bus = createLocalTunnelBus()
  const toHost: string[] = []
  const toViewer: unknown[] = []
  const ws = {
    url: new URL(url),
    send: (data: unknown) => toViewer.push(data),
    close() {},
  } as unknown as WSContext

  await presence.claim('owner', 'pc', 'conn')
  await presence.put('owner', 'pc', {
    conn: 'conn',
    status: { agents: {}, desktopOpen: true, ...status },
    seenAt: Date.now(),
  })
  await bus.subscribe(holderChannel('owner', 'pc'), (raw) => {
    const message = JSON.parse(raw) as HolderMessage

    if (message.t === 'open')
      void bus.publish(streamChannel(message.s), JSON.stringify({ t: 'opened', s: message.s }))
    if (message.t === 'data') toHost.push(message.d)
  })
  const events = runtimeDesktopEvents(
    { ...target, ...extra },
    { bus, presence, webrtc, invitedNow: async () => extra.invited as never },
  ) as Required<WSEvents>
  const send = async (data: string) => {
    events.onMessage(new MessageEvent('message', { data }), ws)
    await Bun.sleep(20)
  }
  const end = () => {
    events.onClose(new CloseEvent('close'), ws)
  }

  events.onOpen(new Event('open'), ws)
  closers.push(end)
  await Bun.sleep(20)

  return { send, end, toHost, toViewer }
}

function outcomes(calls: unknown[][]) {
  return calls
    .filter((call) => call[1] === 'desktop_webrtc_outcome')
    .map((call) => call[2] as WebrtcOutcome)
}

test('a viewer that asks with ?rtc=1 hears first that WebRTC is there; one that does not, never', async () => {
  const asked = await connect({ webrtc: true }, 'wss://api.example.test/desktop?rtc=1')
  const old = await connect({ webrtc: true }, 'wss://api.example.test/desktop?binary=1')

  expect(asked.toViewer[0]).toBe(RTC_READY_FRAME)
  expect(old.toViewer).toEqual([])
})

test('the viewer’s live is counted, not passed to the computer, and the stream logs once', async () => {
  const spy = spyOn(observability, 'logEvent')

  try {
    const { send, end, toHost } = await connect({ webrtc: true }, 'wss://api.example.test/d?rtc=1')

    await send('{"rtc":{"kind":"hello"}}')
    await send('{"rtc":{"kind":"live"}}')
    expect(toHost.some((frame) => frame.includes('"live"'))).toBe(false)
    end()
    end()
    expect(outcomes(spy.mock.calls)).toEqual([{ outcome: 'live' }])
  } finally {
    spy.mockRestore()
  }
})

test('a stream offered WebRTC whose picture never played counts as a fallback', async () => {
  const spy = spyOn(observability, 'logEvent')

  try {
    const { send, end } = await connect({ webrtc: true }, 'wss://api.example.test/d?rtc=1')

    await send('{"rtc":{"kind":"hello"}}')
    end()
    expect(outcomes(spy.mock.calls)).toEqual([{ outcome: 'fallback' }])
  } finally {
    spy.mockRestore()
  }
})

test('a computer without WebRTC counts the reason, and a live from it is ignored', async () => {
  const spy = spyOn(observability, 'logEvent')

  try {
    const { send, end } = await connect({}, 'wss://api.example.test/d?rtc=1')

    await send('{"rtc":{"kind":"hello"}}')
    await send('{"rtc":{"kind":"live"}}')
    end()
    expect(outcomes(spy.mock.calls)).toEqual([{ outcome: 'unsupported', reason: 'computer' }])
  } finally {
    spy.mockRestore()
  }
})

test('MEXERICA_WEBRTC_INVITEES=false keeps an invitee on the WebSocket stream; the owner still gets WebRTC', async () => {
  const spy = spyOn(observability, 'logEvent')
  const before = config.mexericaWebrtc.invitees

  config.mexericaWebrtc.invitees = false
  try {
    for (const invited of ['view', 'control']) {
      const guest = await connect({ webrtc: true }, 'wss://api.example.test/d?rtc=1', { invited })

      await guest.send('{"rtc":{"kind":"hello"}}')
      expect(guest.toViewer.at(-1)).toBe('{"rtc":{"kind":"unsupported"}}')
      expect(guest.toHost.some((frame) => frame.includes('"rtc"'))).toBe(false)
      guest.end()
    }
    const owner = await connect({ webrtc: true }, 'wss://api.example.test/d?rtc=1')

    await owner.send('{"rtc":{"kind":"hello"}}')
    expect(String(owner.toViewer.at(-1))).toContain('"config"')
    owner.end()
    expect(outcomes(spy.mock.calls)).toEqual([
      { outcome: 'unsupported', reason: 'invitee' },
      { outcome: 'unsupported', reason: 'invitee' },
      { outcome: 'fallback' },
    ])
  } finally {
    config.mexericaWebrtc.invitees = before
    spy.mockRestore()
  }
})

test('by default an invitee gets WebRTC like the owner', async () => {
  expect(config.mexericaWebrtc.invitees).toBe(true)
  const guest = await connect({ webrtc: true }, 'wss://api.example.test/d?rtc=1', {
    invited: 'view',
  })

  await guest.send('{"rtc":{"kind":"hello"}}')
  expect(String(guest.toViewer.at(-1))).toContain('"config"')
})
