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
    1000,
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
      if (channel === HOST_IPC) return 0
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
      shown: () => condition.visible,
      buttonAt: (x: number, y: number) =>
        condition.clickThrough ? null : { x: x + 200 + condition.moved, y },
    },
    source: { webContents: source },
    measured: true,
  }
  const guard = {
    giveBackX11() {},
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
  /** What the chat heard with its own microphone, once the button was let go. */
  const chatVoice = (update: object) =>
    handler({ sender: source, senderFrame: source.mainFrame }, update, grant.sessionId)
  const dictated = (text: string) => chatVoice({ type: 'transcript', text, send: true })
  /** The chat opened its microphone for the button. */
  const records = () => chatVoice({ type: 'phase', phase: 'recording' })
  const paint = ({ id, check }: Hold) => ({ type: 'holdShown', id, check, x: 320, y: 60 })
  const begin = () =>
    hold.wait(grant, { kind: 'send', what: 'message', to: 'Bia' }, new AbortController().signal)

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
    dictated,
    records,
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

test('a repeated frame starts no other check, and only a yes from the bar goes on', async () => {
  const r = rig()
  const checked = mock.method(r.guard, 'hudAt')
  const seen: Hold[] = []

  r.hold.subscribe((notice) => {
    if (notice) seen.push(notice)
  })
  try {
    const started = r.begin()

    await next()
    const yes = { type: 'holdYes', id: seen[0]!.id }

    await r.request(yes)
    assert.ok(r.hold.current(), 'a yes before it was seen is no yes')
    await Promise.all([1, 2, 3].map(() => r.request(r.paint(seen[0]!))))
    assert.equal(checked.mock.callCount(), 1)
    await r.request(yes, r.source)
    await r.request(yes, r.hud, { ...r.hud.mainFrame })
    assert.ok(r.hold.current(), 'neither the conversation nor a subframe answers')
    await r.request(yes)
    assert.deepEqual(await started, { grant: r.grant, lookAgain: false })
    assert.equal(seen.length, 1)
  } finally {
    r.dispose()
  }
})

test('a yes dictated to the chat counts only for the question in view when the button was pressed', async () => {
  const r = rig()

  r.hold.subscribe(() => {})
  try {
    await r.request({ type: 'startVoice' })
    await r.records()
    await r.request({ type: 'stopVoice' })
    const started = r.begin()

    await next()
    const first = r.hold.current()!

    await r.request(r.paint(first))
    r.sent.length = 0
    await r.dictated('sim')
    assert.equal(r.hold.current(), first)
    assert.deepEqual(r.sent, [[HOST_IPC, { type: 'notice', code: 'yes_unconfirmed' }]])
    await r.request({ type: 'startVoice' })
    await r.records()
    await r.request({ type: 'stopVoice' })
    await r.dictated('sim')
    assert.deepEqual(await started, { grant: r.grant, lookAgain: false })
    const refused = r.begin()

    await next()
    await r.dictated('não')
    assert.equal(await refused, 'cancelled')
  } finally {
    r.dispose()
  }
})

test('a written yes counts only for the question in view when the person began to write', async () => {
  const r = rig()
  const write = (text: string, about?: string) =>
    r.request({ type: 'send', text, ...(about && { about }) })

  r.hold.subscribe(() => {})
  try {
    const earlier = r.begin()

    await next()
    const first = r.hold.current()!

    await r.request(r.paint(first))
    await r.request({ type: 'holdCancel', id: first.id })
    assert.equal(await earlier, 'cancelled')
    const started = r.begin()

    await next()
    const now = r.hold.current()!

    await r.request(r.paint(now))
    for (const about of [first.id, undefined]) {
      r.sent.length = 0
      await write('sim', about)
      assert.equal(r.hold.current(), now)
      assert.deepEqual(r.sent, [[HOST_IPC, { type: 'notice', code: 'yes_unconfirmed' }]])
    }
    await write('sim', now.id)
    assert.deepEqual(await started, { grant: r.grant, lookAgain: false })
    const refused = r.begin()

    await next()
    await write('não', first.id)
    assert.equal(await refused, 'cancelled', 'a no counts always')
  } finally {
    r.dispose()
  }
})

test('what was said before, and only now turned into text, confirms no question that came after', async () => {
  for (const again of [['startVoice'], ['startVoice', 'stopVoice']]) {
    const r = rig()

    r.hold.subscribe(() => {})
    try {
      const earlier = r.begin()

      await next()
      await r.request(r.paint(r.hold.current()!))
      await r.request({ type: 'startVoice' })
      await r.records()
      await r.request({ type: 'stopVoice' })
      await r.request({ type: 'holdCancel', id: r.hold.current()!.id })
      assert.equal(await earlier, 'cancelled')
      const started = r.begin()

      await next()
      const now = r.hold.current()!

      await r.request(r.paint(now))
      // The button is down, or was only tapped, and the chat has not opened the microphone yet.
      for (const type of again) await r.request({ type })
      await r.dictated('ok')
      assert.equal(r.hold.current(), now, again.join())
      await r.records()
      await r.dictated('sim')
      assert.deepEqual(await started, { grant: r.grant, lookAgain: false })
    } finally {
      r.dispose()
    }
  }
})

test('a question that is hidden, covered or moved is never answered', async () => {
  for (const change of [
    'none',
    'visible',
    'away',
    'top',
    'measured',
    'clickThrough',
    'generation',
  ]) {
    const r = rig()

    if (change === 'visible') r.condition.visible = false
    if (change === 'away') r.condition.away = true
    if (change === 'top') r.condition.top = false
    if (change === 'measured') r.state.measured = false
    if (change === 'clickThrough') r.condition.clickThrough = true
    r.hold.subscribe((notice) => {
      if (!notice) return
      const painted = r.request(r.paint(notice))

      if (change === 'generation') r.current.generation++
      void painted.then(() => r.request({ type: 'holdYes', id: notice.id }))
    })
    try {
      assert.deepEqual(
        await r.begin(),
        change === 'none' ? { grant: r.grant, lookAgain: false } : 'notice_unavailable',
        change,
      )
    } finally {
      r.dispose()
    }
  }
})
