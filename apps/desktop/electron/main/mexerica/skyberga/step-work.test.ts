// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'
import { stepsLeft } from './step-left.ts'
import { textFingerprint } from './step-draft.ts'
import { keepTabs } from './step-tab-kept.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeMac, FakeWindow } from './fake-mac.ts'
import type { Hold } from './hold.ts'
import type { StepReport, WorkReport } from './step-work.ts'

jumpClock()

const site = { action: 'open_url', url: 'https://lab.test/form' }
const type = (label: string, text: string) => ({ action: 'type', role: 'AXTextField', label, text })
const click = (label: string, extra = {}) => ({
  action: 'click',
  role: 'AXButton',
  label,
  ...extra,
})
/** What the helper says: the element of the page and its address, each with its own number. */
const [TAB, OTHER_TAB, OTHER_ADDRESS] = ['1:1', '2:1', '1:2'].map((n) => '100:0/helper:' + n)
/** The conversation the window says is open. */
const toBia = { ends: 'send', what: 'message', to: 'Bia' }
const form = [
  site,
  type('Name', 'Ana'),
  type('Email', 'ana at lab'),
  click('Send form', { what: 'form' }),
]
const chat = [
  { action: 'open_app', app: 'Messenger' },
  type('Message', 'Form sent'),
  click('Deliver', toBia),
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

async function rig(change: (mac: FakeMac) => void = () => {}, holdMs = 5, bar = true) {
  const mac = fakeMac()

  change(mac)
  const session = await fakeSession(mac, { holdMs, bar })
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
  const { all, mac, steps, controller } = await rig()
  const report = await all([...form, ...chat, ...note])
  const { sessionId } = controller.grant()!

  assert.equal(report?.status, 'done')
  assert.deepEqual(statuses(report), Array(9).fill('done'))
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab', 'message:Form sent'])
  assert.equal(mac.windows.Notes?.controls[0]?.value, 'Done today')
  assert.equal(report?.screen?.app, 'Notes')
  assert.equal(steps.onBar(sessionId)?.over, true)
  assert.ok(steps.onBar(sessionId)?.goals.every(({ outcome }) => outcome !== 'waiting'))
  assert.equal(steps.onBar('another session'), null)
  assert.equal(steps.onBar(), null)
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

test('opening a site alone waits for the requested page, not just a front window', async () => {
  const { all, mac } = await rig((mac) => {
    mac.blind = 4
  })
  const opened = await all([site])

  assert.equal(opened?.status, 'done')
  assert.ok(opened.screen?.controls.some(({ label }) => label === 'Name'))
  assert.deepEqual(mac.acted, ['open:com.apple.Safari'])
})

test('a refused web destination does not open or run the next step', async () => {
  const { all, mac } = await rig()
  const report = await all([{ ...site, url: 'https://bank.example.test/' }, ...form.slice(1)])

  assert.equal(report?.steps[0]?.reason, 'locked')
  assert.deepEqual(mac.acted, [])
  assert.deepEqual(mac.sent, [])
})

test('a missing name on the same returned form goes back to the Bot without a loading wait', async () => {
  const { all, mac } = await rig()
  const opened = await all([site])

  assert.ok(opened)
  assert.ok(opened.screen?.controls.some(({ label }) => label === 'Name'))
  let waits = 0

  mac.unready = 2
  mac.appearing = () => ++waits
  const result = await all([type('Full name', 'Ana'), ...form.slice(2)])

  assert.equal(result?.steps[0]?.reason, 'not_found')
  assert.deepEqual(result.screen, opened.screen)
  assert.deepEqual(mac.acted, ['open:com.apple.Safari'])
  assert.equal(waits, 0)
  assert.equal((await all(form.slice(1)))?.status, 'done')
  assert.ok(waits > 0)
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
})

test('a transient missing receipt view is read again without submitting the form twice', async () => {
  const { all, mac, steps } = await rig()

  steps.subscribe(({ steps: done, status }) => {
    if (status === 'running' && done.length === 4) mac.blind = 3
  })
  const result = await all(form)

  assert.ok(result?.screen?.controls.some(({ label }) => label === 'Received'))
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
})

test('a system menu settling after a refused first field does not change the Safari form', async () => {
  const { all, mac, steps } = await rig()
  const controls = mac.windows.Safari!.controls
  const [name, email, submit] = controls
  let refused = false

  controls.unshift({ role: 'AXWebArea', label: 'Test site' })
  for (const field of controls.slice(1)) field.inside = 0
  submit!.press = () => {
    mac.sent.push(`form:${name!.value}:${email!.value}`)
    controls.push({ role: 'AXStaticText', label: 'Received', inside: 0 })
  }
  steps.subscribe(({ steps: done }) => {
    if (done.length !== 1 || refused) return
    refused = true
    mac.unready = 1
  })
  mac.prepared = () => {
    if (!mac.unready) return
    controls.push({ role: 'AXMenuBar' }, { role: 'AXMenuBarItem', label: 'View', inside: 4 })
  }
  const result = await all(form)

  assert.equal(result?.status, 'done')
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
  assert.equal(mac.acted.filter((what) => what === 'Safari:type_text:Name').length, 1)
})

test('a web field or send button outside the window is brought into view only on the same page', async () => {
  for (const trial of ['field', 'button', 'clipped', 'stuck', 'changed', 'site', 'twice']) {
    const { all, mac } = await rig()
    const safari = mac.windows.Safari!
    const [name, email, submit] = safari.controls
    const target = trial === 'field' ? name! : submit!

    safari.controls.unshift({ role: 'AXWebArea', label: 'Test site' })
    for (const control of safari.controls.slice(1)) control.inside = 0
    submit!.press = () => mac.sent.push(`form:${name!.value}:${email!.value}`)
    target.frame = { x: 10, y: trial === 'clipped' ? 585 : 670, width: 200, height: 20 }
    if (trial === 'twice') safari.controls.push({ ...target })
    safari.key = (_, key) => {
      assert.equal(key, 'scroll')
      if (trial !== 'stuck') target.frame!.y = 450
      if (trial === 'changed')
        safari.controls.push({ role: 'AXHeading', label: 'Other', inside: 0 })
      if (trial === 'site') safari.site = 'https://other.test'
    }
    await all(form)
    assert.equal(
      mac.acted.filter((what) => what === 'Safari:scroll').length,
      trial === 'twice' ? 0 : 1,
      trial,
    )
    assert.deepEqual(
      mac.sent,
      ['field', 'button', 'clipped'].includes(trial) ? ['form:Ana:ana at lab'] : [],
      trial,
    )
  }
})

test('a button far down a page is brought into view before anyone is asked about it', async () => {
  for (const reached of [true, false]) {
    const { all, mac, hold } = await rig()
    const asked = new Set<string>()
    const safari = mac.windows.Safari!
    const remove = {
      role: 'AXButton',
      label: 'Remove',
      inside: 0,
      frame: { x: 10, y: 2100, width: 200, height: 20 },
      press: () => {
        mac.sent.push('removed')
        safari.title = 'Removed'
      },
    }

    safari.controls = [{ role: 'AXWebArea', label: 'Orders' }, remove]
    safari.key = () => {
      if (reached || remove.frame.y > 1500) remove.frame.y -= 400
    }
    hold.subscribe((now) => now && asked.add(now.id))
    const report = await all([site, click('Remove', { ends: 'delete' })])

    assert.equal(report?.status, reached ? 'done' : 'failed')
    assert.deepEqual([asked.size, mac.sent], reached ? [1, ['removed']] : [0, []])
  }
})

test('a late Safari menu update while waiting for a refused field is not a different form', async () => {
  for (const change of ['menu', 'button', 'field', 'heading', 'sheet', 'site', 'window']) {
    const { all, mac, steps } = await rig()
    const safari = mac.windows.Safari!
    const [name, email, submit] = safari.controls

    safari.controls.unshift({ role: 'AXWebArea', label: 'Test site' })
    for (const control of safari.controls.slice(1)) control.inside = 0
    submit!.press = () => {
      mac.sent.push(`form:${name!.value}:${email!.value}`)
      safari.controls.push({ role: 'AXStaticText', label: 'Received', inside: 0 })
    }
    let opened = false
    let refreshed = false

    steps.subscribe(({ steps: done }) => {
      if (opened || done.length !== 1) return
      opened = true
      mac.unready = 2
    })
    mac.appearing = () => {
      if (mac.unready === 1 && !refreshed) {
        refreshed = true
        safari.controls.push(
          { role: 'AXMenuBar' },
          { role: 'AXMenuBarItem', label: 'View', inside: 4 },
        )
        if (change === 'button') submit!.label = 'Send to someone else'
        if (change === 'field') email!.label = 'Employee number'
        if (change === 'heading')
          safari.controls.push({ role: 'AXHeading', label: 'Other', inside: 0 })
        if (change === 'sheet') safari.controls.push({ role: 'AXSheet', label: 'New window' })
        if (change === 'site') safari.site = 'https://other.test'
        if (change === 'window') safari.id++
      }

      return 0
    }
    const result = await all(form)

    assert.ok(refreshed)
    assert.equal(result?.status, change === 'menu' ? 'done' : 'failed', change)
    assert.deepEqual(mac.sent, change === 'menu' ? ['form:Ana:ana at lab'] : [], change)
    assert.equal(
      mac.acted.filter((what) => what === 'Safari:type_text:Name').length,
      change === 'menu' ? 1 : 0,
      change,
    )
  }
})

test('a different form button at the first refusal stops typing before the next try', async () => {
  const { all, mac, steps } = await rig()
  const { controls } = mac.windows.Safari!
  const submit = controls[2]!

  controls.unshift({ role: 'AXWebArea', label: 'Test site' })
  for (const control of controls.slice(1)) control.inside = 0
  let started = false

  steps.subscribe(({ steps: done }) => {
    if (started || done.length !== 1) return
    started = true
    mac.unready = 1
  })
  mac.prepared = () => {
    if (mac.unready) submit.label = 'Send to someone else'
  }
  const result = await all(form)

  assert.equal(result?.steps[1]?.reason, 'target_changed')
  assert.deepEqual(mac.acted, ['open:com.apple.Safari'])
  assert.deepEqual(mac.sent, [])
})

test('a window that cannot be read for a moment is read again, and nothing is sent blind', async () => {
  for (const at of [0, 1]) {
    const mac = fakeMac()
    const { steps, controller } = await fakeSession(mac)
    const begin = (id: string) => steps.start(controller.grant()!, 'turn', id, readWorkSteps(chat)!)

    // Empty right after the app opens, and again right after the text is written.
    let blinded = false

    steps.subscribe(({ steps: over }) => {
      if (blinded || over.length !== at + 1) return
      blinded = true
      mac.blind = 3
    })
    begin('short')
    assert.equal((await steps.wait('short', 9000))?.status, 'done')
    assert.deepEqual(mac.sent, ['message:Form sent'])
  }
  const mac = fakeMac()
  const { steps, controller } = await fakeSession(mac)

  mac.blind = Infinity
  steps.start(controller.grant()!, 'turn', 'never', readWorkSteps(chat)!)
  assert.equal((await steps.wait('never', 20_000))?.status, 'failed')
  assert.deepEqual(mac.sent, [])
})

test('an app with no window yet, or an action refused before it was written, is tried again', async () => {
  const run = async (what: 'empty' | 'unready' | 'unmarked', times: number, over: number) => {
    const mac = fakeMac()
    const { steps, controller } = await fakeSession(mac)
    let changed = false

    steps.subscribe(({ steps: done }) => {
      if (changed || done.length !== over) return
      changed = true
      mac[what] = times
    })
    steps.start(controller.grant()!, 'turn', 'work', readWorkSteps(chat)!)

    return { report: await steps.wait('work', 20_000), mac }
  }

  for (const [what, times, over] of [
    ['empty', 2, 1],
    ['unready', 1, 1],
    ['unready', 1, 2],
    ['unready', 4, 1],
    ['unmarked', 2, 2],
  ] as const) {
    const { report, mac } = await run(what, times, over)

    assert.equal(report?.status, 'done')
    assert.deepEqual(mac.sent, ['message:Form sent'])
  }
  const { report, mac } = await run('unready', Infinity, 2)

  assert.equal(report?.status, 'failed')
  assert.deepEqual(mac.sent, [])
})

test('a refusal with an empty reading right after it does not mean the place is gone', async () => {
  const mac = fakeMac()
  const { steps, controller } = await fakeSession(mac)
  let refused = false

  mac.unready = 1
  mac.prepared = () => {
    if (refused) return
    refused = true
    mac.blind = 1
  }
  steps.start(controller.grant()!, 'turn', 'work', readWorkSteps(chat)!)
  assert.equal((await steps.wait('work', 20_000))?.status, 'done')
  assert.deepEqual(mac.sent, ['message:Form sent'])
})

test('a document that marks its title while it is written can still be saved', async () => {
  const mac = fakeMac()
  const notes = mac.windows.Notes!

  notes.key = (_mac, key) => {
    mac.sent.push(key + ':' + String(notes.controls[0]!.value))
    notes.title = 'Notes'
  }
  const { steps, controller } = await fakeSession(mac)

  steps.subscribe(({ steps: over }) => {
    if (over.length === 2) notes.title = 'Notes - Edited'
  })
  const save = [...note, { action: 'keys', keys: 'cmd+s' }]

  steps.start(controller.grant()!, 'turn', 'work', readWorkSteps(save)!)
  const report = await steps.wait('work', 9000)

  assert.equal(report?.status, 'done')
  assert.deepEqual(
    report.steps.map(({ saved }) => saved === true),
    [false, false, true],
  )
  assert.deepEqual(mac.sent, ['cmd+s:Done today'])
})

test('a file written after the save key is saved, also when the title says nothing', async () => {
  const { all, mac } = await rig((mac) => {
    const notes = mac.windows.Notes!

    notes.file = 1
    notes.key = () => {
      notes.file = 2
    }
  })
  const report = await all([...note, { action: 'keys', keys: 'cmd+s' }])

  assert.equal(report?.steps.at(-1)?.saved, true)
  mac.windows.Notes!.key = () => {}
  const again = await all([{ action: 'keys', keys: 'cmd+s' }])

  assert.equal(again?.steps.at(-1)?.saved, undefined)
})

test('a browser just opened, where each try takes seconds, is not given up after two', async () => {
  const { all, mac } = await rig((mac) => {
    mac.unready = 3
    let slow = 3

    mac.appearing = () => (slow-- > 0 ? 2500 : 0)
  })
  const report = await all(form)

  assert.equal(report?.status, 'done')
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
})

test('the fields of a page just opened are tried for as long as the browser takes to come up', async () => {
  /** `over`: the steps done when the refusals start. */
  const run = async (list: object[], over: number, what: 'unready' | 'unknown', times: number) => {
    const mac = fakeMac()
    const { steps, controller } = await fakeSession(mac)
    let began = false

    steps.subscribe(({ steps: done }) => {
      if (began || done.length !== over) return
      began = true
      mac[what] = times
    })
    steps.start(controller.grant()!, 'turn', 'work', readWorkSteps(list)!)

    return { report: await steps.wait('work', 40_000), mac }
  }

  // Each refusal comes fast: more of them than any other step is given.
  for (const over of [1, 2]) {
    const { report, mac } = await run(form, over, 'unready', 9)

    assert.equal(report?.status, 'done', JSON.stringify([over, report]))
    assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
    assert.equal(mac.acted.filter((line) => line.includes(':type_text:')).length, 2)
  }
  // The button that sends, and a field anywhere else, keep the few tries they had.
  for (const [list, over] of [
    [form, 3],
    [chat, 1],
  ] as const) {
    const { report, mac } = await run(list, over, 'unready', 9)

    assert.equal(report?.status, 'failed', JSON.stringify([over, report]))
    assert.equal(report.steps.length, over + 1)
    assert.deepEqual(mac.sent, [])
  }
  // What the gate refuses is not tried again, on a page just opened either.
  for (const [list, over] of [
    [form, 1],
    [form, 2],
    [form, 3],
    [chat, 1],
  ] as const) {
    const { report, mac } = await run(list, over, 'unknown', 1)

    assert.equal(report?.status, 'failed', JSON.stringify([over, report]))
    assert.equal(report.steps.at(-1)?.reason, 'protected_app')
    assert.equal(report.steps.length, over + 1)
    assert.equal(mac.acted.filter((line) => line.includes(':type_text:')).length, over - 1)
    assert.deepEqual(mac.sent, [])
  }
  // A page that never lets the field be written ends with nothing written and the field still to do.
  const { report, mac } = await run(form, 1, 'unready', Infinity)

  assert.equal(report?.status, 'failed')
  assert.deepEqual(
    mac.acted.filter((line) => line.includes(':type_text:')),
    [],
  )
  assert.deepEqual(stepsLeft(readWorkSteps(form)!, report.steps, report.status), form.slice(1))
})

test('a field refused with the cursor already in it is typed on the next try, in the same place only', async () => {
  type Controls = FakeMac['windows'][string]['controls']
  const button = (inside: number) => ({ role: 'AXButton', label: 'AutoFill', inside })
  /** `over`: the steps done when a step is refused. `shows`: what the window shows from then on. */
  const run = async (over: number, shows: (controls: Controls) => void) => {
    const mac = fakeMac()
    const { controls } = mac.windows.Safari!
    const value = (label: string) => controls.find((control) => control.label === label)?.value

    controls.splice(
      0,
      controls.length,
      { role: 'AXWebArea', label: 'Test site' },
      { role: 'AXStaticText', label: 'Test site', inside: 0 },
      { role: 'AXTextField', label: 'Name', inside: 0 },
      { role: 'AXTextField', label: 'Email', inside: 0 },
      {
        role: 'AXButton',
        label: 'Send form',
        inside: 0,
        press() {
          mac.sent.push('form:' + String(value('Name')) + ':' + String(value('Email')))
          controls.push({ role: 'AXStaticText', label: 'Received' })
        },
      },
    )
    const { steps, controller } = await fakeSession(mac)
    let refused = false

    steps.subscribe(({ steps: done }) => {
      if (refused || done.length !== over) return
      refused = true
      // As a browser does once the first field is written: its button stays in that field.
      if (over === 2) controls.splice(3, 0, button(2))
      mac.unready = 1
    })
    mac.prepared = () => {
      if (mac.unready > 0) shows(controls)
    }
    steps.start(controller.grant()!, 'turn', 'work', readWorkSteps(form)!)

    return { report: await steps.wait('work', 20_000), mac }
  }
  const writes = (mac: FakeMac, label: string) =>
    mac.acted.filter((what) => what === 'Safari:type_text:' + label).length

  // The cursor went into the field before the refusal, and the browser drew its own button there.
  for (const [over, shows] of [
    [1, (controls) => controls.splice(3, 0, button(2))],
    [2, (controls) => controls.splice(3, 2, controls[4]!, button(3))],
  ] as [number, (controls: Controls) => void][]) {
    const { report, mac } = await run(over, shows)

    assert.equal(report?.status, 'done')
    assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
    assert.deepEqual([writes(mac, 'Name'), writes(mac, 'Email')], [1, 1])
  }
  // A text of the window changed, or it is the button that sends: nothing is tried again.
  for (const [over, shows] of [
    [
      1,
      (controls) => {
        controls[1]!.label = 'Another site'
      },
    ],
    [1, (controls) => void controls.push({ role: 'AXStaticText', label: 'Loading' })],
    [3, (controls) => void controls.splice(3, 0, button(2))],
  ] as [number, (controls: Controls) => void][]) {
    const { report, mac } = await run(over, shows)

    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.equal(report?.steps.length, over + 1)
    assert.deepEqual(mac.sent, [])
    assert.equal(writes(mac, 'Name'), over === 1 ? 0 : 1)
  }
})

test('a change after the save key that does not show a save is never told as saved', async () => {
  const changes: ((mac: FakeMac) => void)[] = [
    () => {},
    // A dialog asks for a name.
    (mac) => mac.windows.Notes!.controls.push({ role: 'AXSheet', label: 'Save as' }),
    (mac) => {
      mac.windows.Notes!.title = 'Notes - Edited - Edited'
    },
    (mac) => {
      mac.windows.Notes!.title = 'Other'
    },
    (mac) => {
      mac.front = 'Safari'
    },
  ]

  for (const change of changes) {
    const { all, mac } = await rig((mac) => {
      mac.windows.Notes!.title = 'Notes - Edited'
      mac.windows.Notes!.key = change
    })
    const report = await all([...note, { action: 'keys', keys: 'cmd+s' }])
    const last = report?.steps.at(-1)

    assert.equal(last?.status, 'uncertain')
    assert.equal(report?.status, 'uncertain')
    assert.equal(last.saved, undefined)
    assert.equal(mac.acted.filter((what) => what.endsWith('cmd+s')).length, 1)
  }
})

test('the save key that brings up the panel asking for a name is no doubt, and never a save', async () => {
  const { all, mac, steps, controller } = await rig((mac) => {
    mac.windows.Notes!.key = (_mac, key) => {
      if (key !== 'cmd+s') return
      mac.windows.Notes!.controls.push(
        { role: 'AXSheet' },
        { role: 'AXTextField', label: 'Save As:', automation_id: 'saveAsNameTextField', inside: 1 },
      )
    }
  })
  const saving = { action: 'keys', keys: 'cmd+s', what: 'file', to: 'Report' }
  const report = await all([...note, saving])
  const last = report?.steps.at(-1)

  assert.equal(report?.status, 'done')
  assert.equal(last?.askedName, true)
  assert.equal(last.saved, undefined)
  assert.deepEqual(
    steps.onBar(controller.grant()?.sessionId)?.goals.map(({ outcome }) => outcome),
    ['skipped'],
  )
  assert.equal(mac.acted.filter((what) => what.endsWith('cmd+s')).length, 1)
})

test('what follows the panel asking for a name is left for a fresh look', async () => {
  const { all, mac, controller } = await rig((mac) => {
    mac.windows.Notes!.key = () =>
      mac.windows.Notes!.controls.push(
        { role: 'AXSheet' },
        { role: 'AXTextField', label: 'Save As:', automation_id: 'saveAsNameTextField', inside: 1 },
      )
  })
  const report = await all([...note, { action: 'keys', keys: 'cmd+s' }, ...chat])

  assert.deepEqual(statuses(report), ['done', 'done', 'done', 'failed'])
  assert.equal(report?.left.length, chat.length)
  assert.deepEqual(mac.sent, [])
  assert.equal(controller.snapshot(controller.grant()!)?.error ?? null, null)
})

test('a browser that was closed is waited for while it starts, and its address opens once', async () => {
  for (const [closed, slowMs, status] of [
    [true, 30_000, 'done'],
    [true, 90_000, 'uncertain'],
    [false, 30_000, 'uncertain'],
  ] as const) {
    let until = 0
    const { begin, steps, mac } = await rig((mac) => {
      const { site: address } = mac.windows.Safari!

      mac.browserClosed = closed
      mac.opened = () => {
        until = performance.now() + slowMs
        mac.windows.Safari!.site = undefined
      }
      mac.reading = () => {
        if (until && performance.now() >= until) mac.windows.Safari!.site = address
      }
    })
    const report = await steps.wait(begin([site]).id, 120_000)

    assert.equal(report?.status, status, JSON.stringify([closed, slowMs]))
    assert.equal(mac.acted.filter((what) => what.startsWith('open:')).length, 1)
  }
})

test('what is left comes from the record of the work, and is empty after a doubt or a no', () => {
  const said = [...chat, ...note]
  const steps = readWorkSteps(said)!
  const step = (index: number, status: StepReport['status']) => ({ index, status, ms: 1 })
  const wrote = [step(0, 'done'), step(1, 'done')]
  const back = { action: 'switch_app', app: 'Messenger' }

  assert.deepEqual(stepsLeft(steps, [...wrote, step(2, 'failed')], 'failed'), [
    back,
    ...said.slice(2),
  ])
  assert.deepEqual(stepsLeft(steps, wrote, 'stopped'), [back, ...said.slice(2)])
  assert.deepEqual(stepsLeft(steps, [...wrote, step(2, 'done')], 'stopped'), said.slice(3))
  for (const status of ['uncertain', 'cancelled'] as const)
    assert.deepEqual(stepsLeft(steps, [...wrote, step(2, status)], status), [])
  assert.deepEqual(stepsLeft(steps, [...wrote, step(2, 'uncertain')], 'stopped'), [])
  assert.deepEqual(stepsLeft(steps, [], 'done'), [])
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

test('a lost connection holds the steps, and they go on by themselves without repeating any', async () => {
  const { begin, steps, work, controller, mac } = await rig((mac) => {
    mac.actMs = 20
  })
  const { id } = begin([...form, ...chat, ...note])

  await until(() => mac.sent.length === 1)
  controller.revokeOnDisconnect()
  assert.equal((await steps.wait(id, 60))?.status, 'paused')
  await work.comeBack()
  const report = await steps.wait(id, 20_000)

  assert.equal(report?.status, 'done')
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab', 'message:Form sent'])
  assert.equal(mac.windows.Notes?.controls[0]?.value, 'Done today')
})

/** Three buttons that only count, as on a calculator. */
const counter = (mac: FakeMac) => {
  mac.actMs = 20
  mac.windows.Notes!.controls = ['1', '2', '3'].map((label) => ({
    role: 'AXButton',
    label,
    press: (now: FakeMac) => {
      now.sent.push(label)
      now.windows.Notes!.controls.push({ role: 'AXStaticText', label: 'Shows ' + label })
    },
  }))
}
const count = [
  { action: 'open_app', app: 'Notes' },
  ...['1', '2', '3'].map((label) => click(label)),
]

test('ordinary clicks go on after a lost connection, each one once', async () => {
  const { begin, steps, work, controller, mac } = await rig(counter)
  let lost = 0

  // Between two clicks, twice in the same request.
  mac.prepared = () => {
    if (mac.sent.length === lost && lost < 2) {
      lost++
      controller.revokeOnDisconnect()
      setTimeout(() => void work.comeBack(), 20)
    }
  }
  const { id } = begin(count)
  const report = await steps.wait(id, 20_000)

  assert.equal(lost, 2)
  assert.equal(report?.status, 'done')
  assert.deepEqual(statuses(report), ['done', 'done', 'done', 'done'])
  assert.deepEqual(mac.sent, ['1', '2', '3'])
})

test('a click the lost connection cut on its way out stays in doubt and is not made again', async () => {
  const { begin, steps, work, controller, mac } = await rig((mac) => {
    counter(mac)
    mac.windows.Notes!.controls[1]!.press = (now) => {
      now.sent.push('2')
      controller.revokeOnDisconnect()
    }
  })
  const { id } = begin(count)

  await until(() => mac.sent.length === 2)
  await steps.wait(id, 60)
  await work.comeBack()
  const report = await steps.wait(id, 20_000)

  assert.equal(report?.status, 'uncertain')
  assert.deepEqual(mac.sent, ['1', '2'])
})

test('a new list in the same request cannot repeat a click interrupted in flight', async () => {
  const { all, work, controller, mac } = await rig((mac) => {
    counter(mac)
    mac.windows.Notes!.controls[1]!.press = (now) => {
      now.sent.push('2')
      if (now.sent.length === 1) controller.revokeOnDisconnect()
    }
  })
  const request = [count[0]!, click('2')]
  const interrupted = await all(request)

  assert.equal(interrupted?.status, 'uncertain')
  await work.comeBack()
  assert.equal((await all([]))?.screen?.app, 'Notes')
  const before = [...mac.acted]

  assert.equal((await all(request))?.steps[0]?.reason, 'already_handled')
  assert.deepEqual(mac.acted, before)
  const repeated = await all([click('2')])

  assert.deepEqual(mac.sent, ['2'])
  assert.equal(repeated?.status, 'uncertain')
  assert.equal(repeated.steps[0]?.reason, 'already_handled')
  assert.deepEqual(repeated.left, [])
  await all([click('3')])
  await all([click('2')], 'the person asked again')
  assert.deepEqual(mac.sent, ['2', '3', '2'])
})

test('pausing an outgoing click protects that window without blocking a different one', async () => {
  const { all, work, mac } = await rig((mac) => {
    mac.front = 'Notes'
    mac.windows.Notes!.controls = [
      {
        role: 'AXButton',
        label: 'Add',
        press: (now) => {
          now.sent.push('Notes')
          work.pause()
        },
      },
    ]
    mac.windows.Messenger!.controls = [
      {
        role: 'AXButton',
        label: 'Add',
        press: (now) => {
          now.sent.push('Messenger')
        },
      },
    ]
  })

  assert.equal((await all([click('Add')]))?.status, 'uncertain')
  await work.comeBack()
  assert.equal(work.paused(), true)
  assert.equal(await work.resume(), true)
  assert.equal((await all([click('ADD')]))?.steps[0]?.reason, 'already_handled')
  await all([{ action: 'open_app', app: 'Messenger' }])
  await all([click('Add')])
  assert.deepEqual(mac.sent, ['Notes', 'Messenger'])
})

test('a lost connection while checking a shortcut does not let a new list press it again', async () => {
  const { all, work, controller, mac } = await rig((mac) => {
    mac.front = 'Notes'
    mac.windows.Notes!.key = () => controller.revokeOnDisconnect()
  })
  const shortcut = [{ action: 'keys', keys: 'cmd+b' }]
  const first = await all(shortcut)

  assert.deepEqual(mac.acted, ['Notes:cmd+b'])
  assert.equal(first?.status, 'uncertain')
  await work.comeBack()
  assert.equal((await all(shortcut))?.steps[0]?.reason, 'already_handled')
  assert.deepEqual(mac.acted, ['Notes:cmd+b'])
})

test('after a lost connection a click never lands blind: the window, the target and no pause of the person', async () => {
  for (const change of ['window', 'title', 'gone', 'twice', 'person'] as const) {
    const { begin, steps, work, controller, mac } = await rig(counter)
    let lost = false

    mac.prepared = () => {
      if (lost) return
      lost = true
      controller.revokeOnDisconnect()
    }
    const { id } = begin(count)

    await until(() => lost)
    await steps.wait(id, 60)
    const { controls } = mac.windows.Notes!

    if (change === 'window') mac.front = 'Messenger'
    if (change === 'title') mac.windows.Notes!.title = 'Another note'
    if (change === 'gone') controls.shift()
    if (change === 'twice') controls.push({ ...controls[0]! })
    if (change === 'person') work.pause()
    await work.comeBack()
    if (change === 'person') assert.equal(await work.resume(), true)
    const report = await steps.wait(id, 20_000)

    assert.equal(report?.status, 'failed', change)
    assert.equal(report?.steps.at(-1)?.reason, 'target_changed', change)
    assert.equal(report?.left.length, 4, change)
    assert.deepEqual(mac.sent, [], change)
  }
})

test('a send the lost connection cut in the middle stays in doubt and is not sent again', async () => {
  const { all, work, controller, mac } = await rig((mac) => {
    mac.windows.Messenger!.controls[1]!.press = (current) => {
      current.sent.push('message')
      controller.revokeOnDisconnect()
    }
  })
  const first = await all(chat)

  assert.deepEqual(mac.sent, ['message'])
  assert.equal(first?.status, 'uncertain')
  await work.comeBack()
  assert.equal(work.paused(), false)
  assert.equal((await all(chat))?.steps.at(-1)?.reason, 'already_handled')
  assert.deepEqual(mac.sent, ['message'])
})

test('a missing bar cancels the step with its own reason and no chance to replay it', async () => {
  const { all, hold, mac } = await rig(undefined, 5, false)
  const first = await all(chat)

  assert.equal(first?.status, 'cancelled')
  assert.equal(first.steps.at(-1)?.status, 'cancelled')
  assert.equal(first.steps.at(-1)?.reason, 'notice_unavailable')
  assert.deepEqual(first.left, [])
  const before = [...mac.acted]
  let shown = 0

  hold.subscribe((notice) => {
    if (!notice) return
    shown++
    hold.shown(notice.id, notice.check)
  })
  const again = await all(chat)

  assert.equal(again?.status, 'cancelled')
  assert.equal(again.steps.at(-1)?.reason, 'notice_unavailable')
  assert.deepEqual(again.left, [])
  assert.deepEqual(mac.acted, before)
  assert.deepEqual(mac.sent, [])
  assert.equal(shown, 0)
})

test('each send has its own question, asked once, and nothing goes before its yes', async () => {
  const { begin, steps, hold, mac } = await rig(undefined, 150, false)
  const seen: Hold[] = []
  let answers = true

  hold.subscribe((value) => {
    if (!value || !answers) return
    assert.equal(mac.sent.length, seen.length, 'nothing goes before the yes')
    seen.push(value)
    hold.accept(value.id)
    assert.equal(hold.current()?.id, value.id, 'a yes to what nobody saw is no yes')
    hold.shown(value.id, value.check)
    queueMicrotask(() => hold.accept(value.id))
  })
  const twice = [...chat, type('Message', 'And the note'), click('Deliver', toBia)]

  assert.equal((await steps.wait(begin(twice).id, 20_000))?.status, 'done')
  assert.deepEqual(
    seen.map((value) => [value.kind, value.what, value.to]),
    [
      ['send', 'message', 'Bia'],
      ['send', 'message', 'Bia'],
    ],
  )
  assert.notEqual(seen[0]!.id, seen[1]!.id)
  assert.equal(mac.sent.length, 2)
  answers = false
  const { id } = begin(twice, 'next')

  await until(() => hold.current() !== null)
  await new Promise((resolve) => setTimeout(resolve, 200))
  assert.equal(mac.sent.length, 2, 'nothing goes while nobody answered')
  hold.cancel(hold.current()!.id)
  assert.equal((await steps.wait(id, 20_000))?.status, 'cancelled')
  assert.equal(mac.sent.length, 2)
})

test('pausing during the question holds the send, Continue asks again and Esc cancels', async () => {
  const { begin, steps, hold, work, controller, mac } = await rig(undefined, 120)
  const { id } = begin(chat)

  await until(() => hold.current() !== null)
  const first = hold.current()!.id

  work.pause()
  assert.equal(hold.current(), null)
  await new Promise((resolve) => setTimeout(resolve, 200))
  assert.deepEqual(mac.sent, [])
  assert.equal(await work.resume(), true)
  await until(() => hold.current() !== null)
  assert.notEqual(hold.current()!.id, first)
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

test('a replacement without exact read-back stops before Return or Save and is not repeated', async () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' })
  try {
    const { all, mac } = await rig((mac) => {
      mac.silent = 1
      mac.windows.Notes!.controls.push({ role: 'AXButton', label: 'Save' })
    })
    const replace = { action: 'type', role: 'AXTextArea', text: 'Replacement', replace: true }
    const report = await all([
      { action: 'open_app', app: 'Notes' },
      replace,
      { action: 'keys', keys: 'return' },
      { action: 'click', role: 'AXButton', label: 'Save', what: 'file', to: 'Example' },
    ])

    assert.equal(report?.status, 'uncertain', JSON.stringify(report?.steps))
    assert.deepEqual(statuses(report), ['done', 'uncertain'])
    assert.equal(report?.steps.at(-1)?.reason, 'unconfirmed')
    const acted = [...mac.acted]

    assert.equal((await all([replace]))?.steps.at(-1)?.reason, 'already_handled')
    assert.deepEqual(mac.acted, acted)
    assert.deepEqual(mac.sent, [])
  } finally {
    Object.defineProperty(process, 'platform', platform)
  }
})

test('a replacement refused for what the Agent did not see is not tried again, and the screen tells it', async () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
  try {
    for (const reason of ['target_changed', 'invalid_request'] as const) {
      const told: string[][] = []
      let tries = 0
      const { all } = await rig((mac) => {
        mac.unready = 9
        mac.refusal = () => {
          tries++

          return reason
        }
        mac.told = ({ windowId }, controls) => {
          told.push([String(windowId), ...controls.map(({ text }) => text ?? '')])
        }
        mac.windows.Notes!.controls = [{ role: 'AXTextArea', label: 'Note', value: 'Ana' }]
      })
      const replace = { action: 'type', role: 'AXTextArea', label: 'Note', text: 'Bia' }

      await all([{ action: 'open_app', app: 'Notes' }])
      const report = await all([{ ...replace, replace: true }])

      assert.deepEqual(statuses(report), ['failed'])
      assert.equal(report?.steps[0]?.reason, reason)
      assert.equal(tries, 1)
      assert.equal(told.length, 2)
      assert.equal(told[0]?.[0], told[1]?.[0])
    }
  } finally {
    Object.defineProperty(process, 'platform', platform)
  }
})

test('a write nobody could confirm is not repeated in a new batch of the same request', async () => {
  const { all, mac } = await rig((mac) => {
    mac.silent = 1
  })
  const steps = [chat[0]!, type('Message', '01234567890123456789more'), chat[2]!]
  const first = await all(steps)

  assert.deepEqual(statuses(first), ['done', 'unconfirmed', 'failed'])
  assert.equal(first?.steps.at(-1)?.reason, 'unconfirmed')
  const acted = [...mac.acted]

  assert.equal((await all(steps))?.steps.at(-1)?.reason, 'already_handled')
  assert.equal((await all([steps[1]!]))?.steps.at(-1)?.reason, 'already_handled')
  assert.deepEqual(mac.acted, acted)
  assert.deepEqual(mac.sent, [])

  assert.equal((await all(steps, 'the person asked again'))?.status, 'done')
  assert.deepEqual(mac.sent, ['message:01234567890123456789more'])
  assert.equal(
    (await all(steps, 'the person asked again'))?.steps.at(-1)?.reason,
    'already_handled',
  )
  assert.deepEqual(mac.sent, ['message:01234567890123456789more'])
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

test('a delayed packet or stop for an old request cannot replace the new one', async () => {
  const { controller, steps, mac, hold } = await rig(undefined, 400)
  const grant = controller.grant()!
  const start = (turn: string, id: string, asked: number) =>
    steps.start(grant, turn, id, readWorkSteps(chat)!, asked)

  start('old', 'first', 5)
  assert.equal((await steps.wait('first', 5000))?.status, 'done')
  start('new', 'second', 15)
  await until(() => hold.current() !== null)
  assert.equal(start('old', 'first', 5), null)
  assert.equal(start('old', 'late', 6), null)
  assert.equal(start('old', 'second', 15), null)
  steps.drop({ at: 10 })
  steps.drop({ at: 20, turnId: 'old' })
  assert.equal((await steps.wait('second', 5000))?.status, 'done')
  assert.equal(mac.sent.length, 2)
  assert.equal(start('old', 'first', 30), null)
})

test('a finished or active work id cannot be read from another session', async () => {
  const { controller, steps, begin } = await rig()
  const { id } = begin(chat)
  const grant = controller.grant()!

  assert.equal(await steps.wait(id, 0, 'another'), null)
  assert.equal((await steps.wait(id, 5000, grant.sessionId))?.status, 'done')
  assert.equal(await steps.wait(id, 0, 'another'), null)
  assert.equal(steps.start({ ...grant, sessionId: 'another' }, 'turn', id, []), null)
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

test('keyboard steps name their effect regardless of the order of the modifiers', () => {
  const key = (keys: string, ends?: string) => ({ action: 'keys', keys, ends })
  const sends = [
    'cmd+return',
    'ctrl+enter',
    'cmd+enter',
    'ctrl+return',
    'cmd+shift+d',
    'shift+cmd+d',
  ]
  const deletes = [
    'cmd+delete',
    'opt+cmd+delete',
    'opt+shift+cmd+delete',
    'shift+cmd+opt+backspace',
    'cmd+forwarddelete',
    'shift+delete',
  ]

  for (const keys of [...sends, ...deletes]) {
    const kind = sends.includes(keys) ? 'send' : 'delete'

    for (const mark of [undefined, 'send', 'delete']) {
      const input = key(keys, mark)
      const step = readWorkSteps([input])?.[0]

      assert.equal(step?.ends, kind, keys)
      assert.equal(step?.mark?.ends, kind, keys)
      assert.deepEqual(step?.said, input)
    }
  }
  for (const keys of [
    'cmd+s',
    'cmd+d',
    'cmd+shift+z',
    'return',
    'shift+enter',
    'delete',
    'backspace',
    'opt+delete',
  ])
    assert.equal(readWorkSteps([key(keys)])?.[0]?.ends, null, keys)
  assert.equal(readWorkSteps([key('cmd+cmd+return')]), null)
  assert.equal(readWorkSteps([key('cmd+return', 'save')]), null)
})

test('a keyboard step is asked about by its kind, and a no ends the list', async () => {
  for (const [kind, keys] of [
    ['send', 'shift+cmd+d'],
    ['delete', 'cmd+opt+delete'],
  ] as const) {
    const { all, mac, hold } = await rig(
      (mac) => {
        mac.front = 'Messenger'
      },
      3000,
      false,
    )
    const seen: Hold[] = []

    hold.subscribe((notice) => {
      if (!notice) return
      seen.push(notice)
      hold.cancel(notice.id)
    })
    const action = { action: 'keys', keys, to: 'Bia' }
    const batch = [action, click('Finish', { ends: kind, to: 'Caio' })]
    const result = await all(batch)

    assert.equal(result?.status, 'cancelled')
    assert.deepEqual(result.left, [])
    assert.equal((await all([action]))?.status, 'cancelled')
    assert.deepEqual(
      seen.map((n) => [n.kind, n.to]),
      // What goes is never what the Bot says it is.
      [[kind, kind === 'send' ? 'Bia' : null]],
    )
    assert.deepEqual(mac.acted, [])
  }
})

test('a send shortcut needs a recipient and a visible countdown even without a new draft', async () => {
  const { all, mac } = await rig(
    (mac) => {
      mac.front = 'Messenger'
    },
    5,
    false,
  )
  const key = { action: 'keys', keys: 'cmd+return' }

  assert.equal((await all([key]))?.steps[0]?.reason, 'recipient_unknown')
  assert.equal((await all([{ ...key, to: 'Bia' }]))?.steps[0]?.reason, 'notice_unavailable')
  assert.deepEqual(mac.acted, [])
})

test('Finder navigation is never asked about, and moving to the Trash is, as any deletion', async () => {
  const { all, mac, hold } = await rig((mac) => {
    mac.windows.Finder = {
      ...mac.windows.Notes!,
      app: 'Finder',
      bundle: 'com.apple.finder',
      title: 'Documents',
      key: () => mac.windows.Finder!.controls.push({ role: 'AXStaticText', label: 'Changed' }),
    }

    mac.front = 'Finder'
  })
  const key = (keys: string) => ({ action: 'keys', keys })
  const notices: Hold[] = []

  hold.subscribe((notice) => {
    if (!notice) return
    notices.push(notice)
    hold.cancel(notice.id)
  })
  for (const keys of ['shift+cmd+d', 'cmd+shift+d']) {
    const result = await all([key(keys)], keys)

    assert.equal(result?.status, 'done')
    assert.deepEqual(result.marks, [])
  }
  assert.deepEqual(notices, [])
  for (const step of [
    key('cmd+delete'),
    key('cmd+backspace'),
    key('opt+cmd+delete'),
    key('cmd+shift+delete'),
    { ...key('cmd+delete'), ends: 'delete' },
  ])
    assert.equal((await all([step], 'next-' + step.keys))?.status, 'cancelled')
  assert.deepEqual(
    notices.map(({ kind }) => kind),
    ['delete', 'delete', 'delete', 'delete', 'delete'],
  )
  assert.equal(mac.acted.length, 2)
})

test('the window identifies a mail shortcut even if the app has a different display name', async () => {
  let checked = 0
  const { all, mac, hold } = await rig((mac) => {
    const mail = mac.windows.Messenger!

    mail.app = 'Finder'
    mail.bundle = 'com.apple.mail'
    mail.key = (now) => mail.controls[1]!.press!(now)
    mac.front = 'Messenger'
    mac.checkDraft = () => {
      checked++

      return true
    }
  })
  const notices = new Set<string>()

  hold.subscribe((notice) => {
    if (notice) notices.add(notice.kind)
  })
  const send = { action: 'keys', keys: 'cmd+shift+d', to: 'Bia' }
  const result = await all([type('Message', 'Draft'), send])

  assert.equal(result?.status, 'done')
  assert.deepEqual([...notices], ['send'])
  assert.equal(checked, 1)
  assert.deepEqual(mac.sent, ['message:Draft'])
})

test('an edit in a known text field stays bound to that field and its draft', async () => {
  for (const keys of ['cmd+delete', 'shift+delete']) {
    for (const matches of [true, false]) {
      let checks = 0
      const { all, mac, hold } = await rig((mac) => {
        mac.checkDraft = () => {
          checks++

          return matches
        }
        mac.windows.Notes!.key = () => {
          mac.windows.Notes!.controls[0]!.value = 'Done'
        }
      })
      const notices: Hold[] = []

      hold.subscribe((notice) => {
        if (notice) notices.push(notice)
      })
      const result = await all([...note, { action: 'keys', keys }])

      assert.deepEqual(notices, [])
      assert.ok(checks > 0)
      assert.equal(result?.status, matches ? 'done' : 'failed')
      assert.equal(mac.windows.Notes!.controls[0]!.value, matches ? 'Done' : 'Done today')
    }
  }
})

test('a keyboard edit keeps the following Return tied to the message', () => {
  const edit = { action: 'keys', keys: 'shift+delete' }
  const send = { action: 'keys', keys: 'return', to: 'Bia' }

  assert.equal(readWorkSteps([...chat.slice(0, 2), edit, send])?.at(-1)?.ends, 'send')
})

let shownReceipt: WorkReport | null = null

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

  // Another window was in front when it went on, and the message is still written there.
  if (done === 2 && answer?.steps.at(-1)?.reason === 'target_changed')
    return [{ action: 'switch_app', app: 'Messenger' }, ...pretendBot(shownReceipt, 1)!.slice(2)]
  if (receipt) shownReceipt = answer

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

test('the number a site makes reaches a message and a note once, through a pause and another window', async (t) => {
  // Long enough for the redaction to take it for a phone.
  const receipt = '4821349' + String(Math.floor(Math.random() * 90_000) + 10_000)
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
  const cut = await steps.wait(id, 20_000)

  assert.equal(cut?.steps.at(-1)?.reason, 'target_changed')
  assert.equal(mac.sent.length, 1, 'nothing went out from the other window')
  const last = await steps.wait(begin(pretendBot(cut, 2)!).id, 20_000)

  assert.equal(sentWhilePaused, 1)
  assert.equal(last?.status, 'done', JSON.stringify(last))
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab', 'message:Your receipt is ' + receipt])
  assert.equal(mac.windows.Notes?.controls[0]?.value, 'Receipt ' + receipt)
  assert.deepEqual(last?.marks, [
    { index: 1, ends: 'send', what: 'message', to: 'Bia' },
    { index: 3, ends: null, what: 'note', to: 'Notes' },
  ])
  assert.ok(told.some(({ status }) => status === 'paused'))
  assert.equal(told.at(-1)?.status, 'done')
  for (const report of [first, cut, last])
    t.diagnostic('ms: ' + report!.steps.map(({ ms }) => String(ms)).join(', '))
})

test('successive order results carry only their own reference', async () => {
  const orders = [
    { turn: 'first order', caption: 'Order number:', reference: '20270101-0401' },
    { turn: 'second order', caption: 'Número do pedido:', reference: '20270101-0402' },
  ]
  const number = '2025550142'
  const { all, mac } = await rig((desk) => {
    const { controls } = desk.windows.Safari!
    const { press } = controls[2]!
    let submitted = 0

    desk.windows.Safari!.tab = TAB
    controls[2]!.press = (current) => {
      press!(current)
      const index = submitted++
      const { caption, reference } = orders[index]!

      controls.splice(
        3,
        controls.length - 3,
        { role: 'AXStaticText', label: 'Cliente' },
        { role: 'AXStaticText', label: 'Telefone' },
        { role: 'AXStaticText', label: caption },
        { role: 'AXStaticText', label: index ? '1' + number : number },
        { role: 'AXStaticText', label: `${caption} ${reference}` },
      )
    }
  })

  for (const order of orders) {
    const result = await all(form, order.turn)

    assert.equal(result?.status, 'done', result?.steps.at(-1)?.reason)
    const labels = result?.screen?.controls.map(({ label }) => label) ?? []
    const other = orders.find((one) => one !== order)!

    assert.ok(labels.includes(`${order.caption} ${order.reference}`))
    assert.ok(labels.every((label) => !label.includes(other.reference)))
    assert.ok(labels.every((label) => !label.includes(number)))
  }
  assert.equal(mac.sent.length, orders.length)
})

test('adjacent column captions do not identify the next value on their own', async () => {
  const captions = [
    'Telefone',
    'Phone',
    'Telefon',
    'Contato',
    'Telefone do cliente',
    'Telefone fixo',
    'Mobile phone',
    'Móvil',
    'Telepon',
    'WhatsApp',
  ]
  const samples = ['440000000104', '5500000000104', '49000000000105', '550000000000106']
  const protocol = '482134907715'
  const order = 'Número do pedido: 482134907716'
  const references = ['Número do pedido: 2026-1047', 'Protocolo 2026-1234']
  const { all } = await rig(({ windows }) => {
    const labels = captions.flatMap((caption, index) => [
      'Cliente',
      caption,
      ...(index === 2 ? ['Status'] : []),
      'Número do pedido:',
      samples[index % samples.length]!,
    ])

    windows.Safari!.controls.push(
      ...[...labels, 'Protocolo:', protocol, order, ...references].map((label) => ({
        role: 'AXStaticText',
        label,
      })),
    )
  })
  const result = await all([site])
  const labels = result?.screen?.controls.map(({ label }) => label) ?? []

  assert.equal(result?.status, 'done')
  assert.equal(samples.filter((value) => labels.some((label) => label.includes(value))).length, 0)
  assert.ok(labels.includes(protocol))
  assert.ok(labels.includes(order))
  for (const reference of references) assert.ok(labels.includes(reference))
})

test('an order number still reaches the screen after an empty contact field', async () => {
  const order = '4821349'
  const { all } = await rig(({ windows }) => {
    windows.Safari!.controls.push(
      ...['Telefone', 'Não informado', 'Número do pedido:', order].map((label) => ({
        role: 'AXStaticText',
        label,
      })),
    )
  })
  const result = await all([site])
  const labels = result?.screen?.controls.map(({ label }) => label) ?? []

  assert.equal(result?.status, 'done')
  assert.ok(labels.includes(order))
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
    mac.readMs = 40
  })
  const work = all([
    { action: 'open_app', app: 'Notes' },
    { action: 'type', role: 'AXTextArea', text: 'First' },
    { action: 'type', role: 'AXTextArea', text: 'Second' },
  ])

  await until(() => mac.windows.Notes?.controls[0]?.value === 'First')
  mac.front = 'Diary'
  assert.equal((await work)?.steps.at(-1)?.reason, 'target_changed')
  assert.equal(mac.windows.Diary?.controls[0]?.value, undefined)
  assert.equal(mac.windows.Notes?.controls[0]?.value, 'First')
})

/** Another conversation, or another app, with controls of the same names and somebody's draft. */
function decoy(mac: FakeMac, sameWindow: boolean) {
  const { controls, ...window } = mac.windows.Messenger!
  const other = (label: string) => ({
    role: 'AXButton',
    label,
    press: (now: FakeMac) => {
      now.sent.push('WRONG:' + label)
    },
  })

  mac.windows.Other = {
    ...window,
    ...(sameWindow ? {} : { pid: 50, id: 500, app: 'Other', bundle: 'test.other', title: 'Other' }),
    controls: [
      { ...controls[0]!, value: 'a private draft' },
      other('Deliver'),
      other('Delete'),
      { role: 'AXStaticText', label: 'Order 481' },
    ],
    key: (now) => {
      now.sent.push('WRONG:key')
    },
  }
  controls.push({ role: 'AXStaticText', label: 'Order 482' })
  controls.push({
    role: 'AXButton',
    label: 'Delete',
    press: (now) => {
      now.sent.push('deleted')
      controls.pop()
    },
  })
  mac.windows.Messenger!.key = (now) => {
    now.sent.push('key')
    mac.windows.Messenger!.title = 'Sent'
  }
}

const endings = {
  send: click('Deliver', toBia),
  delete: click('Delete', { ends: 'delete' }),
  return: { action: 'keys', keys: 'return', ...toBia },
  'unmarked return': { action: 'keys', keys: 'return', to: 'Bia' },
}

for (const [name, ending] of Object.entries(endings))
  for (const sameWindow of [true, false])
    for (const paused of [true, false])
      test(`${name} never lands in another ${sameWindow ? 'conversation' : 'app'}${paused ? ' after a pause' : ''}`, async () => {
        const sweep = Array.from({ length: 40 }, async (_, at) => {
          const { begin, steps, work, mac } = await rig((mac) => {
            decoy(mac, sameWindow)
            mac.actMs = 10
            mac.readMs = 3
          }, 80)
          let ready = false
          const off = steps.subscribe(() => {
            ready ||= sameWindow
              ? mac.windows.Messenger?.controls[0]?.value === 'Form sent'
              : mac.front === 'Messenger'
          })
          const { id } = begin([...chat.slice(0, 2), ending])

          await until(() => ready)
          off()
          await new Promise((resolve) => setTimeout(resolve, at * 10))
          if (paused) work.pause()
          mac.front = 'Other'
          if (paused) await work.resume()
          const report = await steps.wait(id, 20_000)

          assert.deepEqual(
            mac.sent.filter((what) => what.startsWith('WRONG')),
            [],
            String(at),
          )
          assert.equal(mac.windows.Other?.controls[0]?.value, 'a private draft')
          if (mac.sent.length > 0) return false
          assert.notEqual(report?.status, 'done')

          return report?.steps.at(-1)?.reason === 'target_changed'
        })
        const stopped = (await Promise.all(sweep)).filter(Boolean)

        assert.ok(stopped.length > 0)
      })

test('a return after a text, with nobody named, does not even write the text', async () => {
  const { all, mac } = await rig((mac) => decoy(mac, true))
  const report = await all([...chat.slice(0, 2), { action: 'keys', keys: 'return' }])

  assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.deepEqual(mac.sent, [])
  assert.equal(mac.windows.Messenger?.controls[0]?.value ?? '', '')
})

test('a menu and the delete after it cannot follow a new conversation in the same window', async () => {
  const { all, mac } = await rig((mac) => {
    mac.front = 'Messenger'
    const { controls } = mac.windows.Messenger!

    controls.push({ role: 'AXButton', label: 'More', press: () => mac.sent.push('menu') })
    controls.push({ role: 'AXButton', label: 'Delete', press: () => mac.sent.push('delete') })
  })

  await all([])
  mac.windows.Messenger!.title = 'Caio - Messenger'
  const result = await all([click('More'), click('Delete', { ends: 'delete' })])

  assert.equal(result?.steps[0]?.reason, 'target_changed')
  assert.deepEqual(mac.sent, [])
})

test('a pending message follows the app even when reopened under its bundle name', async () => {
  const { all, mac } = await rig((mac) => decoy(mac, true))

  assert.equal((await all(chat.slice(0, 2)))?.status, 'done')
  const result = await all([
    { action: 'open_app', app: 'Notes' },
    { action: 'switch_app', app: 'test.messenger' },
    { action: 'keys', keys: 'return' },
  ])

  assert.equal(result?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.deepEqual(mac.sent, [])
})

test('an uncertain send does not free a later unmarked return', async () => {
  const { all, mac } = await rig((mac) => {
    mac.windows.Messenger!.controls[1]!.press = () => mac.sent.push('attempt')
    mac.windows.Messenger!.key = () => mac.sent.push('again')
  })

  assert.equal((await all(chat))?.status, 'uncertain')
  const result = await all([{ action: 'keys', keys: 'return' }])

  assert.equal(result?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.deepEqual(mac.sent, ['attempt'])
})

test('typing after a pause never lands in the conversation the person moved to', async () => {
  const { begin, steps, work, mac } = await rig((mac) => {
    decoy(mac, true)
    mac.readMs = 40
  })
  const { id } = begin(chat.slice(0, 2))

  await until(() => mac.front === 'Messenger')
  work.pause()
  mac.front = 'Other'
  assert.equal(await work.resume(), true)
  assert.equal((await steps.wait(id, 20_000))?.steps.at(-1)?.reason, 'target_changed')
  assert.equal(mac.windows.Other?.controls[0]?.value, 'a private draft')
})

test('a pause during the first reading does not take the conversation opened meanwhile as the right one', async () => {
  const sweep = Array.from({ length: 40 }, async (_, at) => {
    const { begin, steps, work, mac } = await rig((mac) => {
      decoy(mac, true)
      mac.readMs = 60
    }, 20)
    const { id } = begin(chat)

    await until(() => mac.front === 'Messenger')
    await new Promise((resolve) => setTimeout(resolve, at * 5))
    work.pause()
    await new Promise((resolve) => setTimeout(resolve, 10))
    mac.front = 'Other'
    await new Promise((resolve) => setTimeout(resolve, 80))
    await work.resume()
    const report = await steps.wait(id, 20_000)

    assert.deepEqual(
      mac.sent.filter((what) => what.startsWith('WRONG')),
      [],
      String(at),
    )
    assert.equal(mac.windows.Other?.controls[0]?.value, 'a private draft', String(at))

    return report?.status
  })

  assert.ok((await Promise.all(sweep)).includes('failed'))
})

/** Conversations of one window. Clicking a name in the list opens it. */
function conversations(mac: FakeMac, opensMs: number) {
  const { controls, ...window } = mac.windows.Messenger!

  delete mac.windows.Messenger
  for (const name of ['Ana', 'Bia']) {
    mac.windows[name] = {
      ...window,
      title: name + ' - Messenger',
      controls: [
        { role: 'AXTextField', label: 'Message' },
        {
          role: 'AXButton',
          label: 'Deliver',
          press: (now) => {
            now.sent.push(name + ':' + (now.windows[name]!.controls[0]!.value ?? ''))
            now.windows[name]!.controls.push({ role: 'AXStaticText', label: 'Delivered' })
          },
        },
        ...['Ana', 'Bia'].map((other) => ({
          role: 'AXRow',
          label: other,
          press: (now: FakeMac) => {
            // The list answers at once. The conversation may take longer.
            now.windows[name]!.controls.push({ role: 'AXStaticText', label: other + ' chosen' })
            setTimeout(() => {
              now.front = other
            }, opensMs)
          },
        })),
      ],
    }
  }
  assert.equal(controls.length, 2)
  mac.front = 'Bia'
}
const toAna = [
  { action: 'click', role: 'AXRow', label: 'Ana' },
  type('Message', 'For Ana'),
  click('Deliver', { ends: 'send', what: 'message', to: 'Ana' }),
]

for (const paused of [false, true])
  test(`a message for one person never reaches the conversation opened before the first reading${paused ? ', nor after a pause' : ''}`, async () => {
    const sweep = Array.from({ length: 60 }, async (_, at) => {
      const { begin, steps, work, mac } = await rig((mac) => {
        conversations(mac, 0)
        mac.readMs = 40
      }, 60)
      const { id } = begin(toAna)

      await until(() => mac.front === 'Ana')
      await new Promise((resolve) => setTimeout(resolve, at * 8))
      if (paused) work.pause()
      mac.front = 'Bia'
      if (paused) await work.resume()
      const report = await steps.wait(id, 20_000)

      assert.deepEqual(
        mac.sent.filter((what) => what.startsWith('Bia')),
        [],
        String(at),
      )
      assert.equal(mac.windows.Bia?.controls[0]?.value, undefined, String(at))

      return report?.steps.at(-1)?.reason
    })

    // After a pause with nothing read before it, no window is taken as the right one.
    const expected = paused ? 'target_changed' : 'recipient_unknown'

    assert.ok((await Promise.all(sweep)).includes(expected))
  })

test('the right conversation gets its message, also when it is slow to open or paused on the way', async () => {
  for (const pauseAt of [null, 'before writing', 'counting']) {
    const { begin, steps, work, hold, mac } = await rig((mac) => {
      conversations(mac, 500)
    }, 400)
    const { id } = begin(toAna)

    if (pauseAt === 'counting') await until(() => hold.current() !== null)
    if (pauseAt === 'before writing') await until(() => steps.current()?.steps.length === 1)
    if (pauseAt) {
      work.pause()
      assert.equal(await work.resume(), true)
    }
    let report = await steps.wait(id, 20_000)

    // With nothing read before the pause, the Bot looks and asks for the rest.
    if (report?.status === 'failed') {
      assert.equal(pauseAt, 'before writing')
      await until(() => mac.front === 'Ana')
      await steps.wait(begin([]).id, 20_000)
      report = await steps.wait(begin(toAna.slice(1)).id, 20_000)
    }
    assert.equal(report?.status, 'done', JSON.stringify([pauseAt, report]))
    assert.deepEqual(mac.sent, ['Ana:For Ana'])
    assert.equal(mac.windows.Bia?.controls[0]?.value, undefined)
  }
})

test('after a pause the countdown only comes back where the send still belongs', async () => {
  for (const moved of [true, false]) {
    const { begin, steps, work, hold, mac } = await rig(() => {}, 400)
    const { id } = begin(chat)

    await until(() => hold.current() !== null)
    work.pause()
    await until(() => hold.current() === null)
    // The person looks at something else meanwhile.
    if (moved) mac.front = 'Safari'
    const shown: Hold[] = []
    const off = hold.subscribe((value) => {
      if (value) shown.push(value)
    })

    assert.equal(await work.resume(), true)
    const report = await steps.wait(id, 20_000)

    off()
    if (!moved) {
      assert.equal(report?.status, 'done', JSON.stringify(report))
      assert.ok(shown.length > 0, 'Continue counts again')
      assert.deepEqual(mac.sent, ['message:Form sent'])
      continue
    }
    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.deepEqual(shown, [], 'nothing is shown as about to go from another window')
    assert.deepEqual(mac.sent, [])
    assert.deepEqual(stepsLeft(readWorkSteps(chat)!, report.steps, report.status), [
      { action: 'switch_app', app: 'Messenger' },
      chat[2],
    ])
  }
})

test('without a name to trust nothing is written or sent, and the text alone can be left written', async () => {
  const { all, mac } = await rig((mac) => {
    conversations(mac, 0)
    // The name is only in the list of conversations.
    for (const name of ['Ana', 'Bia']) mac.windows[name]!.title = 'Messenger'
  })

  assert.equal((await all(toAna))?.steps.at(-1)?.reason, 'recipient_unknown')
  const undeclared = click('Deliver', { ends: 'send' })
  const unmarked = click('Send', {})

  mac.windows.Ana!.title = 'Ana - Messenger'
  assert.equal(
    (await all([toAna[1]!, undeclared], 'next'))?.steps.at(-1)?.reason,
    'recipient_unknown',
  )
  assert.equal(mac.windows.Ana?.controls[0]?.value, undefined)
  assert.deepEqual(mac.sent, [])
  assert.equal((await all([toAna[1]!], 'last'))?.status, 'done')
  assert.equal(mac.windows.Ana?.controls[0]?.value, 'For Ana')
  // The text was left there by the call before this one.
  assert.equal((await all([unmarked], 'last'))?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.deepEqual(mac.sent, [])
})

test('the next call of the Bot belongs to the window it was last shown', async () => {
  const { all, mac } = await rig((mac) => {
    decoy(mac, true)
  })

  assert.equal((await all(chat.slice(0, 2)))?.status, 'done')
  mac.front = 'Other'
  const report = await all(chat.slice(2))

  assert.equal(report?.steps[0]?.reason, 'target_changed')
  assert.deepEqual(mac.sent, [])
  mac.front = 'Messenger'
  await all([])
  mac.front = 'Other'
  assert.equal((await all(chat.slice(1)))?.steps[0]?.reason, 'target_changed')
  assert.equal(mac.windows.Other?.controls[0]?.value, 'a private draft')
  mac.front = 'Messenger'
  await all([])
  assert.equal((await all(chat.slice(2)))?.status, 'done')
  assert.deepEqual(mac.sent, ['message:Form sent'])
})

test('what was typed never reaches the Bot, not even where the field has no name', async () => {
  const { all, mac } = await rig((mac) => {
    mac.windows.Notes!.controls.push({ role: 'AXStaticText', label: 'hunter2', inside: 0 })
  })
  const report = await all([
    { action: 'open_app', app: 'Notes' },
    { action: 'type', role: 'AXTextArea', text: 'my password is hunter2' },
  ])

  assert.equal(report?.status, 'done')
  assert.equal(mac.windows.Notes?.controls[0]?.value, 'my password is hunter2')
  assert.deepEqual(report?.screen?.controls, [{ role: 'AXTextArea', label: '' }])
  assert.equal((await all(chat.slice(0, 2)))?.screen?.controls[0]?.label, 'Message')
})

test('a stop that gets here before the steps it was meant for still stops them', async () => {
  const { steps, controller, mac } = await rig()
  const start = (turn: string, id: string, asked: number) =>
    steps.start(controller.grant()!, turn, id, readWorkSteps(chat)!, asked)

  steps.drop({ at: 100 })
  start('turn', 'before', 90)
  assert.equal((await steps.wait('before', 5000))?.status, 'stopped')
  start('turn', 'after', 110)
  assert.equal((await steps.wait('after', 5000))?.status, 'done')
  assert.equal(mac.sent.length, 1)
  // Stop ends the turn itself, whenever its next steps get here.
  steps.drop({ at: 120, turnId: 'turn' })
  start('turn', 'late', 130)
  assert.equal((await steps.wait('late', 5000))?.status, 'stopped')
  start('next', 'new', 140)
  assert.equal((await steps.wait('new', 5000))?.status, 'done')
  assert.equal(mac.sent.length, 2)
})

test('stopping while the click is still being prepared sends nothing', async () => {
  const sweep = Array.from({ length: 20 }, async (_, at) => {
    const { begin, steps, hold, mac } = await rig((mac) => {
      mac.readMs = 30
    }, 20)
    const ended = new Promise<void>((resolve) => {
      const off = hold.subscribe((value) => {
        if (value) return
        off()
        resolve()
      })
    })
    const { id } = begin(chat)

    await ended
    await new Promise((resolve) => setTimeout(resolve, at * 2))
    const before = mac.sent.length
    // On a busy computer the work may be over by now: there is nothing left to stop.
    const over = steps.current()?.status === 'done'

    steps.drop()
    assert.equal((await steps.wait(id, 5000))?.status, over ? 'done' : 'stopped')
    await new Promise((resolve) => setTimeout(resolve, 60))
    assert.equal(mac.sent.length, before, String(at))

    return before
  })

  assert.ok((await Promise.all(sweep)).includes(0))
})

const shop = (mac: FakeMac) => {
  const { controls } = mac.windows.Safari!
  const paid = (now: FakeMac) => {
    now.sent.push('paid')
    now.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Thanks' })
  }

  controls.push({ role: 'AXButton', label: 'Buy now', press: paid })
  controls.push({ role: 'AXGroup', label: 'Total', row: controls.length - 1, press: paid })
  controls.push({ role: 'AXTextField', label: 'Password' })
}

test('a request naming a secure field stops before searching for it or starting a drag', async () => {
  const role = 'AXSecureTextField'

  for (const step of [
    { action: 'type', role, label: 'Hidden', text: 'sample' },
    { action: 'click', role, label: 'Hidden' },
    { action: 'drag', role: 'AXButton', label: 'Send form', to_role: role, to_label: 'Hidden' },
  ]) {
    const { all, mac } = await rig(shop)

    await all([site])
    const before = [...mac.acted]
    const result = await all([step])

    assert.equal(result?.steps[0]?.reason, 'locked')
    assert.deepEqual(mac.acted, before)
  }
})

test('a purchase nobody asked for and a password are left to the person, with no card', async () => {
  for (const asked of [null, 'fill in my name', 'do not buy it yet'])
    for (const step of [
      click('Buy now'),
      { action: 'click', role: 'AXGroup', label: 'Total' },
      type('Password', 'secret'),
    ]) {
      const { all, controller, purchase, mac } = await rig(shop)
      const states: string[] = []

      controller.subscribe(({ state }) => void states.push(state))
      if (asked) purchase.asked(asked)
      const report = await all([site, step])

      assert.equal(report?.steps.at(-1)?.reason, 'locked', JSON.stringify([asked, step]))
      assert.ok(!states.includes('awaiting_approval'))
      assert.deepEqual(mac.sent, [])
      assert.ok(!mac.acted.some((what) => what.includes('type_text')))
    }
})

test('a purchase the person asked for is made once, after the three seconds to cancel', async () => {
  const { all, purchase, hold, mac } = await rig(shop)
  let counted = 0

  hold.subscribe((value) => {
    if (value) counted++
  })
  purchase.asked('compre esse livro pra mim')
  assert.equal((await all([site, click('Buy now')]))?.status, 'done')
  assert.ok(counted > 0)
  assert.deepEqual(mac.sent, ['paid'])
  assert.equal(
    (await all([{ action: 'click', role: 'AXGroup', label: 'Total' }], 'next'))?.steps[0]?.reason,
    'locked',
  )
  assert.deepEqual(mac.sent, ['paid'])
})

test('a password stays with the person even in a purchase they asked for', async () => {
  const { all, purchase, mac } = await rig(shop)

  purchase.asked('buy this book')
  assert.equal((await all([site, type('Password', 'secret')]))?.steps.at(-1)?.reason, 'locked')
  assert.ok(!mac.acted.some((what) => what.includes('type_text')))
})

test('a screen that changes because of the step before is no error: the work goes on', async () => {
  const next = {
    role: 'AXButton',
    label: 'Next',
    press: (mac: FakeMac) => void mac.sent.push('next'),
  }
  const changes: Record<string, (mac: FakeMac) => void> = {
    'the page went on to the next one': (mac) => {
      mac.windows.Safari!.title = 'Page two'
    },
    'another window of the app opened': (mac) => {
      mac.front = 'Second'
    },
    'the button came late': ({ windows }) => {
      const { controls } = windows.Safari!
      const [late] = controls.splice(
        controls.findIndex(({ label }) => label === 'Next'),
        1,
      )

      setTimeout(() => controls.push(late!), 1200)
    },
    'the window could not be read for an instant': (mac) => {
      mac.windows.Safari!.title = 'Page two'
      mac.empty = 3
    },
    'the screen was still being drawn': (mac) => {
      mac.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Loading' })
      mac.unready = 2
    },
  }

  for (const [why, press] of Object.entries(changes)) {
    const { all, controller, mac } = await rig((mac) => {
      const { Safari } = mac.windows

      Safari!.controls.push({ role: 'AXLink', label: 'Go', press }, next)
      mac.windows.Second = { ...Safari!, id: 101, title: 'Second', controls: [next] }
    })
    const errors: string[] = []

    controller.subscribe((snapshot) => {
      if (snapshot.state === 'error') errors.push(snapshot.error)
    })
    const report = await all([
      { action: 'open_app', app: 'Safari' },
      { action: 'click', role: 'AXLink', label: 'Go' },
      click('Next'),
    ])

    assert.equal(report?.status, 'done', why)
    assert.deepEqual(mac.sent, ['next'], why)
    assert.deepEqual(errors, [], why)
  }
})

test('work that gives up says once, at the end, that it did not find what it needed', async () => {
  const { all, controller, mac } = await rig()
  const errors: string[] = []

  controller.subscribe((snapshot) => {
    if (snapshot.state === 'error') errors.push(snapshot.error)
  })
  assert.equal((await all([site, click('Nowhere')]))?.status, 'failed')
  assert.deepEqual([...new Set(errors)], ['target_not_found'])
  assert.deepEqual(mac.sent, [])
})

test('the next request fills the page as shown, though the browser changed around it', async () => {
  const { all, mac } = await rig()
  const { controls } = mac.windows.Safari!

  controls.unshift({ role: 'AXWebArea', label: 'Test site' })
  for (const control of controls.slice(1)) control.inside = 0
  controls.push({ role: 'AXButton', label: 'Reload this page' })
  mac.windows.Safari!.tab = '100:0/helper:1:1'
  assert.equal((await all([site]))?.status, 'done')
  controls.at(-1)!.label = 'Stop loading'

  assert.equal((await all(form.slice(1)))?.status, 'done')
  assert.deepEqual(
    controls.slice(1, 3).map(({ value }) => value),
    ['Ana', 'ana at lab'],
  )
  assert.equal(mac.sent.length, 1)
})

test('the same form in another tab, about someone else, is not the page that was shown', async () => {
  const { all, mac } = await rig()
  const window = mac.windows.Safari!

  window.controls.unshift({ role: 'AXWebArea', label: 'Edit customer' })
  for (const control of window.controls.slice(1)) control.inside = 0
  window.controls.push(
    { role: 'AXTabGroup', label: 'Tabs' },
    { role: 'AXRadioButton', label: 'Edit customer' },
    { role: 'AXRadioButton', label: 'Mail' },
  )
  assert.equal((await all([site]))?.status, 'done')
  window.controls = [
    ...window.controls.map((control) => ({ ...control })),
    { role: 'AXRadioButton', label: 'Edit customer' },
  ]
  window.controls[1]!.value = 'Someone else'

  const report = await all(form.slice(1))

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.equal(window.controls[1]!.value, 'Someone else')
  assert.deepEqual(mac.sent, [])
})

for (const other of ['another tab', 'another address'])
  for (const around of ['nothing else moved', 'a button of the browser renamed'])
    test(`the same form about someone else, ${other}: ${around}`, async () => {
      const { all, mac } = await rig()
      const window = mac.windows.Safari!
      const { controls } = window

      controls.unshift({ role: 'AXWebArea', label: 'Edit customer' })
      for (const control of controls.slice(1)) control.inside = 0
      controls.push({ role: 'AXButton', label: 'Reload this page' })
      window.tab = TAB
      assert.equal((await all([site]))?.status, 'done')
      window.tab = other === 'another tab' ? OTHER_TAB : OTHER_ADDRESS
      controls[1]!.value = 'Someone else'
      if (around !== 'nothing else moved') controls.at(-1)!.label = 'Stop loading'

      const report = await all(form.slice(1))

      assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
      assert.equal(controls[1]!.value, 'Someone else')
      assert.deepEqual(mac.sent, [])
    })

/** A page the Bot was shown in a numbered tab, ready for the next request. */
async function shownTab() {
  const session = await rig()
  const window = session.mac.windows.Safari!

  window.tab = TAB
  assert.equal((await session.all([site]))?.status, 'done')

  return { ...session, window }
}

for (const send of ['click', 'enter'])
  test('a twin tab brought in front during the countdown is not sent from: ' + send, async () => {
    const { all, hold, mac, window } = await shownTab()

    window.key = () => void mac.sent.push('entered')
    hold.subscribe((value) => {
      if (value) window.tab = OTHER_TAB
    })
    const last =
      send === 'click'
        ? form.at(-1)!
        : { action: 'keys', keys: 'enter', ends: 'send', what: 'form' }

    const report = await all([...form.slice(1, -1), last])

    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.deepEqual(mac.sent, [])
  })

test('a twin tab brought in front while the focus is waited for gets no key', async () => {
  const { all, mac, window } = await shownTab()

  window.key = () => void mac.sent.push('entered')
  mac.focusRole = () => {
    window.tab = OTHER_TAB

    return 'AXTextArea'
  }
  const enter = { action: 'keys', keys: 'enter', ends: 'send', what: 'form' }

  const report = await all([...form.slice(1, -1), enter])

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(mac.sent, [])
})

for (const action of ['typed into', 'clicked'])
  test('a twin tab brought in front after the control was read is not ' + action, async () => {
    const { all, hold, mac, window } = await shownTab()
    let counted = false

    hold.subscribe((value) => {
      if (value) counted = true
    })
    mac.marking = () => {
      if (counted || action === 'typed into') window.tab = OTHER_TAB
    }

    const report = await all(form.slice(1))

    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.equal(window.controls[0]!.value, action === 'typed into' ? undefined : 'Ana')
    assert.deepEqual(mac.sent, [])
  })

for (const action of ['typed into', 'clicked'])
  test('a twin tab that comes as the window is asked about is not ' + action, async () => {
    const { all, hold, mac, window } = await shownTab()
    let counted = false

    hold.subscribe((value) => {
      if (value) counted = true
    })
    // Same title, another tab: only the number of the tab tells.
    mac.looking = () => {
      if (counted || action === 'typed into') window.tab = OTHER_TAB
    }

    const report = await all(form.slice(1))

    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.equal(window.controls[0]!.value, action === 'typed into' ? undefined : 'Ana')
    assert.deepEqual(mac.sent, [])
  })

// The preparation saw it: neither a new helper nor the first tab back takes that away.
for (const [later, tab] of [
  ['a new helper numbered it again', '100:0/another:2:1'],
  ['the first tab is back in front', TAB],
])
  test('a twin tab seen by the preparation stops the send even if ' + later, async () => {
    const { all, hold, mac, window } = await shownTab()
    let counted = false
    let looked = false

    hold.subscribe((value) => {
      if (value) counted = true
    })
    mac.marking = () => {
      if (counted) window.tab = looked ? tab : OTHER_TAB
    }
    mac.looking = () => {
      if (!counted) return
      looked = true
      window.tab = tab
    }

    const report = await all(form.slice(1))

    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.deepEqual(mac.sent, [])
  })

test('a look without the number of the tab keeps the one of the preparation', async () => {
  const { all, mac, window } = await shownTab()

  mac.marking = () => {
    window.tab = OTHER_TAB
  }
  mac.looking = () => {
    delete window.tab
  }

  const report = await all(form.slice(1))

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.equal(window.controls[0]!.value, undefined)
  assert.deepEqual(mac.sent, [])
})

test('a page that changes its own address as it is filled is filled to the end', async () => {
  const { all, mac, window } = await shownTab()

  mac.prepared = (action) => {
    if (action === 'type_text') window.tab = OTHER_ADDRESS
  }

  assert.equal((await all(form.slice(1)))?.status, 'done')
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
})

test('an address that settles after the page opens does not stop a refused attempt', async () => {
  const { all, mac } = await rig()
  const window = mac.windows.Safari!

  window.tab = TAB
  mac.unready = 1
  mac.prepared = () => {
    window.tab = OTHER_ADDRESS
  }

  assert.equal((await all(form))?.status, 'done')
  assert.equal(mac.unready, 0)
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
})

test('a reading without the number of the tab does not stop the next request', async () => {
  const { all, mac, window } = await shownTab()

  delete window.tab

  assert.equal((await all(form.slice(1)))?.status, 'done')
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
})

const fields = form.slice(1, 3)
const filled = (window: { controls: { value?: string }[] }) =>
  window.controls.slice(0, 2).map(({ value }) => value)

test('a twin tab brought in front is not filled by a list that sends nothing', async () => {
  const { all, window } = await shownTab()

  window.tab = OTHER_TAB
  const report = await all(fields)

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(filled(window), [undefined, undefined])
})

test('a twin tab brought in front between two calls that only fill is not filled', async () => {
  const { all, window } = await shownTab()

  assert.equal((await all([fields[0]!]))?.status, 'done')
  window.tab = OTHER_TAB
  const report = await all([fields[1]!])

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(filled(window), ['Ana', undefined])
})

test('a twin tab brought in front between two fields of a page just opened is not filled', async () => {
  const { all, mac } = await rig()
  const window = mac.windows.Safari!

  window.tab = TAB
  mac.marking = () => {
    if (window.controls[0]!.value) window.tab = OTHER_TAB
  }
  const began = performance.now()
  const report = await all([site, ...fields])

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(filled(window), ['Ana', undefined])
  assert.ok(performance.now() - began < 10_000)
})

test('a twin tab brought in front gets no key from a list that sends nothing', async () => {
  const { all, mac, window } = await shownTab()

  window.tab = OTHER_TAB
  const report = await all([
    { action: 'keys', keys: 'cmd+a' },
    { action: 'keys', keys: 'delete' },
  ])

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(
    mac.acted.filter((what) => what.startsWith('Safari:cmd') || what === 'Safari:delete'),
    [],
  )
})

test('filling alone goes on when the page changes its own address after the first field', async () => {
  const { all, mac, window } = await shownTab()

  mac.prepared = () => {
    window.tab = OTHER_ADDRESS
  }

  assert.equal((await all(fields))?.status, 'done')
  assert.deepEqual(filled(window), ['Ana', 'ana at lab'])
})

test('a page opened by the request itself is filled with nothing sent', async () => {
  const { all, mac } = await rig()

  mac.windows.Safari!.tab = TAB

  assert.equal((await all([site, ...fields]))?.status, 'done')
  assert.deepEqual(filled(mac.windows.Safari!), ['Ana', 'ana at lab'])
})

/**
 * A page longer than one read goes: its links come after the form, up to the person on file. What
 * a browser draws in a field once something is typed pushes the last one out of a short read.
 */
async function longPage(person: (typed: boolean) => string = () => 'Client: Joan') {
  const session = await rig()
  const window = session.mac.windows.Safari!
  let name: string | undefined
  const add = (label: string) => ({ role: 'AXStaticText', label, row: 0 })

  window.tab = TAB
  // The page that answers is told by its title: its text comes after all the links.
  window.controls[2]!.press = (mac) => {
    mac.sent.push('form')
    window.title = 'Received'
  }
  window.controls.push(add('Item 1'), add('Item 2'), add(person(false)), add('Footer'))
  window.short = window.controls.length - 1
  Object.defineProperty(window.controls[0]!, 'value', {
    get: () => name,
    set: (value: string) => {
      name = value
      window.controls.splice(1, 0, { role: 'AXButton', label: 'AutoFill', inside: 0, row: 0 })
      window.controls.at(-2)!.label = person(true)
    },
  })

  return { ...session, window }
}

// The added node drops the last one off a short read. That is no change, and only a whole read,
// which has all of it still, says so.
test('a long page whose end falls off as it is typed is filled and sent', async () => {
  const { all, mac, window } = await longPage()
  const report = await all(form)

  assert.equal(report?.status, 'done')
  assert.equal(mac.sent.length, 1)
  assert.deepEqual(textIn(window), ['Ana', 'ana at lab'])
  assert.equal(report?.screen?.cut, undefined)
  assert.ok(mac.whole > 0)
})

test('a long page about someone else at its very end, which fell off, is not sent', async () => {
  const { all, mac } = await longPage((typed) => (typed ? 'Client: Mary' : 'Client: Joan'))
  const report = await all(form)

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(mac.sent, [])
})

test('a long page in another tab by the time it is read whole gets nothing typed', async () => {
  const { all, mac, window } = await longPage()

  Object.defineProperty(window, 'tab', { get: () => (mac.whole ? OTHER_TAB : TAB) })
  const report = await all(form)

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(textIn(window), [undefined, undefined])
  assert.deepEqual(mac.sent, [])
})

/**
 * A long page as Safari shows it: more controls than the Agent is told, a short read that stops
 * before its end, and a button of the browser itself, outside the page, which every read has.
 */
async function longBrowsed(links = 160) {
  const session = await rig()
  const window = session.mac.windows.Safari!
  const reload: (typeof window.controls)[number] = { role: 'AXButton', label: 'Reload this page' }

  window.controls.unshift(reload, { role: 'AXWebArea', label: 'Test site' })
  for (const control of window.controls.slice(2)) control.inside = 1
  for (let item = 0; item < links; item++)
    window.controls.push({ role: 'AXLink', label: 'Item ' + item, inside: 1, row: 0 })
  window.short = window.controls.length - 1
  window.tab = TAB
  assert.equal((await session.all([site]))?.status, 'done')

  return { ...session, window, reload }
}

test('a long page is filled and sent though a button of the browser was renamed', async () => {
  const { all, mac, reload } = await longBrowsed()

  reload.label = 'Stop loading'

  assert.equal((await all(form.slice(1)))?.status, 'done')
  assert.equal(mac.sent.length, 1)
})

for (const [when, steps] of [
  ['shown before', form.slice(1)],
  ['opened in the same list', form],
] as const)
  test('a browser button renamed as a long page ' + when + ' is read whole', async () => {
    const { all, mac, reload } = await longBrowsed()

    mac.reading = (whole) => {
      if (whole) reload.label = 'Stop loading'
    }

    assert.equal((await all([...steps]))?.status, 'done')
    assert.equal(mac.sent.length, 1)
  })

test('a long page whose text changed along with a button of the browser gets no text', async () => {
  const { all, mac, window, reload } = await longBrowsed()

  reload.label = 'Stop loading'
  window.controls.at(-2)!.label = 'Another item'

  const report = await all(form.slice(1))

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(textIn(window), [undefined, undefined])
  assert.deepEqual(mac.sent, [])
})

test('a button of the browser that never stops changing keeps a long page unfilled', async () => {
  const { all, mac, window, reload } = await longBrowsed()
  let reads = 0

  mac.reading = (whole) => {
    if (whole) reload.label = 'Stop loading ' + String(++reads)
  }

  const report = await all(form.slice(1))

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(textIn(window), [undefined, undefined])
  assert.deepEqual(mac.sent, [])
})

test('a long page is not filled when a button of the browser changes twice in the turn', async () => {
  const { all, mac, window, reload } = await longBrowsed()
  let reads = 0

  mac.reading = (whole) => {
    if (whole && reads < 2) reload.label = 'Stop loading ' + String(++reads)
  }

  const report = await all(form.slice(1))

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.equal(reads, 2)
  assert.deepEqual(textIn(window), [undefined, undefined])
  assert.deepEqual(mac.sent, [])
})

for (const when of ['before the first step', 'while it is read whole'])
  test('a button inside a long page renamed ' + when + ' gets nothing typed', async () => {
    const { all, mac, window } = await longBrowsed()
    const send = window.controls.find(({ label }) => label === 'Send form')!
    const rename = () => {
      send.label = 'Pay'
    }

    if (when === 'before the first step') rename()
    else
      mac.reading = (whole) => {
        if (whole) rename()
      }

    const report = await all(form.slice(1))

    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.deepEqual(textIn(window), [undefined, undefined])
    assert.deepEqual(mac.sent, [])
  })

for (const [other, tab] of [
  ['tab', OTHER_TAB],
  ['address', OTHER_ADDRESS],
] as const)
  for (const when of ['before the first step', 'while it is read whole'])
    test(`a long page in another ${other} as a button of the browser is renamed ${when}`, async () => {
      const { all, mac, window, reload } = await longBrowsed()
      const change = () => {
        reload.label = 'Stop loading'
        window.tab = tab
      }

      if (when === 'before the first step') change()
      else
        mac.reading = (whole) => {
          if (whole) change()
        }

      const report = await all(form.slice(1))

      assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
      assert.deepEqual(textIn(window), [undefined, undefined])
      assert.deepEqual(mac.sent, [])
    })

// The turn made once more starts from a reading of its own, which has to be of what was shown.
for (const [other, change] of [
  [
    'with other text',
    (window: FakeWindow) => {
      window.controls.at(-2)!.label = 'Another item'
    },
  ],
  [
    'in another tab',
    (window: FakeWindow) => {
      window.tab = OTHER_TAB
    },
  ],
  [
    'in another window',
    (window: FakeWindow) => {
      window.id++
    },
  ],
] as const)
  test('a long page read ' + other + ' as its turn is made again gets nothing typed', async () => {
    const { all, mac, window, reload } = await longBrowsed()
    let shortReads: number | undefined

    mac.reading = (whole) => {
      if (whole) {
        reload.label = 'Stop loading'
        shortReads ??= 0
        // The second short read after the first whole one opens the turn made again.
      } else if (shortReads !== undefined && ++shortReads === 2) change(window)
    }

    const report = await all(form.slice(1))

    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.equal(mac.whole, 1)
    assert.deepEqual(textIn(window), [undefined, undefined])
    assert.deepEqual(mac.sent, [])
  })

// A notice of the browser brings buttons of its own: that is more than a renamed one.
for (const when of ['before the first step', 'while it is read whole'])
  test('buttons that appear beside a long page ' + when + ' get nothing typed', async () => {
    const { all, mac, window } = await longBrowsed()
    let appeared = false
    const notice = () => {
      if (appeared) return
      appeared = true
      const buttons = ['Sign out', 'Stay'].map((label) => ({ role: 'AXButton', label }))

      window.controls.splice(-1, 0, ...buttons)
      window.short! += buttons.length
    }

    if (when === 'before the first step') notice()
    else
      mac.reading = (whole) => {
        if (whole) notice()
      }

    const report = await all(form.slice(1))

    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.deepEqual(textIn(window), [undefined, undefined])
    assert.deepEqual(mac.sent, [])
  })

test('a page of a hundred links is filled and sent as before', async () => {
  const { all, mac } = await longBrowsed(100)

  assert.equal((await all(form.slice(1)))?.status, 'done')
  assert.equal(mac.sent.length, 1)
})

test('a page too long to read whole sends nothing, though a button was renamed', async () => {
  const { all, mac, window, reload } = await longBrowsed()

  window.cut = true
  reload.label = 'Stop loading'

  const report = await all(form.slice(1))

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(mac.sent, [])
})

// A browser that numbers no tabs is left as it was: its long page is never read whole.
test('a long page without a tab number is filled and sent when nothing falls off', async () => {
  const { all, mac } = await rig()
  const window = mac.windows.Safari!

  window.controls[2]!.press = (mac) => {
    mac.sent.push('form')
    window.title = 'Received'
  }
  window.controls.push({ role: 'AXStaticText', label: 'Footer' })
  window.short = window.controls.length - 1

  assert.equal((await all(form))?.status, 'done')
  assert.equal(mac.sent.length, 1)
  assert.equal(mac.whole, 0)
})

test('a long page without a tab number stops after one field when its end falls off', async () => {
  const { all, mac, window } = await longPage()

  delete window.tab
  const report = await all(form)

  assert.equal(report?.status, 'failed')
  assert.deepEqual(textIn(window), ['Ana', undefined])
  assert.equal(mac.whole, 0)
  assert.deepEqual(mac.sent, [])
})

// The whole read is not compared to the short one: another short read after it has to be.
test('a long page that changed while it was first read whole gets nothing typed', async () => {
  const { all, mac, window } = await longPage()
  const person = window.controls.at(-2)!

  Object.defineProperty(person, 'label', {
    get: () => (mac.whole ? 'Client: Mary' : 'Client: Joan'),
    set: () => {},
  })
  const report = await all(form)

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(textIn(window), [undefined, undefined])
  assert.deepEqual(mac.sent, [])
})

/** The same tab element, at another address: another record, that may start just the same. */
const atAnotherAddress = (tab: string) => tab + '9'

for (const [when, now] of [
  ['before it is read whole', (whole: boolean) => whole],
  [
    'between the whole read and the short one',
    (whole: boolean, mac: FakeMac) => !whole && mac.whole,
  ],
] as const)
  test(
    'a long page whose tab went to another address ' + when + ' gets nothing typed',
    async () => {
      const { all, mac, window } = await longPage()
      let moved = false

      mac.reading = (whole) => {
        if (moved || !now(whole, mac)) return
        moved = true
        window.tab = atAnotherAddress(window.tab!)
      }
      const report = await all(form)

      assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
      assert.deepEqual(textIn(window), [undefined, undefined])
      assert.deepEqual(mac.sent, [])
    },
  )

// Only what typing adds cuts it here, so it is first read whole when the call ends.
test('a page at another address by the end of the call that filled it is left as read', async () => {
  const { all, mac, window } = await longPage()
  let moved = false

  window.short = window.controls.length
  mac.reading = (whole) => {
    if (moved || !whole) return
    moved = true
    window.tab = atAnotherAddress(window.tab!)
  }
  assert.equal((await all(form.slice(0, 3)))?.status, 'done')
  assert.ok(moved)
  await all([sendForm])

  assert.deepEqual(mac.sent, [])
})

test('a pause while a long page is first read whole goes on after Continue', async () => {
  const { all, begin, steps, work, mac, window } = await longPage()
  let paused = false

  assert.equal((await all([site]))?.status, 'done')
  mac.reading = (whole) => {
    if (paused || !whole) return
    paused = true
    work.pause()
  }
  const { id } = begin(form.slice(1))

  await until(() => paused)
  await steps.wait(id, 50)
  assert.deepEqual(textIn(window), [undefined, undefined])
  assert.equal(await work.resume(), true)
  assert.equal((await steps.wait(id, 20_000))?.status, 'done')
  assert.equal(mac.sent.length, 1)
})

for (const [what, reads, reason, sent] of [
  ['once is read again', 1, undefined, 1],
  ['each time stops with nothing typed', Infinity, 'screen_unavailable', 0],
] as const)
  test('a whole read of a long page that comes empty ' + what, async () => {
    const { all, mac, window } = await longPage()
    let empty: number = reads

    mac.reading = (whole) => {
      if (whole && empty-- > 0) mac.blind = 1
    }
    const report = await all(form)

    assert.equal(report?.steps.at(-1)?.reason, reason)
    assert.equal(mac.sent.length, sent)
    if (!sent) assert.deepEqual(textIn(window), [undefined, undefined])
  })

const textIn = ({ controls }: { controls: { role: string; value?: string }[] }) =>
  controls.filter(({ role }) => role === 'AXTextField').map(({ value }) => value)

// Reading whole is slower: only typing asks for it.
test('a long page is told to its end when the Bot looks at it or misses something there', async () => {
  const { all, mac, window } = await longPage()
  const last = { role: 'AXStaticText', label: window.controls.at(-1)!.label }
  const ends = (report: WorkReport | null) =>
    report?.screen?.controls.some(({ label }) => label === last.label)

  const opened = await all([site])

  assert.deepEqual([ends(opened), opened?.screen?.more, mac.whole], [false, true, 0])
  const looked = await all([])

  assert.deepEqual([ends(looked), looked?.screen?.more, mac.whole], [true, false, 1])
  const missed = await all([click('Nowhere')])

  assert.deepEqual([ends(missed), missed?.status], [true, 'failed'])
})

test('clicking or scrolling a long page never reads it whole', async () => {
  const { all, mac, window } = await longPage()

  window.controls.splice(3, 0, {
    role: 'AXButton',
    label: 'More',
    row: 0,
    press: () => {
      window.title = 'Menu'
    },
  })
  window.short = window.controls.length - 1

  assert.equal((await all([site, scroll, click('More')]))?.status, 'done')
  assert.equal(window.title, 'Menu')
  assert.equal(mac.whole, 0)
})

/** Both fields typed in one call, with nothing sent: the button comes in the next. */
async function filledLongPage() {
  const session = await longPage()

  assert.equal((await session.all(form.slice(0, 3)))?.status, 'done')

  return session
}

test('a long page filled in one call is sent by the button of the next, read whole', async () => {
  const { all, mac, window } = await filledLongPage()
  const whole = mac.whole

  assert.ok(whole > 0)
  assert.equal((await all([sendForm]))?.status, 'done')
  assert.equal(mac.sent.length, 1)
  assert.ok(mac.whole > whole)
  assert.deepEqual(textIn(window), ['Ana', 'ana at lab'])
})

test('a long page whose end changed between filling and the button is not sent', async () => {
  const { all, mac, window } = await filledLongPage()

  window.controls.at(-2)!.label = 'Client: Mary'
  const report = await all([sendForm])

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(mac.sent, [])
})

// A list that ran through has no use for the cut: told of it, the Agent would not send.
test('a page too long even to be read whole, filled alone, is not told as cut', async () => {
  const { all, window } = await longPage()

  window.cut = true
  const report = await all(form.slice(0, 3))

  assert.equal(report?.status, 'done')
  assert.equal(report?.screen?.cut, undefined)
})

// Too long to be read whole, nothing is tighter than before: a later button sends what reads back.
for (const [what, change, sent] of [
  ['that read back the same is sent', () => {}, ['form']],
  [
    'one of which changed is not sent',
    ({ window }: Split) => {
      window.controls.filter(({ role }) => role === 'AXTextField')[1]!.value = 'other'
    },
    [],
  ],
  [
    'that cannot be read back is not sent',
    ({ mac }: Split) => {
      mac.checkDraft = () => false
    },
    [],
  ],
] as const)
  test('a page too long even to be read whole, sent by a later call: fields ' + what, async () => {
    const split = await splitForm(longPage)

    split.window.cut = true
    assert.equal((await split.all(form.slice(0, 3)))?.status, 'done')
    change(split)
    await split.all([sendForm])

    assert.deepEqual(split.mac.sent, sent)
  })

test('a page too long even to be read whole, filled one field per call, is never told as cut', async () => {
  const split = await splitForm(longPage)

  split.window.cut = true
  for (const steps of [[site, form[1]!], [form[2]!], [], [scroll]])
    assert.equal((await split.all(steps))?.screen?.cut, undefined)
  await split.all([sendForm])

  assert.equal(split.mac.sent.length, 1)
})

// The whole read reaches further than a short one, even when the page goes on past it.
test('a page too long to be read whole, changed past a short read, is not sent', async () => {
  const split = await splitForm(longPage)

  split.window.cut = true
  assert.equal((await split.all(form.slice(0, 3)))?.status, 'done')
  split.window.controls.at(-2)!.label = 'Client: Mary'
  const report = await split.all([sendForm])

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(split.mac.sent, [])
})

for (const [what, label, twice] of [
  ['with another button of that name', 'Send form', true],
  ['that says how much it is', 'Confirm $50', false],
  ['that pays', 'Pay now', false],
] as const)
  test('the button of a form ' + what + ' waits when the page cannot be read whole', async () => {
    const { all, counts, mac, window } = await splitForm(longPage)

    window.cut = true
    window.controls[2]!.label = label
    if (twice) window.controls.splice(3, 0, { ...window.controls[2]! })
    assert.equal((await all(form.slice(0, 3)))?.status, 'done')
    const report = await all([click(label, { what: 'form', ends: 'send' })])

    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.deepEqual([counts.size, mac.sent], [0, []])
  })

// A click that is asked about first needs the whole page, where a button like it may be. Any other
// step that does not type goes by the short read it was checked with.
for (const cut of [false, true])
  test(
    'a button that deletes on a long page ' +
      (cut ? 'that cannot be read to its end is not pressed' : 'is pressed once it was read whole'),
    async () => {
      const { all, mac, window } = await longPage()

      window.controls.splice(3, 0, {
        role: 'AXButton',
        label: 'Remove',
        row: 0,
        press: () => {
          window.title = 'Removed'
        },
      })
      window.short = window.controls.length - 1
      if (cut) window.cut = true
      const { title } = window
      const report = await all([site, click('Remove', { ends: 'delete' })])

      assert.ok(mac.whole > 0)
      assert.equal(report?.status, cut ? 'failed' : 'done')
      assert.equal(window.title, cut ? title : 'Removed')
      assert.equal(report?.screen?.cut, cut || undefined)
    },
  )

/** Cards with the same button in each, at the top of a page long enough for Safari to offer its reader. */
async function longOrders({ apart = 40 } = {}) {
  const session = await rig()
  const window = session.mac.windows.Safari!
  const reader = { role: 'AXButton', label: 'Show Reader' }
  const at = (y: number, height = 20) => ({ x: 10, y, width: 100, height })
  const cancelled: number[] = []

  window.tab = TAB
  window.controls = [
    reader,
    { role: 'AXWebArea', label: 'Orders' },
    ...[0, 1, 2].flatMap((n) => [
      { role: 'AXGroup', label: '', inside: 1, frame: at(80 + n * apart, 50) },
      { role: 'AXStaticText', label: `Shirt ${n}`, inside: 2 + n * 3, frame: at(80 + n * apart) },
      {
        role: 'AXButton',
        label: 'Cancel',
        inside: 2 + n * 3,
        frame: at(100 + n * apart),
        press: () => {
          cancelled.push(n)
          window.title = 'Cancelled'
        },
      },
    ]),
    ...Array.from({ length: 300 }, (_, n) => ({
      role: 'AXStaticText',
      label: `Item ${n}`,
      inside: 1,
      frame: at(3000 + n * 30),
    })),
  ]
  window.short = 250
  session.mac.front = 'Safari'
  await session.all([])

  return { ...session, window, reader, cancelled }
}

const cancelLast = click('Cancel › Shirt 2', { ends: 'delete', to: 'Shirt 2' })

for (const when of ['before the press', 'during the question'] as const)
  test(`a delete goes on when only the reader button of Safari is renamed ${when}`, async () => {
    for (const moved of ['nothing', 'row', 'page', 'tab']) {
      const { all, hold, window, reader, cancelled } = await longOrders()
      const change = () => {
        reader.label = 'Page Menu'
        if (moved === 'row') window.controls[9]!.label = 'Shirt 3'
        if (moved === 'page') window.controls.at(-1)!.label = 'Another item'
        if (moved === 'tab') window.tab = OTHER_TAB
      }

      if (when === 'before the press') change()
      else hold.subscribe((now) => now && change())
      const report = await all([cancelLast])
      // Past the start of a long page, what changed before the press was never shown.
      const unseen = moved === 'page' && when === 'before the press'
      const pressed = moved === 'nothing' || unseen

      assert.deepEqual([report?.status, cancelled], pressed ? ['done', [2]] : ['failed', []], moved)
    }
  })

for (const [what, added, pressed] of [
  ['one button more', ['AXButton'], [2]],
  ['two buttons more', ['AXButton', 'AXButton'], []],
  ['a notice with a button', ['AXStaticText', 'AXButton'], []],
] as const)
  test(`once its page loaded, Safari with ${what} is ${pressed.length ? 'the same' : 'another'}`, async () => {
    const { all, window, cancelled } = await longOrders()

    // A short page, with the buttons of Safari read after it.
    window.controls.length = 11
    delete window.short
    await all([])
    window.controls.push(...added.map((role, n) => ({ role, label: `Share ${n}` })))
    await all([cancelLast])

    assert.deepEqual(cancelled, pressed)
  })

test('the same page at another address is another, though only Safari seems to have changed', async () => {
  for (const [tab, pressed] of [
    [TAB, [2]],
    [OTHER_ADDRESS, []],
  ] as const) {
    const { all, window, cancelled } = await longOrders()
    const more = (...labels: string[]) =>
      window.controls.push(...labels.map((label) => ({ role: 'AXButton', label })))

    window.controls.length = 11
    delete window.short
    await all([])
    more('Share', 'Downloads')
    assert.equal((await all([cancelLast]))?.steps[0]?.reason, 'target_changed')
    more('Extensions')
    window.tab = tab
    await all([cancelLast])

    assert.deepEqual(cancelled, pressed, tab)
  }
})

test('a message that makes the page taller than its window is still sent', async () => {
  const { all, hold, mac } = await rig()
  const window = mac.windows.Safari!
  const area = window.controls[1]!
  let text: string | undefined

  mac.front = 'Safari'
  Object.defineProperty(area, 'value', {
    get: () => text,
    set: (value: string) => {
      text = value
      window.controls.push(
        { role: 'AXScrollBar', label: '' },
        { role: 'AXValueIndicator', label: '', inside: window.controls.length },
      )
    },
  })
  hold.subscribe((now) => now && hold.accept(now.id))
  const report = await all(form)

  assert.deepEqual([report?.status, mac.sent.length], ['done', 1])
})

test('a scroll bar with a text, or with one in it, is another page', async () => {
  for (const [label, inside] of [
    ['Order 77', ''],
    ['', 'Order 77'],
  ] as const) {
    const { all, window, cancelled } = await longOrders()

    window.controls.length = 11
    delete window.short
    await all([])
    window.controls.push({ role: 'AXScrollBar', label, inside: 1 })
    window.controls.push({ role: 'AXStaticText', label: inside, inside: 11 })
    await all([cancelLast])

    assert.deepEqual(cancelled, [], label || inside)
  }
})

test('a button just below the fold of a long page is not passed by', async () => {
  const { all, window, cancelled } = await longOrders({ apart: 400 })

  // As on a Mac: a turn of the wheel takes the page 200 points.
  window.key = (_, __, amount = 0) => {
    for (const { frame } of window.controls) if (frame) frame.y -= amount * 200
  }
  const report = await all([cancelLast])

  assert.deepEqual([report?.status, cancelled], ['done', [2]])
})

for (const [what, during] of [
  [
    'is read whole from another window',
    ({ window }: { window: FakeMac['windows'][string] }, whole: boolean, id: number) => {
      window.id = whole ? id + 1 : id
    },
  ],
  [
    'went to another tab and back while it was read whole',
    ({ window }: { window: FakeMac['windows'][string] }, whole: boolean) => {
      window.tab = whole ? OTHER_TAB : TAB
    },
  ],
] as const)
  test('a long page that ' + what + ' gets nothing typed', async () => {
    const session = await longPage()
    const { id } = session.window

    session.mac.reading = (whole) => during(session, whole, id)
    const report = await session.all(form)

    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.deepEqual(textIn(session.window), [undefined, undefined])
    assert.deepEqual(session.mac.sent, [])
  })

// What may have gone out, or was cancelled, is not the person's to finish: they would send it twice.
for (const [what, arrange, status, cut] of [
  [
    'may have gone out',
    ({ window, mac }: Split) => {
      window.controls.find(({ label }) => label === 'Send form')!.press = () => {
        mac.sent.push('form')
      }
    },
    'uncertain',
    undefined,
  ],
  [
    'was cancelled in the count',
    ({ hold }: Split) => {
      hold.subscribe((value) => {
        if (value) hold.cancel(value.id)
      })
    },
    'cancelled',
    undefined,
  ],
  [
    'was refused for a changed field',
    ({ window }: Split) => {
      window.controls.filter(({ role }) => role === 'AXTextField')[1]!.value = 'other'
    },
    'failed',
    true,
  ],
] as const)
  test('a later send on a page too long to be read whole that ' + what, async () => {
    const split = await splitForm(longPage)

    split.window.cut = true
    assert.equal((await split.all(form.slice(0, 3)))?.status, 'done')
    arrange(split)
    const report = await split.all([sendForm])

    assert.equal(report?.status, status)
    assert.equal(report?.screen?.cut, cut)
  })

test('a long page is read whole until the request ends', async () => {
  const { all, mac } = await longPage()

  await all(form)
  const whole = mac.whole

  await all([site], 'other')
  assert.equal(mac.whole, whole)
})

test('a page too long even to be read whole gets one field and no send', async () => {
  const { all, mac, window } = await longPage()

  window.cut = true
  const report = await all(form)

  assert.equal(report?.status, 'failed')
  assert.equal(report?.screen?.cut, true)
  assert.deepEqual(textIn(window), ['Ana', undefined])
  assert.deepEqual(mac.sent, [])
})

// A step with no tab of its own yet may first see the page that is still leaving.
for (const before of ['the site is opened', 'Next is clicked'])
  test(
    'a page that arrives during the first try at a field is filled after ' + before,
    async () => {
      const { all, mac } = await rig()
      const window = mac.windows.Safari!
      const next = before === 'Next is clicked'
      const arrives = () => {
        window.tab = OTHER_TAB
      }

      window.tab = TAB
      if (next)
        window.controls.push({
          role: 'AXButton',
          label: 'Next',
          press: () => {
            mac.marking = arrives
          },
        })
      else mac.marking = arrives
      const report = await all([site, ...(next ? [click('Next')] : []), ...fields])

      assert.equal(window.tab, OTHER_TAB)
      assert.equal(report?.status, 'done')
      assert.deepEqual(filled(window), ['Ana', 'ana at lab'])
    },
  )

test('a scroll that goes on is not stopped by a page that changes its own address', async () => {
  const { begin, work, window } = await shownTab()
  let pages = 0

  window.key = () => {
    window.tab = '100:0/helper:1:' + String(++pages + 1)
  }
  begin([{ action: 'window_scroll', direction: 'down', until_stopped: true }])
  await until(() => pages >= 3)
  work.pause()
})

for (const front of ['same tab', 'twin tab'])
  test('filling alone in Chrome, ' + front, async () => {
    const { all, mac } = await rig((mac) => {
      Object.assign(mac.windows.Safari!, { app: 'Google Chrome', bundle: 'com.google.Chrome' })
      mac.front = 'Safari'
    })
    const window = mac.windows.Safari!

    window.tab = TAB
    assert.equal((await all([]))?.status, 'done')
    if (front === 'twin tab') window.tab = OTHER_TAB
    const report = await all(fields)

    assert.equal(report?.status, front === 'twin tab' ? 'failed' : 'done')
    assert.deepEqual(
      filled(window),
      front === 'twin tab' ? [undefined, undefined] : ['Ana', 'ana at lab'],
    )
  })

test('filling alone in an app that is no browser asks nothing about tabs', async () => {
  const { all, mac } = await rig((mac) => {
    mac.front = 'Notes'
  })

  assert.equal((await all([]))?.status, 'done')
  assert.equal((await all([note[1]!]))?.status, 'done')
  assert.equal(mac.windows.Notes!.controls[0]!.value, 'Done today')
})

test('a twin tab brought in front while paused is not sent from, by a helper that numbers again', async () => {
  const { all, begin, steps, work, hold, mac, controller } = await rig(() => {}, 400)
  const window = mac.windows.Safari!
  let [helper, front, kept] = [1, 1, false]
  const number = () => {
    window.tab = `100:0/helper${helper}:${front}:1`
  }

  // As the real one: let go, the next look comes from a new helper, which numbers from the start.
  keepTabs(
    steps,
    controller,
    (on) => {
      if (kept && !on) helper++
      kept = on
      number()
    },
    'darwin',
  )
  number()
  assert.equal((await all([site]))?.status, 'done')
  const { id } = begin(form.slice(1))

  await until(() => hold.current() !== null)
  work.pause()
  front = 2
  number()
  assert.equal(await work.resume(), true)
  const report = await steps.wait(id, 20_000)

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(mac.sent, [])
})

test('a new message that cuts no work leaves the helper that numbers tabs', async () => {
  const { steps, hold, controller, mac } = await rig(() => {}, 400)
  const holds: boolean[] = []
  const kept = keepTabs(steps, controller, (on) => void holds.push(on), 'darwin')
  const asked = (id: string, list: object[], at: number) =>
    steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!, at)

  asked('over', [site], 10)
  assert.equal((await steps.wait('over', 20_000))?.status, 'done')
  kept.drop({ at: 20 })
  assert.equal(holds.at(-1), true)
  asked('running', form.slice(1), 30)
  await until(() => hold.current() !== null)
  kept.drop({ at: 25 })
  assert.equal(holds.at(-1), true)
  kept.drop({ at: 40 })
  assert.equal(holds.at(-1), false)
  assert.equal((await steps.wait('running', 20_000))?.status, 'stopped')
  assert.deepEqual(mac.sent, [])
})

const scroll = { action: 'window_scroll', direction: 'down' }

test('an address that changes by itself between calls does not stop them', async () => {
  const { all, mac, window } = await shownTab()
  const steps = [
    scroll,
    { action: 'menu', menu: 'View > Reload' },
    { action: 'keys', keys: 'cmd+t' },
    { action: 'click', role: 'AXButton', label: 'Next' },
    type('Name', 'Ana'),
  ]
  let page = 2

  window.controls.push({ role: 'AXButton', label: 'Next' })
  for (let again = 0; again < 5; again++)
    for (const step of steps) {
      window.tab = '100:0/helper:1:' + String(++page)
      assert.equal((await all([step]))?.status, 'done', JSON.stringify(step))
    }
  assert.deepEqual(mac.sent, [])
})

/** The person brings the twin tab in front as the name is written. */
async function switchedWhileTyping() {
  const session = await shownTab()
  const { window } = session
  let name: string | undefined

  Object.defineProperty(window.controls[0]!, 'value', {
    get: () => name,
    set: (value: string) => {
      name = value
      window.tab = OTHER_TAB
    },
  })
  assert.equal((await session.all([form[1]!]))?.status, 'done')

  return session
}

for (const [next, between, rest] of [
  ['another field', [], [form[2]!]],
  ['the rest of the form and its send', [], [form[2]!, form[3]!]],
  ['another field after a scroll', [scroll], [form[2]!]],
] as const)
  test(`a twin tab brought in front while typing stops ${next} in the next call`, async () => {
    const { all, mac, window } = await switchedWhileTyping()

    for (const step of between) assert.equal((await all([step]))?.status, 'done')
    const report = await all([...rest])

    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.equal(window.controls[1]!.value, undefined)
    assert.deepEqual(mac.sent, [])
  })

test('a twin tab brought in front gets no menu item from a list that sends nothing', async () => {
  const { all, mac, window } = await shownTab()

  window.tab = OTHER_TAB
  const report = await all([{ action: 'menu', menu: 'Edit > Paste' }])

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(
    mac.acted.filter((what) => what.includes('Paste')),
    [],
  )
})

for (const [label, steps] of [
  ['and no send', form.slice(1, 3)],
  ['and a send', form.slice(1)],
] as const)
  test(`a scroll at the start of a list does not let a twin tab be filled, ${label}`, async () => {
    const { all, mac, window } = await shownTab()

    window.tab = OTHER_TAB
    const report = await all([scroll, ...steps])

    assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
    assert.deepEqual(filled(window), [undefined, undefined])
    assert.deepEqual(mac.sent, [])
  })

test('a send on a page that changes its address before every call stops once, then goes with a count', async () => {
  const { all, mac, window, hold } = await shownTab()
  const counts = new Set<string>()

  hold.subscribe((notice) => {
    if (notice) counts.add(notice.id)
  })
  window.tab = OTHER_ADDRESS
  assert.equal((await all(form.slice(1)))?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(mac.sent, [])
  window.tab = '100:0/helper:1:3'

  assert.equal((await all(form.slice(1)))?.status, 'done')
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
  assert.equal(counts.size, 1)
})

test('after a refusal the tab is still asked for', async () => {
  const { all, mac, window } = await shownTab()

  window.tab = OTHER_ADDRESS
  assert.equal((await all(form.slice(1)))?.status, 'failed')
  window.tab = OTHER_TAB

  assert.equal((await all(form.slice(1)))?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(mac.sent, [])
})

test('a twin tab brought in front in the middle of a list stops once', async () => {
  const session = await shownTab()
  const { all, window } = session
  let name: string | undefined

  Object.defineProperty(window.controls[0]!, 'value', {
    get: () => name,
    set: (value: string) => {
      name = value
      window.tab = OTHER_TAB
    },
  })
  assert.equal((await all(form.slice(1, 3)))?.steps.at(-1)?.reason, 'target_changed')
  assert.equal(window.controls[1]!.value, undefined)

  assert.equal((await all([form[2]!]))?.status, 'done')
  assert.equal(window.controls[1]!.value, 'ana at lab')
})

/** The form, where with `twin` the twin tab comes to the front as the name is written. */
async function withPassword(twin = true) {
  const session = await shownTab()
  const { window } = session
  let name: string | undefined

  Object.defineProperty(window.controls[0]!, 'value', {
    get: () => name,
    set: (value: string) => {
      name = value
      if (twin) window.tab = OTHER_TAB
    },
  })

  return session
}
/** Refused as locked before anything is looked for. */
const secret = { ...type('Password', 'secret'), role: 'AXSecureTextField' }

for (const [label, rest] of [
  ['with no send', [form[2]!]],
  ['with a send', form.slice(1)],
] as const)
  for (const [when, calls] of [
    ['in the same call', [[form[1]!, secret]]],
    ['in the next call', [[form[1]!], [secret]]],
    ['before a call that only looks', [[form[1]!], []]],
  ] as const)
    test(`a twin tab brought in front while typing stays refused after a password ${when}, ${label}`, async () => {
      const { all, mac, window } = await withPassword()

      for (const steps of calls) {
        const before = await all([...steps])

        if (steps.length === 1 && steps[0] === secret)
          assert.equal(before?.steps.at(-1)?.reason, 'locked')
      }
      const report = await all([...rest])

      assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
      assert.equal(window.controls[1]!.value, undefined)
      assert.deepEqual(mac.sent, [])
      assert.equal((await all([form[2]!]))?.status, 'done')
    })

const link = { action: 'click', role: 'AXLink', label: 'Next page' }
const search = [type('Search', 'mexerica'), { action: 'keys', keys: 'return' }]

for (const [way, steps] of [
  ['a link', [link]],
  ['a link after a fill', [form[1]!, link]],
  ['Return in a search', search],
] as const)
  for (const [after, between] of [
    ['looks', []],
    ['scrolls', [scroll]],
  ] as const)
    test(`a page that ${way} loads after the call does not stop a fill, when the next call only ${after}`, async () => {
      const { all, window } = await shownTab()

      window.controls.push(
        { role: 'AXLink', label: 'Next page' },
        { role: 'AXTextField', label: 'Search' },
      )
      assert.equal((await all([...steps]))?.status, 'done')
      // The page that loads is told apart as another tab would be, and keeps the title.
      window.tab = OTHER_TAB
      assert.equal((await all([...between]))?.status, 'done')

      assert.equal((await all([form[2]!]))?.status, 'done')
      assert.equal(window.controls[1]!.value, 'ana at lab')
    })

for (const [label, rest] of [
  ['with no send', [form[2]!]],
  ['with a send', form.slice(1)],
] as const)
  for (const [when, before, after] of [
    ['one scroll', [], [[scroll]]],
    ['two scrolls in a row', [], [[scroll], [scroll]]],
    ['a scroll made after an earlier one', [[scroll]], [[scroll]]],
  ] as const)
    test(`a twin tab brought in front before ${when} is not filled, ${label}`, async () => {
      const { all, mac, window } = await shownTab()

      for (const steps of [[], ...before]) await all([...steps])
      window.tab = OTHER_TAB
      for (const steps of after) assert.equal((await all([...steps]))?.status, 'done')
      const report = await all([...rest])

      assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
      assert.equal(window.controls[0]!.value, undefined)
      assert.equal(window.controls[1]!.value, undefined)
      assert.deepEqual(mac.sent, [])
      assert.equal((await all([form[2]!]))?.status, 'done')
    })

for (const [way, calls] of [
  ['looked at before the scroll', [[], [scroll]]],
  ['looked at after the scroll', [[scroll], []]],
] as const)
  test(`a twin tab ${way} is filled`, async () => {
    const { all, window } = await shownTab()

    window.tab = OTHER_TAB
    for (const steps of calls) await all([...steps])

    assert.equal((await all([form[2]!]))?.status, 'done')
    assert.equal(window.controls[1]!.value, 'ana at lab')
  })

test('a page that changes its own address is filled after a look and a scroll', async () => {
  const { all, window } = await shownTab()

  await all([])
  window.tab = OTHER_ADDRESS
  assert.equal((await all([scroll]))?.status, 'done')

  assert.equal((await all([form[2]!]))?.status, 'done')
  assert.equal(window.controls[1]!.value, 'ana at lab')
})

test('looking on purpose after a refused switch goes on in the tab then in front', async () => {
  const { all, window } = await withPassword()

  await all([form[1]!])
  assert.equal((await all([form[2]!]))?.steps.at(-1)?.reason, 'target_changed')
  await all([])

  assert.equal((await all([form[2]!]))?.status, 'done')
  assert.equal(window.controls[1]!.value, 'ana at lab')
})

test('with no switch, a password refused in the middle does not stop what comes after', async () => {
  const { all, mac } = await withPassword(false)

  assert.equal((await all([form[1]!]))?.status, 'done')
  assert.equal((await all([secret]))?.steps.at(-1)?.reason, 'locked')
  assert.equal((await all([form[2]!]))?.status, 'done')
  assert.equal((await all([secret]))?.steps.at(-1)?.reason, 'locked')
  assert.equal((await all(form.slice(1)))?.status, 'done')
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
})

test('one field each call goes to the end on a page that changes its own address', async () => {
  const { all, mac, window } = await shownTab()
  let page = 2

  mac.prepared = (action) => {
    if (action === 'type_text') window.tab = '100:0/helper:1:' + String(++page)
  }
  for (const step of [form[1]!, scroll, form[2]!])
    assert.equal((await all([step]))?.status, 'done', JSON.stringify(step))
  assert.deepEqual(filled(window), ['Ana', 'ana at lab'])
})

test('work stopped by a window that changed says so, not that something was not found', async () => {
  const { all, mac, controller } = await rig()
  const { controls } = mac.windows.Safari!
  const submit = controls[2]!
  const errors: string[] = []

  controls.unshift({ role: 'AXWebArea', label: 'Test site' })
  for (const control of controls.slice(1)) control.inside = 0
  controller.subscribe((snapshot) => {
    if (snapshot.state === 'error') errors.push(snapshot.error)
  })
  mac.prepared = (action) => {
    if (action !== 'click') return
    submit.label = 'Send to someone else'
    mac.unready = 1
  }
  const result = await all(form)

  assert.equal(result?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual([...new Set(errors)], ['target_changed'])
  assert.deepEqual(mac.sent, [])
})

test('work stopped on a control that is there does not say it was not found', async () => {
  const { all, mac, controller } = await rig()
  const errors: string[] = []

  controller.subscribe((snapshot) => {
    if (snapshot.state === 'error') errors.push(snapshot.error)
  })
  mac.prepared = (action) => {
    if (action === 'click') mac.unready = Infinity
  }
  const result = await all([site, click('Send form')])

  assert.equal(result?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual([...new Set(errors)], ['target_changed'])
  assert.deepEqual(mac.sent, [])
})

test('work stopped by a window it cannot read says so, not that the Mac was lost', async () => {
  const mac = fakeMac()
  const { steps, controller } = await fakeSession(mac)
  const errors: string[] = []
  let blinded = false

  controller.subscribe((snapshot) => {
    if (snapshot.state === 'error') errors.push(snapshot.error)
  })
  steps.subscribe(({ steps: over }) => {
    if (blinded || over.length !== 1) return
    blinded = true
    mac.blind = Infinity
  })
  steps.start(controller.grant()!, 'turn', 'cut', readWorkSteps(chat)!)
  const report = await steps.wait('cut', 20_000)

  assert.equal(report?.steps.at(-1)?.reason, 'screen_unavailable')
  assert.deepEqual([...new Set(errors)], ['target_changed'])
})

test('partial names resolve or stop without an approval or countdown', async () => {
  const results: string[] = []
  let approvals = 0
  let countdowns = 0

  for (const [context, request, control] of [
    ['trash', 'Файл', { label: 'Переместить файл примера в корзину' }],
    ['ordinary place', 'Файл', { label: 'Переместить файл примера в папку' }],
    ['shopping cart', 'Корзина', { label: 'Корзина покупок' }],
    ['action in title', 'Arquivo', { label: 'Arquivo de teste', title: 'Enviar' }],
    ['action in description', 'Arquivo', { label: 'Arquivo de teste', description: 'Enviar' }],
    ['negation in title', 'Salvar', { label: 'Salvar arquivo', title: 'Não salvar' }],
    ['negation in description', 'Salvar', { label: 'Salvar arquivo', description: "Don't save" }],
    ['decorated title', 'Arquivo', { label: 'Arquivo de teste', title: '📁 Excluir este arquivo' }],
    [
      'decorated description',
      'Arquivo',
      { label: 'Arquivo de teste', description: '📁 Excluir este arquivo' },
    ],
    [
      'ordinary decoration',
      'Arquivo',
      { label: 'Arquivo de teste', title: '📁 Abrir este arquivo' },
    ],
    [
      'item preview',
      'Projeto Demo',
      { role: 'AXRow', label: 'Projeto Demo da turma', description: 'Enviar um arquivo' },
    ],
    ['unread status', 'Chats', { label: 'Chats da equipe', description: '3 mensagens não lidas' }],
    ['empty inbox status', 'Inbox', { label: 'Inbox Work', description: 'No unread messages' }],
    ['sharing status', 'Budget', { label: 'Budget 2026', description: 'Shared with you' }],
    ['order details', 'Pedido', { label: 'Abrir pedido', description: 'Detalhes da compra' }],
  ] as const) {
    const role = 'role' in control ? control.role : 'AXButton'
    const { all, mac, controller, hold } = await rig((desk) => {
      desk.front = 'Notes'
      desk.windows.Notes!.controls = [{ ...control, role }]
    })

    controller.subscribe(({ state }) => {
      if (state === 'awaiting_approval') approvals++
    })
    hold.subscribe((notice) => {
      if (notice) countdowns++
    })
    const result = await all([click(request, { role })])

    assert.equal(result?.steps.length, 1, context)
    if (mac.acted.length) {
      assert.equal(mac.acted.length, 1, context)
      results.push(`${context}: pressed`)
    } else {
      assert.equal(result?.steps[0]?.reason, 'target_changed', context)
      results.push(`${context}: not found`)
    }
  }
  assert.deepEqual({ approvals, countdowns }, { approvals: 0, countdowns: 0 })
  assert.deepEqual(results, [
    'trash: not found',
    'ordinary place: pressed',
    'shopping cart: pressed',
    'action in title: not found',
    'action in description: not found',
    'negation in title: not found',
    'negation in description: not found',
    'decorated title: not found',
    'decorated description: not found',
    'ordinary decoration: pressed',
    'item preview: pressed',
    'unread status: pressed',
    'empty inbox status: pressed',
    'sharing status: pressed',
    'order details: pressed',
  ])
})

test('a conversation opened while the text is being written does not get it sent', async () => {
  const { begin, steps, mac } = await rig((mac) => {
    decoy(mac, true)
    mac.readMs = 20
  })
  const { id } = begin(chat)

  await until(() => mac.acted.some((what) => what.includes('type_text')))
  mac.front = 'Other'
  assert.equal((await steps.wait(id, 5000))?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(mac.sent, [])
})

test('a send stops when the window changes its title at the very last moment', async () => {
  const { all, mac } = await rig((mac) => {
    mac.prepared = (action) => {
      if (action === 'click') mac.windows.Messenger!.title = 'Bruno'
    }
  })
  const report = await all(chat)

  assert.equal(report?.steps.at(-1)?.reason, 'target_changed')
  assert.deepEqual(mac.sent, [])
})

const sendForm = form.at(-1)!

/** The small Mac reads each field back, as the helper does, and tells each countdown. */
async function splitForm(open: typeof shownTab = shownTab) {
  const session = await open()
  const { window, mac, hold } = session
  const counts = new Set<string>()

  mac.checkDraft = ({ bounds, text }) =>
    textFingerprint(window.controls[(bounds.y - 10) / 30]!.value ?? '') === text
  hold.subscribe((value) => {
    if (value) counts.add(value.id)
  })

  return { ...session, counts }
}

for (const [way, calls] of [
  ['one field per call', [[form[1]!], [form[2]!], [sendForm]]],
  ['a field, then the other with the button', [[form[1]!], [form[2]!, sendForm]]],
  ['with a look and a scroll in between', [[form[1]!], [], [form[2]!], [scroll], [sendForm]]],
  ['a field typed again', [[type('Name', 'Bia')], [form[1]!], [form[2]!], [sendForm]]],
] as const)
  test('a form filled ' + way + ' is sent once, after the count', async () => {
    const { all, mac, counts } = await splitForm()

    for (const steps of calls) assert.equal((await all([...steps]))?.status, 'done')

    assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
    assert.equal(counts.size, 1)
    await all([sendForm])
    assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
  })

test('a form of a site opened in the same call as its first field is sent once', async () => {
  const session = await splitForm()

  for (const steps of [[site, form[1]!], [form[2]!], [sendForm]])
    await session.all([...steps], 'next')

  assert.deepEqual(session.mac.sent, ['form:Ana:ana at lab'])
})

type Split = Awaited<ReturnType<typeof splitForm>>
type Why = [why: string, change: (split: Split) => unknown, reason?: string]

const changes: Why[] = [
  [
    'the person changed a field',
    ({ window }) => {
      window.controls[1]!.value = 'other'
    },
  ],
  [
    'the person emptied a field',
    ({ window }) => {
      window.controls[0]!.value = ''
    },
  ],
  [
    'a field cannot be read',
    ({ mac }) => {
      mac.checkDraft = () => false
    },
  ],
  [
    'the twin tab is in front',
    ({ window }) => {
      window.tab = OTHER_TAB
    },
    'target_changed',
  ],
  ['the tab has no number', ({ window }) => delete window.tab],
  [
    'another helper numbers the tab',
    ({ window }) => {
      window.tab = '200:0/helper:1:3'
    },
  ],
  [
    'the site is another',
    ({ window }) => {
      window.site = 'https://other.test'
    },
  ],
  [
    'the site is another, also after a look',
    ({ window, all }) => {
      window.site = 'https://other.test'

      return all([])
    },
  ],
  [
    'the tab is in another window after a look',
    ({ window, all }) => {
      window.id++

      return all([])
    },
  ],
  ['a click came in between', ({ all }) => all([click('Help')])],
  ['a key came in between', ({ all }) => all([{ action: 'keys', keys: 'tab' }])],
  ['a menu came in between', ({ all }) => all([{ action: 'menu', menu: 'View > Reload' }])],
  ['the site was opened again', ({ all }) => all([site, type('Email', 'ana at lab')])],
  [
    'a pause came in between',
    async ({ work }) => {
      work.pause()
      await work.resume()
    },
  ],
  [
    'typing was left in doubt',
    ({ all, mac }) => {
      mac.silent = 1

      return all([type('Email', 'ana at lab')])
    },
  ],
]

for (const [why, change, reason] of changes)
  test('a form filled in earlier calls is not sent when ' + why, async () => {
    const session = await splitForm()
    const { all, mac, window, counts } = session

    window.controls.push({ role: 'AXButton', label: 'Help' })
    for (const step of form.slice(1, -1)) await all([step])
    await change(session)
    const report = await all([sendForm])

    assert.equal(report?.status, 'failed')
    if (reason) assert.equal(report.steps.at(-1)?.reason, reason)
    assert.deepEqual(mac.sent, [])
    assert.equal(counts.size, 0)
  })

for (const [way, calls] of [
  ['its button comes alone', [[form[1]!], [form[2]!], [sendForm]]],
  ['its button comes with the last field', [[form[1]!], [form[2]!, sendForm]]],
] as const)
  test('a field changed during the count stops a split form when ' + way, async () => {
    const { all, mac, window, hold, counts } = await splitForm()

    hold.subscribe((value) => {
      if (value) window.controls[0]!.value = 'other'
    })
    let report = null

    for (const steps of calls) report = await all([...steps])

    assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
    assert.deepEqual(mac.sent, [])
    assert.equal(counts.size, 1)
  })

test('a new request of the person does not send a form filled before it', async () => {
  const { all, mac } = await splitForm()

  for (const step of form.slice(1, -1)) await all([step])
  const report = await all([sendForm], 'next')

  assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.deepEqual(mac.sent, [])
})

const pauseAndGoOn = async ({ work }: Split) => {
  work.pause()
  await work.resume()
}

for (const [which, before, after] of [
  ['both fields were', [form[1]!, form[2]!], []],
  ['the first field was', [form[1]!], [form[2]!]],
] as const)
  test('a button refused alone says ' + which + ' typed before a pause', async () => {
    const session = await splitForm()

    for (const step of before) await session.all([step])
    await pauseAndGoOn(session)
    for (const step of after) await session.all([step])
    const report = await session.all([sendForm])

    assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
    assert.equal(report.fieldsBeforePause, true)
    assert.deepEqual(session.mac.sent, [])
  })

test('a form button alone is refused where no field can be read back', async () => {
  const { all, mac } = await splitForm()

  for (const step of form.slice(1, -1)) await all([step])
  mac.readsNoFields = true
  const report = await all([sendForm])

  assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.deepEqual(mac.sent, [])
})

test('a button refused for a changed field says nothing of a pause', async () => {
  const { all, window } = await splitForm()

  for (const step of form.slice(1, -1)) await all([step])
  window.controls[0]!.value = 'other'
  const report = await all([sendForm])

  assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.equal(report.fieldsBeforePause, undefined)
})

test('a field typed before a pause keeps the button back though more were typed after', async () => {
  const session = await splitForm()

  session.window.controls.push({ role: 'AXTextField', label: 'City' })
  await session.all([form[1]!])
  await pauseAndGoOn(session)
  await session.all([form[2]!])
  await session.all([type('City', 'Recife')])
  const report = await session.all([sendForm])

  assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.equal(report.fieldsBeforePause, true)
  assert.deepEqual(session.mac.sent, [])
})

for (const [label, calls] of [
  ['a draft that was already there', [[form[2]!]]],
  ['a recipient the page does not show', [[form[1]!], [form[2]!]]],
] as const)
  test('a form button alone does not send ' + label, async () => {
    const { all, mac, window } = await splitForm()

    window.controls[0]!.value = 'left by the person'
    for (const steps of calls) await all([...steps])
    const report = await all([
      calls.length === 1 ? sendForm : click('Send form', { what: 'form', to: 'Bia' }),
    ])

    assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
    assert.deepEqual(mac.sent, [])
  })

for (const what of ['message', 'form'])
  test('a ' + what + ' button alone after one text in a conversation is not sent', async () => {
    const { all, mac } = await splitForm()

    for (const step of chat.slice(0, -1)) await all([step])
    const report = await all([click('Deliver', { ends: 'send', what })])

    assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
    assert.deepEqual(mac.sent, [])
  })

const bare = click('Send form')

for (const [when, calls] of [
  ['in the same call', [[site, form[1]!, form[2]!, site, sendForm]]],
  ['in separate calls', [[site], [form[1]!], [form[2]!], [site], [sendForm]]],
  ['with a button not marked as a form', [[form[1]!], [form[2]!], [site], [bare]]],
] as const)
  test('a site opened again after typing keeps its button back ' + when, async () => {
    const { begin, steps: work, mac, counts } = await splitForm()
    let report = null

    for (const steps of calls) {
      const { id } = begin([...steps])

      do report = await work.wait(id, 20_000)
      while (report?.status === 'running')
    }

    assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
    assert.deepEqual(mac.sent, [])
    assert.equal(counts.size, 0)
  })

test('typing in a page that was already open also keeps the button back', async () => {
  const { all, mac } = await rig((mac) => {
    mac.front = 'Safari'
  })

  for (const steps of [[form[1]!], [form[2]!], [site]]) await all([...steps])
  const report = await all([sendForm])

  assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.deepEqual(mac.sent, [])
})

test('the button goes again once the fields are typed after the site is opened', async () => {
  const { all, mac, counts } = await splitForm()

  for (const steps of [[form[1]!], [form[2]!], [site]]) await all([...steps])
  const report = await all(form.slice(1))

  assert.equal(report?.status, 'done')
  assert.deepEqual(mac.sent, ['form:Ana:ana at lab'])
  assert.equal(counts.size, 1)
})

for (const [when, calls, turn] of [
  ['nothing was typed', [[site]], 'turn'],
  ['only a search was typed', [[type('Search', 'lab')], [site]], 'turn'],
  ['the typing was for an earlier request', [[form[1]!], [form[2]!]], 'next'],
] as const)
  test('a button alone is sent after the count when ' + when, async () => {
    const { all, mac, window, counts } = await splitForm()

    window.controls.push({ role: 'AXTextField', label: 'Search' })
    for (const steps of calls) await all([...steps])
    const report = await all(turn === 'next' ? [site, sendForm] : [sendForm], turn)

    assert.equal(report?.status, 'done')
    assert.equal(mac.sent.length, 1)
    assert.equal(counts.size, 1)
  })

const press = (extra = {}) => click('Send', { what: 'form', ...extra })
const enter = (extra = {}) => ({
  action: 'keys',
  keys: 'return',
  ends: 'send',
  what: 'form',
  ...extra,
})
const say = type('Message', 'See you at 8')
const mail = [
  type('To', 'bruno'),
  type('Subject', 'Tonight'),
  { action: 'type', role: 'AXTextArea', label: 'Body', text: 'See you at 8' },
]

/** A page with these fields and a Send button, where Return presses whatever has the focus. */
async function pageWith(...fields: [role: string, label: string][]) {
  const session = await splitForm()
  const { mac, window } = session

  window.controls = [
    ...fields.map(([role, label]) => ({ role, label })),
    { role: 'AXButton', label: 'Send', press: () => void mac.sent.push('sent') },
  ]
  window.key = () => {
    mac.sent.push('pressed')
    for (const control of window.controls) delete control.value
  }
  await session.all([])

  return session
}

const chatPage = () => pageWith(['AXTextField', 'Search'], ['AXTextField', 'Message'])
const mailPage = () =>
  pageWith(['AXTextField', 'To'], ['AXTextField', 'Subject'], ['AXTextArea', 'Body'])
const written = [
  ['a chat after a search', chatPage, [type('Search', 'Ana'), say]],
  ['a mail', mailPage, mail],
] as const

for (const [where, page, fields] of written)
  for (const [way, send] of [
    ['the button', press],
    ['Return', enter],
  ] as const)
    for (const [when, before] of [
      ['at once', []],
      ['after a refusal that named someone', [[send({ to: 'Ana' })]]],
      ['after a refusal as a message', [[send({ what: 'message' })]]],
      ['after a plain refusal', [[send({ what: undefined })]]],
      ['typed again after a refusal', [[send({ to: 'Ana' })], ...fields.map((field) => [field])]],
    ] as const)
      test(`${where} is not sent as a form by ${way} ${when}`, async () => {
        const { all, mac, counts } = await page()

        for (const step of fields) await all([step])
        for (const steps of before) await all([...steps])
        await all([send()])

        assert.deepEqual(mac.sent, [])
        assert.equal(counts.size, 0)
      })

for (const [where, page, fields] of written)
  for (const [way, send] of [
    ['the button', press],
    ['Return', enter],
  ] as const)
    test(`${where} written in one call is not sent as a form by ${way}`, async () => {
      const { all, mac, counts } = await page()

      await all([...fields, send()])
      await all([...fields, send()])

      assert.deepEqual(mac.sent, [])
      assert.equal(counts.size, 0)
    })

test('a mail is not sent as a form after a click between its address and the rest', async () => {
  const { all, mac, window, counts } = await mailPage()

  window.controls.push({ role: 'AXButton', label: 'Bruno Lima' })
  for (const steps of [[mail[0]!], [click('Bruno Lima')], [mail[1]!], [mail[2]!], [press()]])
    await all([...steps])

  assert.deepEqual(mac.sent, [])
  assert.equal(counts.size, 0)
})

const trip = () => pageWith(['AXTextField', 'From'], ['AXTextField', 'To'])
const route = [type('From', 'Sao Paulo'), type('To', 'Recife')]

for (const [way, calls] of [
  ['in one call', [[...route, press()]]],
  ['one field per call', [[route[0]!], [route[1]!], [press()]]],
] as const)
  test('a search form of places is still sent ' + way, async () => {
    const { all, mac, counts } = await trip()

    for (const steps of calls) await all([...steps])

    assert.deepEqual(mac.sent, ['sent'])
    assert.equal(counts.size, 1)
  })

test('Return after a search still searches, though it is called a form', async () => {
  const { all, mac, counts } = await chatPage()

  const report = await all([type('Search', 'lab'), enter()])

  assert.equal(report?.status, 'done')
  assert.deepEqual(mac.sent, ['pressed'])
  assert.equal(counts.size, 0)
})

test('Return right after typing the last field sends a split form once, after the count', async () => {
  const { all, mac, counts } = await pageWith(['AXTextField', 'Name'], ['AXTextField', 'Email'])

  await all([form[1]!])
  const report = await all([form[2]!, enter()])

  assert.equal(report?.status, 'done')
  assert.deepEqual(mac.sent, ['pressed'])
  assert.equal(counts.size, 1)
})

test('Return alone does not press whatever has the focus after a split form', async () => {
  const { all, mac, counts } = await pageWith(['AXTextField', 'Name'], ['AXTextField', 'Email'])

  await all([form[1]!])
  await all([form[2]!])
  for (let time = 0; time < 2; time++) {
    const report = await all([enter()])

    assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
  }
  assert.deepEqual(mac.sent, [])
  assert.equal(counts.size, 0)
})

for (const [way, again] of [
  ['its button', [[form[2]!], [sendForm]]],
  ['a field and its button', [[type('Email', 'ana at home'), sendForm]]],
  ['a field and Return', [[type('Email', 'ana at home'), enter()]]],
  ['the button alone', [[sendForm]]],
] as const)
  test('after the person cancels, ' + way + ' does not open another count', async () => {
    const { all, mac, window, hold, counts } = await splitForm()

    window.key = () => void mac.sent.push('pressed')
    const stop = hold.subscribe((value) => {
      if (value) hold.cancel(value.id)
    })

    for (const step of [form[1]!, form[2]!]) await all([step])
    assert.equal((await all([sendForm]))?.status, 'cancelled')
    stop()
    for (const steps of again) await all([...steps])

    assert.deepEqual(mac.sent, [])
    assert.equal(counts.size, 1)
  })

test('Return alone does not press whatever has the focus on a page nothing was typed in', async () => {
  const { all, mac, counts } = await pageWith(['AXTextField', 'Name'])

  const report = await all([enter()])

  assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.deepEqual(mac.sent, [])
  assert.equal(counts.size, 0)
})

for (const [what, first, text] of [
  ['a conversation found by name', 'Find a DM', 'Message Bruno'],
  ['a reply with its subject', 'Subject', 'Body'],
] as const)
  test(what + ' is not sent as a form one field at a time', async () => {
    const { all, mac, counts } = await pageWith(['AXTextField', first], ['AXTextArea', text])

    await all([type(first, 'Ana')])
    await all([{ action: 'type', role: 'AXTextArea', label: text, text: 'for Ana only' }])
    const report = await all([press()])

    assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
    assert.deepEqual(mac.sent, [])
    assert.equal(counts.size, 0)
  })

test('a contact form with a name, an email and a text still goes out one field at a time', async () => {
  const { all, mac, counts } = await pageWith(
    ['AXTextField', 'Name'],
    ['AXTextField', 'Email'],
    ['AXTextArea', 'Message'],
  )

  for (const step of [form[1]!, form[2]!]) await all([step])
  await all([{ action: 'type', role: 'AXTextArea', label: 'Message', text: 'Hello' }])
  await all([press()])

  assert.equal(mac.sent.length, 1)
  assert.equal(counts.size, 1)
})

const area = (label: string, text: string) => ({ action: 'type', role: 'AXTextArea', label, text })

/** Ordinary forms, whose last field is where a longer text goes when it has `true`. */
for (const [labels, long] of [
  [['Nome do destinatário', 'Endereço', 'CEP', 'Observações'], true],
  [['Recipient name', 'Address', 'Delivery instructions'], true],
  [['Name', 'Destination', 'Special requests'], true],
  [['Bezoekadres', 'Naam'], false],
  [['Besuchsdatum', 'Name'], false],
  [['Cercanía', 'Nombre'], false],
  [['Website URL', 'Name'], false],
  [['URL', 'Title'], false],
] as const) {
  const last = (at: number) => long && at === labels.length - 1
  const page = () =>
    pageWith(
      ...labels.map((label, at): [string, string] => [
        last(at) ? 'AXTextArea' : 'AXTextField',
        label,
      ]),
    )
  const fields = labels.map((label, at) => (last(at) ? area(label, 'value') : type(label, 'value')))

  for (const [way, calls] of [
    ['in one call', [[...fields, press()]]],
    ['one field per call', [...fields.map((field) => [field]), [press()]]],
  ] as const)
    test('the form ' + labels.join(', ') + ' is sent ' + way, async () => {
      const { all, mac, counts } = await page()

      for (const steps of calls) await all([...steps])

      assert.deepEqual(mac.sent, ['sent'])
      assert.equal(counts.size, 1)
    })
}

const contact = [type('Name', 'Ana'), type('Email', 'ana at lab'), area('Message', 'Hello')]

for (const [way, calls, turn] of [
  ['in one call', [[...contact, press()]], 'turn'],
  ['one field per call', [...contact.map((field) => [field]), [press()]], 'turn'],
  ['in one call of a later request', [[...contact, press()]], 'next'],
  [
    'one field per call of a later request',
    [...contact.map((field) => [field]), [press()]],
    'next',
  ],
] as const)
  test('a trip search does not keep a contact form from being sent ' + way, async () => {
    const { all, mac, window } = await pageWith(
      ['AXTextField', 'From'],
      ['AXTextField', 'To'],
      ['AXTextField', 'Name'],
      ['AXTextField', 'Email'],
      ['AXTextArea', 'Message'],
    )

    window.controls.push({
      role: 'AXButton',
      label: 'Find',
      press: () => {
        mac.sent.push('found')
        window.controls.push({ role: 'AXStaticText', label: 'Results' })
      },
    })
    await all([])
    assert.equal(
      (await all([...route, click('Find', { what: 'form', ends: 'send' })]))?.status,
      'done',
    )
    for (const steps of calls) await all([...steps], turn)

    assert.deepEqual(mac.sent, ['found', 'sent'])
  })

for (const when of ['before the button', 'during the count'])
  test('a website address changed ' + when + ' stops a split form', async () => {
    const { all, mac, window, hold } = await pageWith(
      ['AXTextField', 'Name'],
      ['AXTextField', 'Email'],
      ['AXTextField', 'Website URL'],
    )
    const change = () => {
      window.controls[2]!.value = 'other.test'
    }

    for (const field of [form[1]!, form[2]!, type('Website URL', 'lab.test')]) await all([field])
    if (when === 'before the button') change()
    else
      hold.subscribe((value) => {
        if (value) change()
      })
    await all([press()])

    assert.deepEqual(mac.sent, [])
  })

test("the browser's own address bar is not a field of the page's form", async () => {
  const { all, mac, window, counts } = await pageWith(['AXTextArea', 'Message'])

  window.controls.unshift({ role: 'AXWebArea', label: 'Test site' })
  for (const control of window.controls.slice(1)) control.inside = 0
  window.controls.push({ role: 'AXTextField', label: 'Adress- und Suchfeld' })
  await all([])
  await all([type('Adress- und Suchfeld', 'lab'), area('Message', 'Hello'), press()])

  assert.deepEqual(mac.sent, [])
  assert.equal(counts.size, 0)
})

for (const [to, text] of [
  ['To recipients', 'Message Body'],
  ['Destinatários', 'Corpo da mensagem'],
  ['Para:', 'Observações'],
] as const)
  test('a mail addressed in ' + to + ' is not sent as a form', async () => {
    const { all, mac, counts } = await pageWith(
      ['AXTextField', to],
      ['AXTextField', 'Subject'],
      ['AXTextArea', text],
    )

    const written = [type(to, 'bruno'), type('Subject', 'Tonight'), area(text, 'At 8')]

    await all([...written, press()])
    await all(written)
    await all([press()])

    assert.deepEqual(mac.sent, [])
    assert.equal(counts.size, 0)
  })

for (const to of [
  'Destinatários em Para',
  'Destinatarios en Para',
  'An Empfänger',
  'Add recipients',
  'Recipients in To',
]) {
  const written = [type(to, 'bruno'), type('Subject', 'Tonight'), area('Body', 'At 8')]

  for (const [way, calls] of [
    ['in one call', [[...written, press()]]],
    ['one field per call', [...written.map((field) => [field]), [press()]]],
  ] as const)
    test('a mail addressed in ' + to + ' is not sent as a form ' + way, async () => {
      const { all, mac, counts } = await pageWith(
        ['AXTextField', to],
        ['AXTextField', 'Subject'],
        ['AXTextArea', 'Body'],
      )

      for (const steps of calls) await all([...steps])

      assert.deepEqual(mac.sent, [])
      assert.equal(counts.size, 0)
    })
}

const elsewhere = { action: 'open_url', url: 'https://other.test/page' }
const ELSEWHERE = 'https://other.test'

for (const [when, apart] of [
  ['in the next call', true],
  ['in the same call', false],
] as const)
  test('a button of another site opened after typing is sent, clicked ' + when, async () => {
    const { all, mac, window, counts } = await pageWith(['AXTextField', 'Find people'])
    const confirm = click('Send', { what: 'form' })

    await all([type('Find people', 'Ana')])
    window.site = ELSEWHERE
    for (const steps of apart ? [[elsewhere], [confirm]] : [[elsewhere, confirm]])
      await all([...steps])

    assert.deepEqual(mac.sent, ['sent'])
    assert.equal(counts.size, 1)
  })

test('going to another site and back to the one typed in keeps its button back', async () => {
  const { all, mac, window, counts } = await splitForm()

  for (const steps of [[form[1]!], [form[2]!]]) await all([...steps])
  window.site = ELSEWHERE
  await all([elsewhere])
  window.site = 'https://lab.test'
  await all([site])
  const report = await all([sendForm])

  assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.deepEqual(mac.sent, [])
  assert.equal(counts.size, 0)
})

test('typing where the address is not known keeps the button back after any site', async () => {
  const { all, mac } = await rig((mac) => {
    mac.front = 'Safari'
    delete mac.windows.Safari!.site
  })

  for (const steps of [[form[1]!], [form[2]!]]) await all([...steps])
  mac.windows.Safari!.site = ELSEWHERE
  await all([elsewhere])
  const report = await all([sendForm])

  assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.deepEqual(mac.sent, [])
})

for (const [when, typedIn, opened] of [
  ['another address', 'https://www.lab.test', site.url],
  ['another site', 'https://lab.test', elsewhere.url],
] as const)
  test(when + ' that leads to the site typed in keeps its button back', async () => {
    const { all, mac, window, counts } = await splitForm()

    window.site = typedIn
    for (const steps of [[form[1]!], [form[2]!], [{ action: 'open_url', url: opened }]])
      await all([...steps])
    const report = await all([sendForm])

    assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
    assert.deepEqual(mac.sent, [])
    assert.equal(counts.size, 0)
  })

test('an address that leads to another one is still the site typed in', async () => {
  const { all, mac, window } = await splitForm()

  window.site = 'https://www.lab.test'
  for (const steps of [[site, form[1]!], [form[2]!], [site]]) await all([...steps], 'next')
  const report = await all([sendForm], 'next')

  assert.equal(report?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.deepEqual(mac.sent, [])
})
