// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { setImmediate as next } from 'node:timers/promises'

import { createHold } from './hold.ts'
import { BAR_IPC, HOST_IPC } from './host-wire.ts'
import type { Hold } from './hold.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()

mock.module('electron', {
  namedExports: {
    ipcMain: {
      handle: (name: string, fn: (...args: unknown[]) => Promise<unknown>) =>
        handlers.set(name, fn),
      removeHandler: (name: string) => handlers.delete(name),
    },
  },
})
const { registerPanelHost } = await import('./host-ipc.ts')

function rig() {
  const owner = { userId: 'u', conversationId: 'chat', teamId: 'team', deviceId: 'd' }
  const grant: SkybergaGrant = { ...owner, sessionId: 'session', generation: 1, mode: 'act' }
  const current = { ...grant }
  const hold = createHold(
    { subscribe: () => () => {} },
    { checkpoint: async () => ({ grant, lookAgain: false }) },
    35,
    250,
  )
  const sent: unknown[][] = []
  const frame = {
    url: 'app://./local-runtime/skyberga-hud.html',
    send: (...args: unknown[]) => sent.push(args),
  }
  const outside = { halt: 'running', changed: () => {} }
  const icon: unknown[] = []
  const chat = {
    url: 'app://./index.html',
    send(...[channel, value]: unknown[]) {
      assert.equal(channel, BAR_IPC, 'not a chat request')

      return icon.push(value)
    },
  }
  const shows: string[] = []
  const mic = { hearsStop: false }
  const hud = { mainFrame: frame, isDestroyed: () => false }
  const source = { mainFrame: chat, isDestroyed: () => false }
  const condition = { visible: true, top: true, away: false, clickThrough: false, moved: 0 }
  const state = {
    hud: {
      win: { webContents: hud, isDestroyed: () => false },
      frame: () => ({ notch: null, home: true }),
      shown: () => condition.visible,
      buttonAt: (x: number, y: number) =>
        condition.clickThrough ? null : { x: x + 200 + condition.moved, y },
    },
    source: { webContents: source },
    measured: true,
  }
  const guard = {
    blockingReason: () => null,
    async hudAt(x: number, y: number) {
      assert.deepEqual([x, y], [520, 60])
      await next()

      return condition.top
    },
  }
  const core = {
    controller: { grant: () => ({ ...current }), snapshot: () => ({ state: 'idle' }) },
    active: () => owner,
    work: {
      activity: () => ({ step: null, needs: null, hold: false, missed: false, job: null }),
      onActivity: () => () => {},
      halt: () => outside.halt,
      onHaltChange(listener: () => void) {
        outside.changed = listener

        return () => {
          outside.changed = () => {}
        }
      },
    },
    ink: { subscribe: () => () => {} },
    hold,
    runtime: { guard },
  }
  const trusted = (sender: unknown) => ({
    url: sender === hud ? frame.url : chat.url,
    owner: () => owner,
  })
  const dispose = registerPanelHost(state as never, core as never, trusted as never, {
    away: () => condition.away,
    onShow: () => shows.push('show'),
    hearsStop: () => mic.hearsStop,
  })
  const handler = handlers.get(HOST_IPC)!
  const request = (value: unknown, sender = hud, senderFrame = sender.mainFrame) =>
    handler({ sender, senderFrame }, value)
  const paint = ({ id, check }: Hold) => ({ type: 'holdShown', id, check, x: 320, y: 60 })
  const begin = () =>
    hold.wait(
      grant,
      { kind: 'send', what: 'message', to: 'Bia', count: 1 },
      new AbortController().signal,
    )

  return {
    begin,
    grant,
    current,
    hold,
    source,
    hud,
    state,
    guard,
    condition,
    request,
    paint,
    sent,
    icon,
    shows,
    mic,
    outside,
    dispose,
  }
}

test('the bar hears of each change in whether the work outside stopped', async () => {
  const r = rig()

  for (const halt of ['stopping', 'unconfirmed', 'stopped']) {
    r.outside.halt = halt
    r.outside.changed()
    const [channel, value] = r.sent.at(-1)!

    assert.equal(channel, BAR_IPC)
    assert.equal((value as { halt: string }).halt, halt)
    assert.equal(((await r.request({ type: 'barState' })) as { halt: string }).halt, halt)
  }
  r.dispose()
  r.outside.changed()
  assert.equal(r.sent.length, 3, 'a closed panel hears no more')
})

test('the bar hears when "stop" said alone starts and ends being a way to pause', () => {
  const r = rig()
  const told = () => (r.sent.at(-1)![1] as { hearsStop: boolean }).hearsStop

  for (const hears of [false, true, false]) {
    r.mic.hearsStop = hears
    ;(r.state as { barMoved?: () => void }).barMoved!()
    assert.equal(told(), hears)
  }
  r.dispose()
})

test('the icon in the app hears how it goes, with no countdown, and only the app can ask to show the bar', async () => {
  const r = rig()
  const seen: Hold[] = []

  r.hold.subscribe((notice) => {
    if (notice) seen.push(notice)
  })
  try {
    const started = r.begin()

    await next()
    r.outside.changed()
    assert.equal((r.sent.at(-1)![1] as { ending: Hold }).ending.id, seen[0]!.id)
    assert.equal((r.icon.at(-1) as { ending: unknown }).ending, null)
    const asked = (await r.request({ type: 'barState' }, r.source)) as { ending: unknown }

    assert.equal(asked.ending, null)
    await r.request({ type: 'show' })
    await r.request({ type: 'show' }, r.source, { ...r.source.mainFrame })
    assert.deepEqual(r.shows, [], 'neither the bar itself nor a subframe')
    await r.request({ type: 'show' }, r.source)
    assert.deepEqual(r.shows, ['show'])
    assert.ok(r.hold.current(), 'showing the bar does not answer the countdown')
    await r.request({ type: 'holdCancel', id: seen[0]!.id })
    assert.equal(await started, 'cancelled')
  } finally {
    r.dispose()
  }
})

test('the bound HUD alone can report the button or cancel, not a subframe or the conversation', async () => {
  const r = rig()
  const seen: Hold[] = []

  r.hold.subscribe((notice) => {
    if (notice) seen.push(notice)
  })
  try {
    const started = r.begin()

    await next()
    const current = seen[0]!
    const stop = { type: 'holdCancel', id: current.id }

    await r.request(stop, r.source)
    await r.request(stop, r.hud, { ...r.hud.mainFrame })
    await r.request(r.paint(current), r.source)
    await r.request(r.paint(current), r.hud, { ...r.hud.mainFrame })
    assert.deepEqual(((await r.request({ type: 'barState' })) as { ending: Hold }).ending, current)
    const inFlight = r.request(r.paint(current))

    await r.request(stop)
    await inFlight
    assert.equal(await started, 'cancelled')
    assert.equal(r.hold.current(), null)
  } finally {
    r.dispose()
  }
})

test('a repeated frame can neither start another check nor cancel a later challenge', async () => {
  const r = rig()
  const checked = mock.method(r.guard, 'hudAt')
  const seen: Hold[] = []

  r.hold.subscribe((notice) => {
    if (!notice) return
    seen.push(notice)
    void r.request(r.paint(notice))
    void r.request(r.paint(seen[0]!))
    void r.request(r.paint(notice))
  })
  try {
    assert.deepEqual(await r.begin(), { grant: r.grant, lookAgain: false })
    assert.ok(seen.length >= 2)
    assert.equal(checked.mock.callCount(), seen.length)
  } finally {
    r.dispose()
  }
})

test('fresh paints require a responsive, measured and uncovered native button, including at the end', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  t.mock.method(performance, 'now', () => Date.now())
  for (const change of [
    'none',
    'hidden',
    'away',
    'covered',
    'moved',
    'loading',
    'pointing',
    'generation',
  ]) {
    const r = rig()
    const promises: Promise<unknown>[] = []
    let replies = 0

    r.hold.subscribe((notice) => {
      if (!notice) return
      promises.push(r.request(r.paint(notice)))
      if (++replies === 1) return
      if (change === 'hidden') r.condition.visible = false
      if (change === 'away') r.condition.away = true
      if (change === 'covered') r.condition.top = false
      if (change === 'moved') r.condition.moved = 20
      if (change === 'loading') r.state.measured = false
      if (change === 'pointing') r.condition.clickThrough = true
      if (change === 'generation') r.current.generation++
    })
    try {
      const started = r.begin()

      await next()
      await Promise.all(promises)
      t.mock.timers.tick(35)
      await Promise.all(promises)
      t.mock.timers.tick(600)
      assert.ok(replies >= 2)
      assert.deepEqual(
        await started,
        change === 'none' ? { grant: r.grant, lookAgain: false } : 'notice_unavailable',
        change,
      )
    } finally {
      r.dispose()
    }
  }
})
