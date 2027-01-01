// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'
import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'

import type { FakeMac } from './fake-mac.ts'

jumpClock()

const send = [
  { action: 'open_app', app: 'Messenger' },
  { action: 'type', role: 'AXTextField', label: 'Message', text: 'Ticket' },
  { action: 'click', role: 'AXButton', label: 'Deliver', what: 'message', to: 'Bia' },
]
const note = [
  { action: 'open_app', app: 'Notes' },
  { action: 'type', role: 'AXTextArea', text: 'A note' },
  { action: 'keys', keys: 'cmd+s', what: 'note', to: 'Journal' },
]

async function rig(change?: (mac: FakeMac) => void) {
  const mac = fakeMac()

  change?.(mac)
  const { steps, controller, hold } = await fakeSession(mac)
  let id = 0
  const run = (actions: object[], turn = 'turn') => {
    const work = 'id-' + String(++id)

    steps.start(controller.grant()!, turn, work, readWorkSteps(actions)!)

    return steps.wait(work, 12_000)
  }

  return { run, mac, hold }
}

test('a delivery waits for Cancel even when the Bot omitted the send marker', async () => {
  const { run, mac, hold } = await rig()
  const labels = ['Deliver', 'Deliver now', 'Delivery details', 'Delivered']
  const kind = (label: string) =>
    readWorkSteps([{ action: 'click', role: 'AXButton', label }])?.[0]?.ends

  assert.deepEqual(labels.map(kind), ['send', 'send', null, null])
  hold.subscribe((notice) => {
    if (notice) hold.cancel(notice.id)
  })
  assert.equal((await run(send))?.status, 'cancelled')
  assert.deepEqual(mac.sent, [])
})

test('the same request cannot restart a cancelled send with a new work id', async () => {
  const { run, mac, hold } = await rig()
  const explicit = [...send.slice(0, 2), { ...send[2], ends: 'send' }]
  const off = hold.subscribe((notice) => {
    if (notice) hold.cancel(notice.id)
  })

  assert.equal((await run(explicit))?.status, 'cancelled')
  off()
  const before = [...mac.acted]

  assert.equal((await run([]))?.status, 'done')
  assert.equal((await run(explicit))?.status, 'cancelled')
  assert.deepEqual(mac.acted, before)
  assert.deepEqual(mac.sent, [])
  assert.equal((await run(explicit, 'asked-again'))?.status, 'done')
  assert.deepEqual(mac.sent, ['message:Ticket'])
})

for (const confirmed of [true, false]) {
  test(`the question comes once for a repeated ${confirmed ? 'confirmed' : 'uncertain'} delivery`, async () => {
    const { run, mac, hold } = await rig((desktop) => {
      if (!confirmed)
        desktop.windows.Messenger!.controls[1]!.press = () => desktop.sent.push('attempt')
    })
    const asked = new Set<string>()

    hold.subscribe((notice) => {
      if (notice) asked.add(notice.id)
    })
    const result = await run([...send, ...send.slice(1)])

    assert.equal(asked.size, 1)
    assert.equal(result?.status, 'uncertain')
    assert.equal((await run(send))?.steps.at(-1)?.reason, 'already_handled')
    assert.deepEqual(mac.sent, [confirmed ? 'message:Ticket' : 'attempt'])
  })
}

test('a shortcut that depends on the current app gets its own question', async () => {
  const { run, mac, hold } = await rig((desktop) => {
    const chat = desktop.windows.Messenger!

    chat.key = (now) => chat.controls[1]!.press!(now)
  })
  const asked = new Set<string>()

  hold.subscribe((notice) => {
    if (notice) asked.add(notice.id)
  })
  const result = await run([
    ...send,
    { ...send[1], text: 'Second ticket' },
    { action: 'keys', keys: 'cmd+shift+d', to: 'Bia' },
  ])

  assert.equal(result?.status, 'done')
  assert.equal(asked.size, 2)
  assert.deepEqual(mac.sent, ['message:Ticket', 'message:Second ticket'])
})

for (const cancelled of [true, false]) {
  test(`writing in another app cannot revive a ${cancelled ? 'cancelled' : 'doubtful'} delivery`, async () => {
    const { run, mac, hold } = await rig((desktop) => {
      desktop.windows.Messenger!.controls[1]!.press = () => desktop.sent.push('attempt')
    })
    const off = hold.subscribe((notice) => {
      if (notice && cancelled) hold.cancel(notice.id)
    })
    const first = await run(send)

    off()
    assert.equal(first?.status, cancelled ? 'cancelled' : 'uncertain')
    assert.equal((await run(note.slice(0, 2)))?.status, 'done')
    const repeated = await run([{ action: 'switch_app', app: 'Messenger' }, send[2]!])

    assert.deepEqual(mac.sent, cancelled ? [] : ['attempt'])
    assert.equal(repeated?.status, first.status)
    if (!cancelled) assert.equal(repeated.steps.at(-1)?.reason, 'already_handled')
  })
}

test('the sent item must match the message, not the last text written in another app', async () => {
  const { run, mac } = await rig((desktop) => {
    const chat = desktop.windows.Messenger!
    const sendNow = chat.controls[1]!.press!

    chat.controls[1]!.press = (now) => {
      sendNow(now)
      chat.controls.push({ role: 'AXStaticText', label: 'Sent: Ticket' })
    }
  })

  assert.equal((await run(send.slice(0, 2)))?.status, 'done')
  assert.equal((await run(note.slice(0, 2)))?.status, 'done')
  const result = await run([{ action: 'switch_app', app: 'Messenger' }, send[2]!])

  assert.equal(result?.steps.at(-1)?.sentItem, true)
  assert.deepEqual(mac.sent, ['message:Ticket'])
})

for (const written of [true, false]) {
  test(`a ${written ? 'confirmed' : 'doubtful'} save cannot be replayed in a later list`, async () => {
    let saves = 0
    const { run, mac } = await rig((desktop) => {
      const window = desktop.windows.Notes!

      window.file = 0
      window.key = () => {
        saves++
        if (written) window.file!++
      }
    })
    const first = await run(note)

    assert.equal(first?.status, written ? 'done' : 'uncertain')
    assert.equal(first?.steps.at(-1)?.saved, written ? true : undefined)
    const before = [...mac.acted]

    assert.equal((await run([]))?.status, 'done')
    const replay = await run([...send.slice(0, 1), ...note])

    assert.equal(replay?.steps[0]?.reason, 'already_handled')
    assert.deepEqual(replay.left, [])
    assert.equal(saves, 1)
    assert.deepEqual(mac.acted, before)
    const byKey = await run([{ action: 'keys', keys: 'cmd+s' }])

    assert.equal(byKey?.steps.at(-1)?.reason, 'already_handled')
    assert.equal(saves, 1)
  })
}

test('a longer contact name suggested for an exact recipient cannot receive the draft', async () => {
  const { run, mac } = await rig((desktop) => {
    desktop.windows.Messenger!.title = 'Bia Helena - Messenger'
  })
  const result = await run([...send.slice(0, 2), { ...send[2], ends: 'send' }])

  assert.equal(result?.steps.at(-1)?.reason, 'recipient_unknown')
  assert.deepEqual(mac.sent, [])
  assert.equal(mac.windows.Messenger!.controls[0]?.value, undefined)
})

test('in the turn of a saved request only what it has goes out, however it is worded', async () => {
  const again = [send[0]!, { ...send[1], text: 'Other words' }, send[2]!]
  const other = [...again.slice(0, 2), { ...send[2], to: 'Ana' }]
  const sent = async (planned: object[] | undefined, next: object[]) => {
    const mac = fakeMac()
    const { steps, controller } = await fakeSession(mac)
    const run = (id: string, actions: object[]) => {
      const work = readWorkSteps(actions)!
      const all = planned && readWorkSteps(planned)!

      steps.start(controller.grant()!, 'saved-1', id, work, undefined, undefined, all)

      return steps.wait(id, 12_000)
    }

    await run('one', send)
    const reason = (await run('two', next))?.steps.at(-1)?.reason

    return [mac.sent, reason]
  }

  assert.deepEqual(await sent(send, again), [['message:Ticket'], 'already_handled'])
  assert.deepEqual(await sent(send, other), [['message:Ticket'], 'target_changed'])
  assert.deepEqual((await sent([...send, ...again], again))[0], [
    'message:Ticket',
    'message:Other words',
  ])
  // Two messages a person asked the Bot for are two messages.
  assert.deepEqual((await sent(undefined, again))[0], ['message:Ticket', 'message:Other words'])
})

test('a saved request in the middle of a turn does not make it forget what it sent', async () => {
  const mac = fakeMac()
  const { steps, controller } = await fakeSession(mac)
  let id = 0
  const run = (actions: object[], turn: string) => {
    const work = readWorkSteps(actions)!
    const name = 'id-' + String(++id)

    steps.start(
      controller.grant()!,
      turn,
      name,
      work,
      undefined,
      undefined,
      turn.startsWith('saved-') ? work : undefined,
    )

    return steps.wait(name, 12_000)
  }

  assert.equal((await run(send, 'agent'))?.status, 'done')
  assert.equal((await run(note.slice(0, 1), 'saved-1'))?.status, 'done')
  assert.equal((await run(note.slice(0, 1), 'saved-2'))?.status, 'done')
  assert.equal((await run(send, 'agent'))?.steps.at(-1)?.reason, 'already_handled')
  assert.deepEqual(mac.sent, ['message:Ticket'])
  assert.equal((await run(send, 'asked-again'))?.status, 'done')
  assert.deepEqual(mac.sent, ['message:Ticket', 'message:Ticket'])
})

test('a session that starts over with a saved request leaves the next turn free to send', async () => {
  const mac = fakeMac()
  const { steps, controller, owner } = await fakeSession(mac)
  let id = 0
  const run = (actions: object[], turn: string) => {
    const work = readWorkSteps(actions)!
    const name = 'id-' + String(++id)
    const planned = turn.startsWith('saved-') ? work : undefined

    steps.start(controller.grant()!, turn, name, work, undefined, undefined, planned)

    return steps.wait(name, 12_000)
  }

  assert.equal((await run(note.slice(0, 1), 'agent'))?.status, 'done')
  const { sessionId, generation } = controller.grant()!

  await controller.command(owner, { type: 'stop', sessionId, generation })
  // What the session before it left behind is put away first.
  for (let tries = 0; !controller.grant() && tries < 50; tries++) {
    await controller.command(owner, { type: 'start', conversationId: owner.conversationId })
    await new Promise((done) => setTimeout(done, 20))
  }
  assert.notEqual(controller.grant()?.sessionId, sessionId)
  assert.equal((await run(note.slice(0, 1), 'saved-1'))?.status, 'done')
  assert.equal((await run(send, 'agent'))?.status, 'done')
  assert.deepEqual(mac.sent, ['message:Ticket'])
})
