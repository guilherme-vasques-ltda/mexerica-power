// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeMac } from './fake-mac.ts'
import type { Hold } from './hold.ts'
import type { WorkReport } from './step-work.ts'

const site = { action: 'open_url', url: 'https://lab.test/form' }
const type = (label: string, text: string) => ({ action: 'type', role: 'AXTextField', label, text })
const click = (label: string, extra = {}) => ({
  action: 'click',
  role: 'AXButton',
  label,
  ...extra,
})
const form = [site, type('Name', 'Ana'), type('Email', 'ana at lab'), click('Send form')]
const chat = [
  { action: 'open_app', app: 'Messenger' },
  type('Message', 'Form sent'),
  click('Deliver', { ends: 'send' }),
]
const note = [
  { action: 'open_app', app: 'Notes' },
  { action: 'type', role: 'AXTextArea', text: 'Done today' },
]
const statuses = (report: WorkReport | null) => report?.steps.map(({ status }) => status)
const until = async (ready: () => boolean) => {
  const end = performance.now() + 5000

  while (!ready()) {
    assert.ok(performance.now() < end, 'waited too long')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function rig(change: (mac: FakeMac) => void = () => {}, holdMs = 5) {
  const mac = fakeMac()

  change(mac)
  const session = await fakeSession(mac, { holdMs })
  let count = 0
  const begin = (steps: object[], turn = 'turn') => {
    const id = 'work-' + String(++count)
    const parsed = readWorkSteps(steps)

    assert.ok(parsed)

    return { id, report: session.steps.start(session.controller.grant()!, turn, id, parsed) }
  }

  return {
    ...session,
    mac,
    begin,
    all: async (steps: object[], turn?: string) =>
      session.steps.wait(begin(steps, turn).id, 20_000),
  }
}

test('one request crosses a site, an app and a note from an empty desk', async () => {
  const { all, mac } = await rig()
  const report = await all([...form, ...chat, ...note])

  assert.equal(report?.status, 'done')
  assert.deepEqual(statuses(report), Array(9).fill('done'))
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab', 'message:Form sent'])
  assert.equal(mac.windows.Notes?.controls[0]?.value, 'Done today')
  assert.equal(report?.screen?.app, 'Notes')
})

test('a list in a note, a message left written and a page that scrolls until told to stop', async () => {
  let page = 0
  const { begin, all, steps, work, mac } = await rig((mac) => {
    mac.windows.Safari!.key = () => {
      mac.windows.Safari!.title = 'Part ' + 'i'.repeat(++page)
    }
  })
  const list = 'Shopping list\nBrioches\nButter\nOranges\nCandles'
  const written = await all([
    { action: 'open_app', app: 'Notes' },
    { action: 'type', role: 'AXTextArea', text: list },
    { action: 'open_app', app: 'Messenger' },
    type('Message', 'I will be there in 10 minutes.'),
  ])

  assert.equal(written?.status, 'done')
  assert.equal(mac.windows.Notes?.controls[0]?.value, list)
  assert.equal(mac.windows.Messenger?.controls[0]?.value, 'I will be there in 10 minutes.')
  assert.deepEqual(mac.sent, [])
  const { id } = begin([site, { action: 'window_scroll', direction: 'down', until_stopped: true }])

  await until(() => page === 2)
  work.pause()
  await steps.wait(id, 400)
  assert.equal(page, 2)
  assert.equal(await work.resume(), true)
  await until(() => page === 4)
  work.stop()
  assert.equal((await steps.wait(id, 5000))?.status, 'stopped')
})

test('a control that shows up late is waited for', async () => {
  const { all, mac } = await rig((mac) => {
    const { controls } = mac.windows.Safari!

    mac.windows.Safari!.controls = []
    setTimeout(() => mac.windows.Safari!.controls.push(...controls), 700)
  })

  assert.equal((await all(form))?.status, 'done')
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
})

test('a pause keeps what is left, and Continue goes on from the same step', async () => {
  const { begin, steps, work, mac } = await rig((mac) => {
    mac.actMs = 20
  })
  const { id } = begin([...form, ...chat, ...note])

  await until(() => mac.sent.length === 1)
  work.pause()
  // An app already asked to open still comes up. Nothing after it does.
  assert.equal((await steps.wait(id, 60))?.status, 'paused')
  const acted = mac.acted.length

  assert.equal((await steps.wait(id, 60))?.status, 'paused')
  assert.equal(mac.acted.length, acted)
  assert.equal(await work.resume(), true)
  const report = await steps.wait(id, 20_000)

  assert.equal(report?.status, 'done')
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab', 'message:Form sent'])
  assert.equal(mac.windows.Notes?.controls[0]?.value, 'Done today')
})

test('several sends share one countdown that says how many, and cancelling sends none', async () => {
  const { begin, steps, hold, mac } = await rig(undefined, 150)
  const seen: (Hold | null)[] = []

  hold.subscribe((value) => {
    seen.push(value)
    // The bar takes a moment to draw it.
    if (value && seen.length === 1) setTimeout(() => hold.shown(value.endsAt), 100)
  })
  const twice = [...chat, type('Message', 'And the note'), click('Deliver', { ends: 'send' })]

  assert.equal((await steps.wait(begin(twice).id, 20_000))?.status, 'done')
  assert.deepEqual(
    seen.map((value) => value && [value.kind, value.count, value.what, value.to]),
    [['send', 2, 'other', 'Messenger'], ['send', 2, 'other', 'Messenger'], null],
  )
  assert.ok(seen[1]!.endsAt - seen[0]!.endsAt >= 90, 'the time ran before it was on the screen')
  assert.equal(mac.sent.length, 2)
  const { id } = begin(twice, 'next')

  await until(() => hold.current() !== null)
  await new Promise((resolve) => setTimeout(resolve, 200))
  assert.equal(mac.sent.length, 2, 'nothing goes while nobody saw the countdown')
  hold.cancel()
  assert.equal((await steps.wait(id, 20_000))?.status, 'cancelled')
  assert.equal(mac.sent.length, 2)
})

test('pausing during the countdown holds the send, Continue counts again and Esc cancels', async () => {
  const { begin, steps, hold, work, controller, mac } = await rig(undefined, 120)
  const { id } = begin(chat)

  await until(() => hold.current() !== null)
  const first = hold.current()!.endsAt

  work.pause()
  assert.equal(hold.current(), null)
  await new Promise((resolve) => setTimeout(resolve, 200))
  assert.deepEqual(mac.sent, [])
  assert.equal(await work.resume(), true)
  await until(() => hold.current() !== null)
  assert.ok(hold.current()!.endsAt > first)
  assert.equal((await steps.wait(id, 20_000))?.status, 'done')
  assert.deepEqual(mac.sent, ['message:Form sent'])

  const again = begin(chat, 'next')

  await until(() => hold.current() !== null)
  const { sessionId, generation } = controller.grant()!

  controller.handleGuardEvent({
    type: 'escape',
    sessionId,
    generation,
    timestamp: 1,
    source: 'eventTap',
  })
  assert.equal((await steps.wait(again.id, 20_000))?.status, 'cancelled')
  assert.equal(mac.sent.length, 1)
})

test('a send nobody could confirm is never sent again in the same request', async () => {
  const { all, mac } = await rig((mac) => {
    mac.windows.Messenger!.controls[1]!.press = (current) => {
      current.sent.push('message')
    }
  })
  const first = await all(chat)

  assert.equal(first?.status, 'uncertain')
  assert.equal(first?.steps.at(-1)?.status, 'uncertain')
  const second = await all(chat)

  assert.equal(second?.status, 'uncertain')
  assert.equal(second?.steps.at(-1)?.reason, 'already_handled')
  assert.deepEqual(mac.sent, ['message'])
  assert.equal((await all(chat, 'the person asked again'))?.status, 'uncertain')
  assert.equal(mac.sent.length, 2)
})

test('text nobody could confirm is not sent', async () => {
  const { all, mac } = await rig((mac) => {
    mac.silent = 1
  })
  const report = await all(chat)

  assert.equal(report?.status, 'uncertain')
  assert.deepEqual(statuses(report), ['done', 'unconfirmed', 'failed'])
  assert.deepEqual(mac.sent, [])
})

test('writing without being asked to send leaves the text there', async () => {
  const { all, mac } = await rig()

  assert.equal((await all(chat.slice(0, 2)))?.status, 'done')
  assert.deepEqual(mac.sent, [])
  assert.equal(mac.windows.Messenger?.controls[0]?.value, 'Form sent')
})

test('scrolling goes on until the person pauses, continues after it and ends with the page', async () => {
  let page = 0
  const { begin, steps, work } = await rig((mac) => {
    mac.windows.Safari!.key = () => {
      if (page < 4) mac.windows.Safari!.title = 'Part ' + 'i'.repeat(++page)
    }
  })
  const { id } = begin([site, { action: 'window_scroll', direction: 'down', until_stopped: true }])

  await until(() => page === 2)
  work.pause()
  const report = await steps.wait(id, 500)

  assert.equal(report?.status, 'paused')
  assert.equal(page, 2)
  assert.equal(await work.resume(), true)
  assert.equal((await steps.wait(id, 20_000))?.status, 'done')
  assert.equal(page, 4)
})

test('stopping the Bot, or writing to it, drops what is left before it is sent', async () => {
  const { begin, all, steps, hold, mac } = await rig(() => {}, 5000)
  const { id } = begin(chat)

  await until(() => hold.current() !== null)
  steps.drop()
  const report = await steps.wait(id, 5000)

  assert.equal(report?.status, 'stopped')
  assert.deepEqual(statuses(report), ['done', 'done'])
  assert.equal(hold.current(), null)
  assert.deepEqual(mac.sent, [])
  // The session goes on, so the Bot can do what the person asks now.
  assert.equal((await all(note))?.status, 'done')
})

test('a new request takes the place of the one in progress, and a repeated one runs once', async () => {
  const { begin, steps, controller, mac } = await rig(undefined, 5000)
  const { id } = begin(chat)

  await until(() => mac.acted.length === 2)
  assert.equal(begin(note).report, null)
  const next = begin(note, 'next')

  assert.equal((await steps.wait(next.id, 20_000))?.status, 'done')
  assert.equal(await steps.wait(id, 10), null)
  assert.deepEqual(mac.sent, [])
  const acted = mac.acted.length

  steps.start(controller.grant()!, 'next', next.id, readWorkSteps(note)!)
  await steps.wait(next.id, 20_000)
  assert.equal(mac.acted.length, acted)
})

test('a list with one malformed step runs nothing, and a button that sends is known by its name', () => {
  assert.equal(readWorkSteps([site, { action: 'click', role: 'AXButton' }]), null)
  assert.equal(readWorkSteps([{ ...site, until_stopped: true }]), null)
  assert.equal(readWorkSteps(Array(21).fill(site)), null)
  assert.deepEqual(readWorkSteps([]), [])
  const kinds = ['Send', 'Enviar', 'Delete', "Don't send", 'Save'].map(
    (label) => readWorkSteps([click(label)])?.[0]?.ends,
  )

  assert.deepEqual(kinds, ['send', 'send', 'delete', null, null])
})

/** Answers as the model would: it only knows the request and what each answer brings back. */
function pretendBot(answer: WorkReport | null, done: number): object[] | null {
  if (done === 0)
    return [
      site,
      type('Name', 'Ana'),
      type('Email', 'ana at lab'),
      click('Send form', { ends: 'send', what: 'form', to: 'lab.test' }),
    ]
  const receipt = answer?.screen?.controls
    .map(({ label }) => /Receipt (\S+)/.exec(label)?.[1])
    .find(Boolean)

  return done === 1 && receipt
    ? [
        { action: 'open_app', app: 'Messenger' },
        type('Message', 'Your receipt is ' + receipt),
        click('Deliver', { ends: 'send', what: 'message', to: 'Bia' }),
        { action: 'open_app', app: 'Notes' },
        {
          action: 'type',
          role: 'AXTextArea',
          text: 'Receipt ' + receipt,
          what: 'note',
          to: 'Notes',
        },
      ]
    : null
}

test('the number a site makes reaches a message and a note once, through a pause and another window', async () => {
  const receipt = 'R-' + String(Math.floor(Math.random() * 90_000) + 10_000)
  const { begin, steps, work, mac } = await rig((mac) => {
    const { controls } = mac.windows.Safari!
    const { press } = controls[2]!

    controls[2]!.press = (current) => {
      press!(current)
      controls.push({ role: 'AXStaticText', label: 'Receipt ' + receipt })
    }
    mac.actMs = 10
  })
  const told: WorkReport[] = []

  steps.subscribe((report) => told.push(report))
  const first = await steps.wait(begin(pretendBot(null, 0)!).id, 20_000)

  assert.equal(first?.status, 'done')
  const next = pretendBot(first, 1)

  assert.ok(next, 'the receipt did not reach the Bot')
  const { id } = begin(next)

  await until(() => mac.windows.Messenger?.controls[0]?.value?.includes(receipt) === true)
  work.pause()
  await steps.wait(id, 50)
  assert.equal(steps.current()?.status, 'paused')
  // The person looks at something else meanwhile.
  mac.front = 'Safari'
  await steps.wait(id, 50)
  const sentWhilePaused = mac.sent.length

  assert.equal(await work.resume(), true)
  const last = await steps.wait(id, 20_000)

  assert.equal(sentWhilePaused, 1)
  assert.equal(last?.status, 'done', JSON.stringify(last))
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab', 'message:Your receipt is ' + receipt])
  assert.equal(mac.windows.Notes?.controls[0]?.value, 'Receipt ' + receipt)
  assert.deepEqual(last?.marks, [
    { index: 2, ends: 'send', what: 'message', to: 'Bia' },
    { index: 4, ends: null, what: 'note', to: 'Notes' },
  ])
  assert.ok(told.some(({ status }) => status === 'paused'))
  assert.equal(told.at(-1)?.status, 'done')
})

test('text never lands in the window the person moved to, even with no pause', async () => {
  const { all, mac } = await rig((mac) => {
    mac.windows.Diary = {
      ...mac.windows.Notes!,
      pid: 40,
      id: 400,
      app: 'Diary',
      bundle: 'test.diary',
      title: 'Diary',
      controls: [{ role: 'AXTextArea' }],
    }
    mac.actMs = 40
  })
  const work = all([
    { action: 'open_app', app: 'Notes' },
    { action: 'type', role: 'AXTextArea', text: 'First' },
    { action: 'type', role: 'AXTextArea', text: 'Second' },
  ])

  await until(() => mac.windows.Notes?.controls[0]?.value === 'First')
  mac.front = 'Diary'
  assert.equal((await work)?.status, 'done')
  assert.equal(mac.windows.Diary?.controls[0]?.value, undefined)
  assert.equal(mac.windows.Notes?.controls[0]?.value, 'Second')
})
