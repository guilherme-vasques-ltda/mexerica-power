// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { isBarUpdate } from './host-wire.ts'
import { desktopRequest } from './session-link.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeMac } from './fake-mac.ts'
import type { WorkReport } from './step-work.ts'

jumpClock()

const teamId = 'team'
const frame = {
  step: null,
  needs: null,
  hold: false,
  missed: false,
  notch: null,
  home: true,
  ending: null,
  halt: 'running',
  live: null,
  hearsStop: false,
}
const turn = 'turn'
const type = (label: string, text: string) => ({ action: 'type', role: 'AXTextField', label, text })
const send = { action: 'click', role: 'AXButton', label: 'Send form', what: 'form', ends: 'send' }
const form = [
  { action: 'open_url', url: 'https://lab.test/form' },
  type('Name', 'Ana'),
  type('Email', 'ana at lab'),
  send,
]
const SENT = ['form:Ana:ana at lab']
const until = async (ready: () => boolean) => {
  const end = performance.now() + 30_000

  while (!ready()) {
    assert.ok(performance.now() < end, 'waited too long')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}
const statuses = (report: WorkReport | null) => report?.steps.map(({ status }) => status)

/** A computer asked as the server asks it, where a pause takes the grant away as on the Mac. */
async function rig(holdMs = 5) {
  const mac = fakeMac()

  mac.actMs = 20
  mac.readMs = 20
  const session = await fakeSession(mac, { holdMs, bar: true })
  const { controller, owner, steps, work } = session
  let allowed = true
  const request = desktopRequest({
    runtime: { controller },
    binding: () => ({ ...owner, teamId }),
    current: () => allowed && controller.snapshot(owner)?.state !== 'paused_human',
    usable: () => allowed,
    steps,
    returned: (ms: number) => work.returned(ms),
    cloudConsent: () => false,
    browserAllowed: () => false,
  } as unknown as Parameters<typeof desktopRequest>[0])
  let count = 0
  const begin = (list: object[] = form) => {
    const id = `work-${String(++count)}`

    steps.start(controller.grant()!, turn, id, readWorkSteps(list)!)

    return id
  }
  const ask = async (id: string) =>
    (await request({ owner, teamId, op: 'steps-wait', work: id, turnId: turn })) as
      (WorkReport & { resumed?: true }) | null

  const off = () => {
    allowed = false
  }

  const stop = (at: number) => request({ owner, teamId, op: 'steps-stop', at })

  const status = () => request({ owner, teamId, op: 'status' })

  return { ...session, mac, begin, ask, off, stop, status, request }
}

/** Runs `then` once, the moment the step of this number is told as over. */
function after(steps: Awaited<ReturnType<typeof rig>>['steps'], over: number, then: () => void) {
  let done = false

  steps.subscribe((report) => {
    if (done || report.steps.length !== over) return
    done = true
    then()
  })

  return () => done
}

/** Runs `then` as soon as the first field gets its text: the step is still going out. */
function midTyping(mac: FakeMac, then: () => void) {
  let value: string | undefined
  let done = false

  Object.defineProperty(mac.windows.Safari!.controls[0]!, 'value', {
    get: () => value,
    set: (next: string) => {
      value = next
      if (done) return
      done = true
      then()
    },
  })

  return () => done
}

function countingReads(mac: FakeMac) {
  let reads = 0

  Object.defineProperty(mac.windows.Safari!, 'unreadable', {
    get: () => {
      reads++

      return false
    },
  })

  return () => reads
}

test('while paused a wait answers paused, with no screen and no reading', async () => {
  const { begin, ask, work, mac, hold } = await rig(400)
  const reads = countingReads(mac)
  const id = begin()

  await until(() => hold.current() !== null)
  work.pause()
  await new Promise((resolve) => setTimeout(resolve, 100))
  const before = reads()
  const answer = await ask(id)

  assert.equal(answer?.status, 'paused')
  assert.equal(answer?.screen, null)
  assert.deepEqual(statuses(answer), ['done', 'done', 'done'])
  assert.equal(reads(), before)
  assert.deepEqual(mac.sent, [])
})

test('a list cut by the pause answers paused, and only after Continue says what ran', async () => {
  const { begin, ask, work, mac } = await rig()
  const paused = midTyping(mac, () => work.pause())
  const id = begin()

  await until(paused)
  const during = await ask(id)

  assert.equal(during?.status, 'paused')
  assert.equal(during?.screen, null)
  assert.equal(await work.resume(), true)
  const report = await ask(id)

  assert.equal(report?.status, 'uncertain')
  assert.equal(report?.resumed, true)
  assert.deepEqual(statuses(report), ['done', 'uncertain'])
  assert.deepEqual(mac.sent, [])
})

test('a wait still open when the person continues gets the end of the work', async () => {
  const { begin, ask, work, mac, hold } = await rig(400)
  const id = begin()

  await until(() => hold.current() !== null)
  work.pause()
  const answer = ask(id)

  await new Promise((resolve) => setTimeout(resolve, 2000))
  assert.equal(await work.resume(), true)
  const report = await answer

  assert.equal(report?.status, 'done')
  assert.equal(report?.resumed, true)
  assert.deepEqual(mac.sent, SENT)
})

test('a pause longer than the wait, in the countdown, says paused and Continue counts again', async () => {
  const { begin, ask, work, mac, hold } = await rig(400)
  const id = begin()

  await until(() => hold.current() !== null)
  const first = hold.current()

  work.pause()
  assert.equal((await ask(id))?.status, 'paused')
  assert.equal((await ask(id))?.status, 'paused')
  assert.deepEqual(mac.sent, [])
  assert.equal(await work.resume(), true)
  await until(() => hold.current() !== null)
  assert.notDeepEqual(hold.current(), first)
  assert.deepEqual(mac.sent, [])
  assert.equal((await ask(id))?.status, 'done')
  assert.deepEqual(mac.sent, SENT)
})

test('a pause right after a field reads again after Continue and sends once', async () => {
  const { begin, ask, work, mac, steps } = await rig()
  const paused = after(steps, 2, () => work.pause())
  const id = begin()

  await until(paused)
  assert.equal(await work.resume(), true)
  const report = await ask(id)

  assert.deepEqual(statuses(report), ['done', 'done', 'done', 'done'])
  assert.deepEqual(mac.sent, SENT)
})

for (const [name, change] of [
  [
    'the window',
    (mac: FakeMac) => {
      mac.windows.Safari!.title = 'Another record'
    },
  ],
  [
    'what is around the fields',
    (mac: FakeMac) =>
      mac.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Another customer' }),
  ],
  [
    'the tab',
    (mac: FakeMac) => {
      mac.windows.Safari!.tab = '1:helper:2:2'
    },
  ],
] as const)
  test(`a pause right after a field still stops when ${name} changed meanwhile`, async () => {
    const { begin, ask, work, mac, steps } = await rig()

    mac.windows.Safari!.tab = '1:helper:1:1'
    const paused = after(steps, 2, () => work.pause())
    const id = begin()

    await until(paused)
    change(mac)
    assert.equal(await work.resume(), true)
    const report = await ask(id)

    assert.equal(report?.status, 'failed')
    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.equal(report?.steps.length, 3)
    assert.deepEqual(mac.sent, [])
  })

test('a second pause during the reading after Continue is waited out too', async () => {
  const { begin, ask, work, mac, steps } = await rig()
  const paused = after(steps, 2, () => work.pause())
  const id = begin()

  await until(paused)
  mac.readMs = 1000
  assert.equal(await work.resume(), true)
  await new Promise((resolve) => setTimeout(resolve, 200))
  work.pause()
  await new Promise((resolve) => setTimeout(resolve, 2000))
  assert.equal(await work.resume(), true)
  const report = await ask(id)

  assert.deepEqual(statuses(report), ['done', 'done', 'done', 'done'])
  assert.deepEqual(mac.sent, SENT)
})

test('a lost connection is not told as a pause of the person', async () => {
  const { begin, ask, work, controller, mac, steps } = await rig()
  const lost = after(steps, 2, () => controller.revokeOnDisconnect())
  const id = begin()

  await until(lost)
  await work.comeBack()
  const report = await ask(id)

  assert.equal(report?.status, 'done')
  assert.equal(report?.resumed, undefined)
  assert.deepEqual(mac.sent, SENT)
})

test('a field cut while being typed is on the bar as not confirmed', async () => {
  const { begin, work, mac, steps, controller } = await rig()
  const paused = midTyping(mac, () => work.pause())
  const id = begin()

  await until(paused)
  await steps.wait(id, 5000)
  assert.equal(await work.resume(), true)
  const job = steps.onBar(controller.grant()!.sessionId)

  assert.equal(job?.half, true)
  assert.equal(isBarUpdate({ ...frame, job }), true)
})

for (const [name, waiting] of [
  ['before the wait', false],
  ['while the wait is open', true],
] as const)
  test(`Skyberga turned off ${name} of a pause answers nothing`, async () => {
    const { begin, ask, work, hold, off } = await rig(400)
    const id = begin()

    await until(() => hold.current() !== null)
    work.pause()
    if (!waiting) off()
    const answer = ask(id)

    await new Promise((resolve) => setTimeout(resolve, 100))
    off()
    assert.equal(await answer, null)
  })

test('after Continue the rest runs and sends even when nobody asks again', async () => {
  const { begin, work, mac, hold } = await rig(400)

  begin()
  await until(() => hold.current() !== null)
  work.pause()
  await new Promise((resolve) => setTimeout(resolve, 60_000))
  assert.deepEqual(mac.sent, [])
  assert.equal(await work.resume(), true)
  await until(() => mac.sent.length > 0)
  assert.deepEqual(mac.sent, SENT)
})

for (const [over, field] of [
  [2, 'the first field'],
  [3, 'the last field'],
] as const)
  test(`another record opened in the same tab during a pause after ${field} is not sent`, async () => {
    const { begin, ask, work, mac, steps } = await rig()
    const window = mac.windows.Safari!

    window.tab = '100:0/helper:1:1'
    const paused = after(steps, over, () => work.pause())
    const id = begin()

    await until(paused)
    window.tab = '100:0/helper:1:2'
    window.controls[0]!.value = 'Zeca'
    assert.equal(await work.resume(), true)
    const report = await ask(id)

    assert.equal(report?.status, 'failed')
    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.deepEqual(mac.sent, [])
  })

test('another record opened in the same tab during a pause in the countdown is not sent', async () => {
  const { begin, ask, work, mac, hold } = await rig(400)
  const window = mac.windows.Safari!

  window.tab = '100:0/helper:1:1'
  const id = begin()

  await until(() => hold.current() !== null)
  work.pause()
  window.tab = '100:0/helper:1:2'
  window.controls[0]!.value = 'Zeca'
  assert.equal(await work.resume(), true)
  assert.equal((await ask(id))?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(mac.sent, [])
})

test('Esc in the countdown is told as cancelled at once, not as a pause', async () => {
  const { begin, ask, controller, mac, hold } = await rig(400)
  const id = begin()

  await until(() => hold.current() !== null)
  const { sessionId, generation } = controller.grant()!

  controller.handleGuardEvent({
    type: 'escape',
    sessionId,
    generation,
    timestamp: 1,
    source: 'eventTap',
  })
  const began = performance.now()
  const report = await ask(id)

  assert.ok(performance.now() - began < 1000)
  assert.equal(report?.status, 'cancelled')
  assert.deepEqual(statuses(report), ['done', 'done', 'done', 'cancelled'])
  assert.equal(report?.screen, null)
  assert.deepEqual(mac.sent, [])
})

test('work that ended before the pause is told as over, with no screen', async () => {
  const { begin, ask, work, mac, steps } = await rig()
  const id = begin()

  await steps.wait(id, 20_000)
  work.pause()
  const began = performance.now()
  const report = await ask(id)

  assert.ok(performance.now() - began < 1000)
  assert.equal(report?.status, 'done')
  assert.equal(report?.screen, null)
  assert.deepEqual(report?.left, [])
  assert.deepEqual(mac.sent, SENT)
})

test('status says the person holds a pause, and gives no grant to act on', async (t) => {
  const { controller, work, off, status } = await rig()

  assert.ok((await status()) && 'grant' in ((await status()) as object))
  work.pause()
  assert.deepEqual(await status(), { kind: 'busy_human', status: 409, mode: 'act' })
  t.mock.method(controller, 'snapshot', () => ({
    state: 'paused_human',
    pauseReason: 'secureInput',
  }))
  assert.equal(await status(), null)
  t.mock.restoreAll()
  off()
  assert.equal(await status(), null)
})

test('work a new message dropped while paused stays dropped after Continue', async () => {
  const { controller, steps, work, hold, mac, stop } = await rig(400)

  steps.start(controller.grant()!, turn, 'asked-before', readWorkSteps(form)!, 10)
  await until(() => hold.current() !== null)
  work.pause()
  await stop(20)
  assert.equal(await work.resume(), true)
  await new Promise((resolve) => setTimeout(resolve, 5000))

  assert.deepEqual(mac.sent, [])
})

test('work is told to no other conversation or person, on pause or after it', async () => {
  const { begin, ask, work, steps, hold, owner, request } = await rig(400)
  const id = begin()
  const others = [{ conversationId: 'another' }, { userId: 'another' }]
  const asOther = async () => {
    for (const other of others)
      assert.equal(
        await request({
          owner: { ...owner, ...other },
          teamId,
          op: 'steps-wait',
          work: id,
          turnId: turn,
        }),
        null,
      )
  }

  await until(() => hold.current() !== null)
  work.pause()
  await asOther()
  assert.equal((await ask(id))?.status, 'paused')
  assert.equal(await work.resume(), true)
  await steps.wait(id, 20_000)
  await asOther()
})
