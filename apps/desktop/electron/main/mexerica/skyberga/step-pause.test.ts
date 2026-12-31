// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { isBarUpdate } from './host-wire.ts'
import { desktopRequest } from './session-link.ts'
import { textFingerprint } from './step-draft.ts'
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
async function rig(holdMs = 5, change: (mac: FakeMac) => void = () => {}) {
  const mac = fakeMac()

  mac.actMs = 20
  mac.readMs = 20
  change(mac)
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

/**
 * Runs `then` as soon as the first field gets its text: the step is still going out. `keeps` is what
 * of that text the field is left with.
 */
function midTyping(mac: FakeMac, then: () => void, keeps = (text: string) => text) {
  let value: string | undefined
  let done = false

  Object.defineProperty(mac.windows.Safari!.controls[0]!, 'value', {
    get: () => value,
    set: (next: string) => {
      value = done ? next : keeps(next)
      if (done) return
      done = true
      then()
    },
  })

  return () => done
}

/** Fields read back as what they hold now, as the helper of a computer does. */
function reading(mac: FakeMac) {
  mac.checkDraft = ({ bounds, text }) =>
    textFingerprint(mac.windows.Safari!.controls[(bounds.y - 10) / 30]!.value ?? '') === text
}

const half = (text: string) => text.slice(0, 1)
const typedName = (mac: FakeMac) =>
  mac.acted.filter((one) => one === 'Safari:type_text:Name').length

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

for (const [left, keeps, status, ran, sent] of [
  ['the whole text goes on', undefined, 'done', ['done', 'done', 'done', 'done'], SENT],
  ['half the text is in doubt', half, 'uncertain', ['done', 'uncertain'], []],
  [
    'text that was there before is in doubt',
    (text: string) => 'old ' + text,
    'uncertain',
    ['done', 'uncertain'],
    [],
  ],
] as const)
  test('a field cut by the pause and left with ' + left + ', typed once', async () => {
    const { begin, ask, work, mac } = await rig()

    reading(mac)
    const paused = midTyping(mac, () => work.pause(), keeps)
    const id = begin()

    await until(paused)
    const during = await ask(id)

    assert.equal(during?.status, 'paused')
    assert.equal(during?.screen, null)
    assert.equal(await work.resume(), true)
    const report = await ask(id)

    assert.equal(report?.status, status)
    assert.equal(report?.resumed, true)
    assert.deepEqual(statuses(report), ran)
    assert.equal(typedName(mac), 1)
    assert.deepEqual(mac.sent, sent)
  })

for (const [name, change] of [
  [
    'the field was changed',
    (mac: FakeMac) => {
      mac.windows.Safari!.controls[0]!.value = 'Zeca'
    },
  ],
  [
    'another window is open',
    (mac: FakeMac) => {
      mac.windows.Safari!.title = 'Another record'
    },
  ],
  [
    'another record is in the same tab',
    (mac: FakeMac) => {
      mac.windows.Safari!.tab = '100:0/helper:1:2'
    },
  ],
  [
    'another site answers in the same window',
    (mac: FakeMac) => {
      mac.windows.Safari!.site = 'https://other.test'
    },
  ],
] as const)
  test(`a cut field stays in doubt when ${name} during the pause`, async () => {
    const { begin, ask, work, mac } = await rig()

    mac.windows.Safari!.tab = '100:0/helper:1:1'
    reading(mac)
    const paused = midTyping(mac, () => work.pause())
    const id = begin()

    await until(paused)
    await ask(id)
    change(mac)
    assert.equal(await work.resume(), true)
    const report = await ask(id)

    assert.equal(report?.status, 'uncertain')
    assert.deepEqual(statuses(report), ['done', 'uncertain'])
    assert.deepEqual(mac.sent, [])
  })

test('a second pause while the cut field is read back still ends in one send', async () => {
  const { begin, ask, work, mac } = await rig()

  reading(mac)
  const paused = midTyping(mac, () => work.pause())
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
  assert.equal(typedName(mac), 1)
  assert.deepEqual(mac.sent, SENT)
})

test('a field cut by a lost connection stays in doubt', async () => {
  const { begin, ask, work, controller, mac } = await rig()

  reading(mac)
  const lost = midTyping(mac, () => controller.revokeOnDisconnect())
  const id = begin()

  await until(lost)
  await work.comeBack()
  const report = await ask(id)

  assert.equal(report?.status, 'uncertain')
  assert.deepEqual(statuses(report), ['done', 'uncertain'])
  assert.deepEqual(mac.sent, [])
})

for (const cut of ['a lost connection', 'a pause'] as const)
  test(`an address whose wait ${cut} cut is looked for again, and never opened twice`, async () => {
    let opens = 0
    const { begin, ask, work, controller, mac } = await rig(5, (mac) => {
      const { site } = mac.windows.Safari!

      mac.browserClosed = true
      delete mac.windows.Safari!.site
      mac.opened = () => {
        opens++
        setTimeout(() => {
          if (cut === 'a pause') work.pause()
          else controller.revokeOnDisconnect()
        }, 3000)
        setTimeout(() => {
          mac.windows.Safari!.site = site
        }, 12_000)
      }
    })
    const id = begin()

    await until(() => work.paused())
    if (cut === 'a pause') assert.equal(await work.resume(), true)
    else await work.comeBack()
    const report = await ask(id)

    assert.deepEqual(statuses(report), ['done', 'done', 'done', 'done'])
    assert.equal(opens, 1)
    assert.deepEqual(mac.sent, SENT)
  })

const changed = (mac: FakeMac) => {
  mac.windows.Safari!.controls[0]!.value = 'Zeca'
}

for (const [name, over] of [
  ['the first field', 2],
  ['the last field', 3],
] as const)
  test(`a field changed during a pause after ${name} keeps the send back`, async () => {
    const { begin, ask, work, mac, steps } = await rig()

    reading(mac)
    const paused = after(steps, over, () => work.pause())
    const id = begin()

    await until(paused)
    changed(mac)
    assert.equal(await work.resume(), true)
    const report = await ask(id)

    assert.equal(report?.status, 'failed')
    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.equal(report?.fieldsBeforePause, true)
    assert.deepEqual(mac.sent, [])
  })

test('a field changed during a pause in the countdown keeps the send back', async () => {
  const { begin, ask, work, mac, hold } = await rig(400)

  reading(mac)
  const id = begin()

  await until(() => hold.current() !== null)
  work.pause()
  changed(mac)
  assert.equal(await work.resume(), true)
  const report = await ask(id)

  assert.equal(report?.fieldsBeforePause, true)
  assert.deepEqual(mac.sent, [])
})

test('a field that cannot be read back after a pause keeps the send back', async () => {
  const { begin, ask, work, mac, steps } = await rig()

  mac.checkDraft = ({ bounds }) => bounds.y !== 40
  const paused = after(steps, 3, () => work.pause())
  const id = begin()

  await until(paused)
  assert.equal(await work.resume(), true)
  const report = await ask(id)

  assert.equal(report?.fieldsBeforePause, true)
  assert.deepEqual(mac.sent, [])
})

const mail = (mark: object) => [
  { action: 'open_app', app: 'Messenger' },
  type('To', 'bia at lab'),
  type('Message', 'Draft'),
  { action: 'click', role: 'AXButton', label: 'Deliver', ends: 'send', ...mark },
]

/** A mail window where the address typed for who it goes to turns into a tag with their name. */
async function mailRig() {
  const made = await rig(400, (mac) => {
    const { controls } = mac.windows.Messenger!
    let address: string | undefined

    controls.push({ role: 'AXTextField', label: 'To' })
    Object.defineProperty(controls.at(-1)!, 'value', {
      get: () => address,
      set: (next: string) => {
        address = next && 'Bia'
      },
    })
  })
  const window = made.mac.windows.Messenger!
  const field = (label: string) => window.controls.find((one) => one.label === label)!

  made.mac.checkDraft = ({ text }) => textFingerprint(field('Message').value ?? '') === text

  return { ...made, field }
}

for (const [how, mark] of [
  ['who it is for', { to: 'Bia' }],
  ['what it is and who for', { to: 'Bia', what: 'message' }],
] as const)
  test(`a mail that says ${how} goes out once after a pause in the countdown`, async () => {
    const { begin, ask, work, mac, hold } = await mailRig()
    const id = begin(mail(mark))

    await until(() => hold.current() !== null)
    const first = hold.current()

    work.pause()
    assert.equal(await work.resume(), true)
    await until(() => hold.current() !== null)
    assert.notDeepEqual(hold.current(), first)
    const report = await ask(id)

    assert.equal(report?.status, 'done', JSON.stringify(report))
    assert.deepEqual(mac.sent, ['message:Draft'])
  })

test('a mail draft changed during a pause in the countdown is not sent', async () => {
  const { begin, ask, work, mac, hold, field } = await mailRig()
  const id = begin(mail({ to: 'Bia' }))

  await until(() => hold.current() !== null)
  work.pause()
  field('Message').value = 'Something else'
  assert.equal(await work.resume(), true)

  assert.equal((await ask(id))?.status, 'failed')
  assert.deepEqual(mac.sent, [])
})

/** A field with a mask, as for a phone or a tax number: it rewrites itself once it is left. */
function masked(mac: FakeMac) {
  const [name, email] = mac.windows.Safari!.controls
  let value: string | undefined

  Object.defineProperty(name!, 'value', {
    get: () => value,
    set: (next: string) => {
      value = next
    },
  })
  Object.defineProperty(email!, 'value', {
    get: () => 'ana at lab',
    set: () => {
      value = '(' + value + ')'
    },
  })
  reading(mac)
}

for (const [when, pause, status, held] of [
  ['with no pause goes out', false, 'done', undefined],
  ['after a pause is left for the person to send', true, 'failed', true],
] as const)
  test(`a form with a field that a mask rewrote ${when}`, async () => {
    const { begin, ask, work, mac, steps } = await rig()

    masked(mac)
    const paused = pause ? after(steps, 3, () => work.pause()) : () => true
    const id = begin()

    if (pause) {
      await until(paused)
      assert.equal(await work.resume(), true)
    }
    const report = await ask(id)

    assert.equal(report?.status, status)
    assert.equal(report?.fieldsBeforePause, held)
    assert.equal(mac.sent.length, pause ? 0 : 1)
  })

const straight = [type('Name', 'Ana'), type('Email', 'ana at lab'), send]

/** Lists that write on the page in front, with nothing opened or looked at before in their turn. */
const unopened = [
  ['typing', straight],
  ['a click', [{ action: 'click', role: 'AXButton', label: 'Start' }, ...straight]],
] as const

async function onForm(holdMs = 400, looked?: string) {
  const made = await rig(holdMs, (mac) => {
    mac.front = 'Safari'
    mac.windows.Safari!.controls.push({ role: 'AXButton', label: 'Start', press: () => {} })
  })

  if (looked) {
    made.steps.start(made.controller.grant()!, looked, 'look', [])
    await made.steps.wait('look', 20_000)
  }
  reading(made.mac)

  return made
}

const pauses = {
  'in a field': (made: Awaited<ReturnType<typeof rig>>) =>
    midTyping(made.mac, () => made.work.pause()),
  'between fields': (made: Awaited<ReturnType<typeof rig>>, list: readonly object[]) =>
    after(made.steps, list.length - 2, () => made.work.pause()),
  'in the countdown': (made: Awaited<ReturnType<typeof rig>>) => () => {
    if (!made.hold.current()) return false
    made.work.pause()

    return true
  },
}

for (const [start, list, looked] of [
  ...unopened.map(([name, steps]) => [name, steps, undefined] as const),
  ['typing, looked at in another turn', straight, 'earlier'],
] as const)
  for (const [where, arm] of Object.entries(pauses))
    test(`a list that starts with ${start} is sent once after a pause ${where}`, async () => {
      const made = await onForm(400, looked)
      const paused = arm(made, list)
      const id = made.begin([...list])

      await until(paused)
      assert.equal(await made.work.resume(), true)
      const report = await made.ask(id)

      assert.equal(report?.status, 'done', JSON.stringify(report))
      assert.deepEqual(made.mac.sent, SENT)
    })

for (const [what, change] of [
  ['a field', changed],
  [
    'the site',
    (mac: FakeMac) => {
      mac.windows.Safari!.site = 'https://other.test'
    },
  ],
] as const)
  test(`a list that starts typing keeps the send back when ${what} changed in a pause`, async () => {
    const { begin, ask, work, mac, steps } = await onForm()
    const paused = after(steps, 2, () => work.pause())
    const id = begin(straight)

    await until(paused)
    change(mac)
    assert.equal(await work.resume(), true)

    assert.equal((await ask(id))?.status, 'failed')
    assert.deepEqual(mac.sent, [])
  })

for (const [when, over] of [
  ['before it is typed again', 2],
  ['after it is typed again', 3],
] as const)
  test(`a field typed twice is read as last typed, with a pause ${when}`, async () => {
    const { begin, ask, work, mac, steps } = await rig()

    reading(mac)
    const paused = after(steps, over, () => work.pause())
    const id = begin([form[0]!, type('Name', 'Bob'), form[1]!, form[2]!, send])

    await until(paused)
    assert.equal(await work.resume(), true)
    const report = await ask(id)

    assert.equal(report?.status, 'done', JSON.stringify(report))
    assert.deepEqual(mac.sent, SENT)
  })

test('a pause asked while the connection is already down keeps a changed field back', async () => {
  const { begin, ask, work, mac, steps, controller } = await rig()

  reading(mac)
  const paused = after(steps, 3, () => {
    controller.revokeOnDisconnect()
    work.pause()
  })
  const id = begin()

  await until(paused)
  changed(mac)
  assert.equal(await work.resume(), true)
  const report = await ask(id)

  assert.equal(report?.fieldsBeforePause, true)
  assert.deepEqual(mac.sent, [])
})

test('a pause while the fields are read before the send is waited out', async () => {
  const { begin, ask, work, mac, steps } = await rig()

  reading(mac)
  const asItIs = mac.checkDraft!
  let cut = false

  mac.checkDraft = (draft) => {
    if (cut) return asItIs(draft)
    cut = true
    work.pause()

    return false
  }
  const paused = after(steps, 3, () => work.pause())
  const id = begin()

  await until(paused)
  assert.equal(await work.resume(), true)
  await until(() => cut)
  await new Promise((resolve) => setTimeout(resolve, 2000))
  const during = await ask(id)

  assert.equal(during?.status, 'paused')
  assert.equal(during?.fieldsBeforePause, undefined)
  assert.equal(await work.resume(), true)
  const report = await ask(id)

  assert.equal(report?.status, 'done')
  assert.equal(report?.fieldsBeforePause, undefined)
  assert.deepEqual(mac.sent, SENT)
})

test('a field of an earlier page of a form cannot be read, so a pause keeps the send back', async () => {
  const { begin, ask, work, mac, steps } = await rig()
  const window = mac.windows.Safari!
  const next = { role: 'AXButton', label: 'Next' }

  window.controls.splice(1, 0, {
    ...next,
    press: () => {
      window.controls.splice(0, 2)
    },
  })
  reading(mac)
  const paused = after(steps, 4, () => work.pause())
  const id = begin([form[0]!, form[1]!, { action: 'click', ...next }, form[2]!, send])

  await until(paused)
  assert.equal(await work.resume(), true)
  const report = await ask(id)

  assert.equal(report?.fieldsBeforePause, true)
  assert.deepEqual(mac.sent, [])
})

for (const [name, list] of [
  ['a field typed again', [form[0]!, type('Name', 'Bia'), form[1]!, form[2]!, send]],
  ['a search box', [form[0]!, type('Search', 'forms'), form[1]!, form[2]!, send]],
] as const)
  test(`after a pause, a form with ${name} is sent once`, async () => {
    const { begin, ask, work, mac, steps } = await rig()

    mac.windows.Safari!.controls.push({ role: 'AXTextField', label: 'Search' })
    reading(mac)
    const paused = after(steps, list.length - 1, () => work.pause())
    const id = begin([...list])

    await until(paused)
    if (name === 'a search box') mac.windows.Safari!.controls.at(-1)!.value = 'other'
    assert.equal(await work.resume(), true)

    assert.equal((await ask(id))?.status, 'done')
    assert.equal(mac.sent.length, 1)
  })

for (const [what, change, status, sent] of [
  ['the form as typed goes out', () => {}, 'done', SENT],
  ['a changed field keeps the send back', changed, 'failed', []],
] as const)
  test(`with a delete between a pause and the send, ${what}`, async () => {
    const { begin, ask, work, mac, steps } = await rig()
    const { controls } = mac.windows.Safari!

    controls.push(
      {
        role: 'AXButton',
        label: 'Delete file',
        press: () => {
          controls.pop()
        },
      },
      { role: 'AXStaticText', label: 'file.pdf' },
    )
    reading(mac)
    const paused = after(steps, 3, () => work.pause())
    const remove = { action: 'click', role: 'AXButton', label: 'Delete file', ends: 'delete' }
    const id = begin([form[0]!, form[1]!, form[2]!, remove, send])

    await until(paused)
    change(mac)
    assert.equal(await work.resume(), true)
    const report = await ask(id)

    assert.equal(report?.status, status, JSON.stringify(report))
    assert.deepEqual(mac.sent, sent)
  })

test('with no pause, no field is read back before the send', async () => {
  const { begin, ask, mac } = await rig()
  let reads = 0

  mac.checkDraft = () => {
    reads++

    return false
  }
  const id = begin()

  assert.equal((await ask(id))?.status, 'done')
  assert.equal(reads, 0)
  assert.deepEqual(mac.sent, SENT)
})

test('where no field can be read back, a form is sent after a pause as before', async () => {
  const { begin, ask, work, mac, steps } = await rig(5, (made) => {
    made.readsNoFields = true
  })
  const paused = after(steps, 3, () => work.pause())
  const id = begin()

  await until(paused)
  assert.equal(await work.resume(), true)
  assert.equal((await ask(id))?.status, 'done')
  assert.deepEqual(mac.sent, SENT)
})

test('where no field can be read back, a cut one is in doubt before Continue', async () => {
  const { begin, ask, work, mac, steps } = await rig(5, (made) => {
    made.readsNoFields = true
  })
  const paused = midTyping(mac, () => work.pause())
  const id = begin()

  await until(paused)
  await until(() => statuses(steps.current())?.length === 2)
  assert.equal(await work.resume(), true)
  assert.deepEqual(statuses(await ask(id)), ['done', 'uncertain'])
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
  const { begin, ask, work, mac, steps, controller } = await rig()

  reading(mac)
  const paused = midTyping(mac, () => work.pause(), half)
  const id = begin()

  await until(paused)
  await steps.wait(id, 5000)
  assert.equal(await work.resume(), true)
  await ask(id)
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

/** A form with 300 links after it: more than a short read gets to, all within a whole one. */
async function longForm(holdMs = 5) {
  const made = await rig(holdMs)
  const window = made.mac.windows.Safari!

  window.tab = '100:0/helper:1:3'
  window.controls.push(
    ...Array.from({ length: 300 }, (_, at) => ({ role: 'AXLink', label: `Item ${at}`, row: 0 })),
  )
  window.short = 250
  reading(made.mac)

  return made
}

type Long = Awaited<ReturnType<typeof longForm>>

for (const [where, holdMs, pausing] of [
  ['in a field', 5, ({ mac, work }: Long) => midTyping(mac, () => work.pause())],
  ['between two fields', 5, ({ steps, work }: Long) => after(steps, 2, () => work.pause())],
  [
    'in the countdown',
    400,
    ({ hold, work }: Long) => {
      let done = false

      hold.subscribe((value) => {
        if (done || !value) return
        done = true
        work.pause()
      })

      return () => done
    },
  ],
] as const)
  test('a long form paused ' + where + ' is sent once after Continue', async () => {
    const made = await longForm(holdMs)
    const paused = pausing(made)
    const id = made.begin()

    await until(paused)
    assert.equal((await made.ask(id))?.status, 'paused')
    assert.equal(await made.work.resume(), true)
    const report = await made.ask(id)

    assert.equal(report?.status, 'done')
    assert.equal(report?.screen?.cut, undefined)
    assert.ok(made.mac.whole > 0)
    assert.equal(typedName(made.mac), 1)
    assert.deepEqual(made.mac.sent, SENT)
  })

test('a long form with a field changed during a pause in the countdown is not sent', async () => {
  const { begin, ask, work, mac, hold } = await longForm(400)
  const id = begin()

  await until(() => hold.current() !== null)
  work.pause()
  mac.windows.Safari!.controls[1]!.value = 'other'
  assert.equal(await work.resume(), true)
  const report = await ask(id)

  assert.notEqual(report?.status, 'done')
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
