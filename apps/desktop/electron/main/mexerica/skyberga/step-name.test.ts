// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { focusFacts } from './confirm-policy.ts'
import { fitsNameField } from './live-keys.ts'
import { readWorkSteps } from './work-step.ts'

import type { Hold } from './hold.ts'

const key = (keys: string) => ({ action: 'keys', keys })
const type = (text: string) => ({ action: 'type', role: 'AXTextField', text })

/** Finder with one selected file, whose name opens in a window of its own on Return. */
async function finder({ opens = true, closesOn = '', cancels = true } = {}) {
  const mac = fakeMac()
  const files: string[] = []
  const field: string[] = []
  const names: string[] = []
  let name = 'old'
  const changed = (at: string) =>
    mac.windows[at]!.controls.push({ role: 'AXStaticText', label: 'x' })

  mac.windows.Finder = {
    ...mac.windows.Notes!,
    pid: 50,
    id: 500,
    app: 'Finder',
    bundle: 'com.apple.finder',
    title: 'Documents',
    controls: [],
    key: (mac, keys) => {
      files.push(keys)
      changed('Finder')
      if (keys === 'return' && opens) mac.front = 'Name'
    },
  }
  mac.windows.Name = {
    ...mac.windows.Finder,
    id: 501,
    title: '',
    unreadable: true,
    controls: [],
    key: (mac, keys) => {
      field.push(keys)
      changed('Name')
      if (keys.startsWith('name:')) name = keys.slice(5)
      if (keys === 'return') {
        names.push(name)
        mac.front = 'Finder'
      }
      if (keys === closesOn) mac.front = 'Finder'
    },
  }
  mac.front = 'Finder'
  mac.nameField = () => mac.front === 'Name'
  const session = await fakeSession(mac, { holdMs: 5, bar: true })
  const notices: Hold[] = []
  let count = 0

  session.hold.subscribe((notice) => {
    if (!notice) return
    notices.push(notice)
    if (cancels) session.hold.cancel(notice.id)
  })
  const run = async (steps: object[], turn = 'turn') => {
    const id = 'work-' + String(++count)
    const grant = session.controller.grant()!

    session.steps.start(grant, turn, id, readWorkSteps(steps)!)

    return (await session.steps.wait(id, 5000, grant.sessionId))!
  }

  return { mac, run, files, field, names, notices }
}

const reasons = (report: { steps: { reason?: string }[] }) =>
  report.steps.flatMap(({ reason }) => reason ?? [])

test('a file is renamed in Finder with no countdown and no recipient', async () => {
  const r = await finder()
  const report = await r.run([key('return'), type('new'), key('return')])

  assert.equal(report.status, 'done')
  assert.deepEqual(reasons(report), [])
  assert.deepEqual(report.marks, [])
  assert.deepEqual(r.files, ['return'])
  assert.deepEqual(r.field, ['name:new', 'return'])
  assert.deepEqual(r.names, ['new'])
  assert.deepEqual(r.notices, [])
})

test('a rename made one call at a time stays in the name field', async () => {
  const r = await finder()

  for (const step of [key('return'), type('new'), key('return')])
    assert.equal((await r.run([step]))?.status, 'done')
  assert.deepEqual(r.names, ['new'])
  assert.deepEqual(r.files, ['return'])
  assert.deepEqual(r.notices, [])
})

test('erasing and moving inside a name field never counts as deleting a file', async () => {
  const r = await finder()
  const keys = [
    'delete',
    'cmd+delete',
    'cmd+backspace',
    'opt+delete',
    'shift+delete',
    'cmd+forwarddelete',
    'left',
    'cmd+right',
    'return',
  ]
  const report = await r.run([key('return'), ...keys.map(key)])

  assert.equal(report.status, 'done')
  assert.deepEqual(r.field, keys)
  assert.deepEqual(r.files, ['return'])
  assert.deepEqual(r.notices, [])
})

test('a key meant for a name field that never opened does not reach the selected file', async () => {
  for (const step of [key('cmd+delete'), key('delete'), type('new')]) {
    const r = await finder({ opens: false })
    const report = await r.run([key('return'), step])

    assert.equal(report.status, 'failed')
    assert.deepEqual(reasons(report), ['target_changed'])
    assert.deepEqual(r.files, ['return'])
  }
})

for (const move of ['cmd+a', 'left']) {
  test(`no field opens: ${move} and then ⌘⌫ in one list stops before the erasing`, async () => {
    const r = await finder({ opens: false })
    const report = await r.run([key('return'), key(move), key('cmd+delete')])

    assert.equal(report.status, 'failed')
    assert.deepEqual(reasons(report), ['target_changed'])
    assert.deepEqual(r.files, ['return', move])
  })

  test(`no field opens: ${move} and then ⌘⌫ in three calls stops before the erasing`, async () => {
    const r = await finder({ opens: false })

    await r.run([key('return')])
    await r.run([key(move)])
    const report = await r.run([key('cmd+delete')])

    assert.equal(report.status, 'failed')
    assert.deepEqual(reasons(report), ['target_changed'])
    assert.deepEqual(r.files, ['return', move])
  })
}

test('after the refusal, erasing and typing stay off the files for the same request', async () => {
  const r = await finder({ opens: false })

  await r.run([key('return')])
  await r.run([key('cmd+a')])
  for (const step of [key('cmd+delete'), key('cmd+delete'), type('new'), key('cmd+delete')])
    assert.deepEqual(reasons(await r.run([step])), ['target_changed'])
  assert.deepEqual(r.files, ['return', 'cmd+a'])
})

test('erasing again after a name field closed in the middle is refused too', async () => {
  const r = await finder({ closesOn: 'left' })

  await r.run([key('return'), key('left'), key('cmd+delete')])
  assert.deepEqual(reasons(await r.run([key('cmd+delete')])), ['target_changed'])
  assert.deepEqual(r.files, ['return'])
})

test('after the refusal, a click on the file gives the erasing back to Finder', async () => {
  const r = await finder({ opens: false, cancels: false })

  r.mac.windows.Finder!.controls.push({ role: 'AXButton', label: 'File' })
  await r.run([key('return'), key('cmd+delete')])
  const click = await r.run([{ action: 'click', role: 'AXButton', label: 'File' }])

  assert.equal(click.status, 'done')
  assert.equal((await r.run([key('cmd+delete')])).status, 'done')
  assert.equal(r.files.at(-1), 'cmd+delete')
  assert.deepEqual(new Set(r.notices.map(({ kind }) => kind)), new Set(['delete']))
})

test('after the refusal, a name field that does open takes the typing', async () => {
  const r = await finder({ opens: false })

  await r.run([key('return'), key('cmd+delete')])
  r.mac.windows.Finder!.key = (mac) => {
    mac.front = 'Name'
  }
  const report = await r.run([key('return'), type('new'), key('return')])

  assert.equal(report.status, 'done')
  assert.deepEqual(r.field, ['name:new', 'return'])
  assert.deepEqual(r.files, ['return'])
})

test('a new request is not held by an earlier refusal', async () => {
  const r = await finder({ opens: false, cancels: false })

  await r.run([key('return'), key('cmd+delete')])
  const report = await r.run([key('cmd+delete')], 'next')

  assert.equal(report.status, 'done')
  assert.deepEqual(r.files, ['return', 'cmd+delete'])
})

test('going to a folder, selecting all and copying is not held by the Return', async () => {
  const r = await finder({ opens: false })
  const keys = ['cmd+shift+g', 'return', 'cmd+a', 'cmd+c']
  const report = await r.run(keys.map(key))

  assert.equal(report.status, 'done')
  assert.deepEqual(reasons(report), [])
  assert.deepEqual(r.files, keys)
})

test('a Return asked for in an earlier request does not hold a later one', async () => {
  for (const before of [['return'], ['return', 'cmd+a']]) {
    const r = await finder({ opens: false, cancels: false })

    await r.run(before.map(key))
    const report = await r.run([key('cmd+delete')], 'next')

    assert.equal(report.status, 'done')
    assert.deepEqual(r.files, [...before, 'cmd+delete'])
  }
})

test('a field that never opens is waited for once, not by every step', async () => {
  const r = await finder({ opens: false })
  const began = performance.now()
  const report = await r.run([key('return'), ...Array.from({ length: 5 }, () => key('left'))])

  assert.equal(report.status, 'done')
  assert.ok(performance.now() - began < 3000)
})

test('a name field that closes in the middle keeps what is left off the file', async () => {
  const r = await finder({ closesOn: 'left' })
  const report = await r.run([key('return'), key('left'), key('cmd+delete')])

  assert.equal(report.status, 'failed')
  assert.deepEqual(reasons(report), ['target_changed'])
  assert.deepEqual(r.field, ['left'])
  assert.deepEqual(r.files, ['return'])
})

test('a name field that closes right after it was seen keeps the key off the file', async () => {
  const r = await finder()
  let seen = false

  r.mac.nameField = () => {
    const open = r.mac.front === 'Name'

    if (open && !seen) {
      seen = true
      r.mac.front = 'Finder'
    }

    return open
  }
  const report = await r.run([key('return'), key('cmd+delete')])

  assert.equal(report.status, 'failed')
  assert.deepEqual(reasons(report), ['target_changed'])
  assert.deepEqual(r.files, ['return'])
})

for (const before of [[[key('return')], [type('new')]], [[key('return'), type('new')]]]) {
  const calls = String(before.length)

  test(`with another app in front, a Return for the name sends nothing there (${calls})`, async () => {
    const r = await finder()
    const sent: string[] = []

    r.mac.windows.Messenger!.key = (_, keys) => sent.push(keys)
    for (const steps of before) await r.run(steps)
    r.mac.front = 'Messenger'
    for (let again = 0; again < 2; again++)
      assert.deepEqual(reasons(await r.run([key('return')])), ['target_changed'])
    assert.deepEqual(sent, [])
    assert.deepEqual(r.names, [])
    // The window the Bot was last shown is the other app, so the first look back only finds the field.
    r.mac.front = 'Name'
    await r.run([key('return')])
    await r.run([key('return')])
    assert.deepEqual(r.names, ['new'])
    assert.deepEqual(sent, [])
  })
}

const toBia = { ...key('return'), ends: 'send', what: 'message', to: 'Bia' }
const message = { action: 'type', role: 'AXTextField', label: 'Message', text: 'hi' }

/** The person leaves the name open and goes to the conversation with Bia. */
async function awayToBia(turn: string, steps: object[]) {
  const r = await finder({ cancels: false })
  const sent: string[] = []

  r.mac.windows.Messenger!.key = (_, keys) => sent.push(keys)
  await r.run([key('return'), type('new')])
  r.mac.front = 'Messenger'

  return { ...r, sent, report: await r.run(steps, turn) }
}

for (const [asked, turn] of [
  ['in a later request', 'next'],
  ['in the same request', 'turn'],
] as const)
  test(`a Return that sends to someone, ${asked}, goes out with its count`, async () => {
    const r = await awayToBia(turn, [toBia])

    assert.deepEqual(reasons(r.report).includes('target_changed'), false)
    assert.deepEqual(r.sent, ['return'])
    assert.equal(new Set(r.notices.map(({ id }) => id)).size, 1)
    assert.deepEqual(r.names, [])
  })

test('a name left open does not keep a later request from writing and sending', async () => {
  const r = await awayToBia('next', [message, toBia])

  assert.deepEqual(reasons(r.report).includes('target_changed'), false)
  assert.equal(r.mac.windows.Messenger!.controls[0]!.value, 'hi')
  assert.deepEqual(r.sent, ['return'])
  assert.equal(new Set(r.notices.map(({ id }) => id)).size, 1)
})

test('a name field that closed between two calls refuses the key once', async () => {
  const r = await finder({ cancels: false })

  await r.run([key('return'), key('left')])
  r.mac.front = 'Finder'
  const report = await r.run([key('cmd+delete')], 'next')

  assert.deepEqual(reasons(report), ['target_changed'])
  assert.deepEqual(r.files, ['return'])
  // Asked again after looking, it is the Finder's own key once more: to the Trash, after a yes.
  assert.equal((await r.run([key('cmd+delete')], 'again'))?.status, 'done')
  assert.deepEqual(r.files, ['return', 'cmd+delete'])
  assert.deepEqual(
    r.notices.map(({ kind }) => kind),
    ['delete'],
  )
})

test('deleting a selected file for good still counts, and other keys stay locked in a name field', async () => {
  const r = await finder()

  assert.equal((await r.run([key('opt+cmd+delete')]))?.status, 'cancelled')
  assert.deepEqual(
    r.notices.map(({ kind }) => kind),
    ['delete'],
  )
  assert.deepEqual(r.files, [])
  const report = await r.run([key('return'), key('tab')], 'next')

  assert.deepEqual(reasons(report), ['locked'])
  assert.deepEqual(r.field, [])
})

test('a name field takes only keys that edit or commit a name', () => {
  for (const keys of [
    'delete',
    'cmd+backspace',
    'opt+forwarddelete',
    'left',
    'opt+shift+right',
    'shift+up',
    'cmd+a',
    'return',
    'escape',
  ])
    assert.ok(fitsNameField(keys), keys)
  for (const keys of [
    'opt+cmd+delete',
    'cmd+shift+delete',
    'ctrl+delete',
    'cmd+down',
    'cmd+up',
    'a',
    'tab',
    'cmd+v',
    'cmd+w',
    'cmd+return',
    'shift+return',
  ])
    assert.ok(!fitsNameField(keys), keys)
})

test('the helper may call only a text field a name field', () => {
  const said = { focus: 'control', role: 'AXTextField', nameField: true }

  assert.deepEqual(focusFacts(said), { role: 'AXTextField', nameField: true })
  assert.equal(focusFacts({ ...said, role: 'AXSecureTextField' }), null)
  assert.equal(focusFacts({ ...said, nameField: 'yes' }), null)
})
