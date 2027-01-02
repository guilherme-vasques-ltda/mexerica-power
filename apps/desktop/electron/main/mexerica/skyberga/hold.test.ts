// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { setImmediate as next } from 'node:timers/promises'

import { answerOf } from './answer-words.ts'
import { ANSWER_MS, createHold } from './hold.ts'
import { isBarQuestion, isBarUpdate, isPanelRequest } from './host-wire.ts'

import type { Hold, HoldFor } from './hold.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

const grant: SkybergaGrant = {
  userId: 'u',
  deviceId: 'd',
  conversationId: 'chat',
  sessionId: 'session',
  generation: 1,
  mode: 'act',
}
const go = { grant, lookAgain: false }
const send: HoldFor = { kind: 'send', what: 'message', to: 'Ana' }

function rig(lookAgain = false) {
  const hold = createHold(
    { subscribe: () => () => {} },
    { checkpoint: async () => ({ grant, lookAgain }) },
  )
  const seen: Hold[] = []

  hold.subscribe((value) => {
    if (value) seen.push(value)
  })

  return {
    hold,
    seen,
    async ask(what = send, painted = true) {
      const answer = hold.wait(grant, what, new AbortController().signal)

      await next()
      const now = hold.current()!

      if (painted) hold.shown(now.id, now.check)

      return { answer, now }
    },
  }
}

test('only a yes to this question, once it was seen, goes on', async () => {
  const r = rig()
  const first = await r.ask(send, false)

  r.hold.accept(first.now.id)
  assert.equal(r.hold.answer('sim'), 'answered')
  assert.equal(r.hold.current(), first.now, 'a yes to what nobody saw is no yes')
  r.hold.shown(first.now.id, randomUUID())
  r.hold.accept(first.now.id)
  assert.equal(r.hold.current(), first.now)
  r.hold.cancel(first.now.id)
  assert.equal(await first.answer, 'cancelled')
  const second = await r.ask()

  r.hold.accept(first.now.id)
  assert.equal(r.hold.current(), second.now, 'an old yes answers nothing new')
  r.hold.accept(second.now.id)
  assert.deepEqual(await second.answer, go)
  assert.equal(r.seen.length, 2)
})

test('no answer is a no, and a question nobody could see is told apart', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const r = rig()
  const silent = await r.ask()

  t.mock.timers.tick(ANSWER_MS - 1)
  assert.ok(r.hold.current())
  t.mock.timers.tick(1)
  assert.equal(await silent.answer, 'cancelled')
  const unseen = await r.ask(send, false)

  t.mock.timers.tick(5000)
  assert.equal(await unseen.answer, 'notice_unavailable')
  const alone = createHold({ subscribe: () => () => {} }, { checkpoint: async () => go })

  assert.equal(
    await alone.wait(grant, send, new AbortController().signal),
    'notice_unavailable',
    'with no bar nothing goes',
  )
})

test('what is said answers it, and anything else is a no and the next request', async () => {
  const r = rig()

  for (const [said, kind, how, outcome] of [
    ['Sim', 'send', 'answered', go],
    ['Skyberga, pode enviar.', 'send', 'answered', go],
    ['não', 'send', 'answered', 'cancelled'],
    ['sim, mas para a Bia', 'send', 'change', 'cancelled'],
    ['pode apagar', 'send', 'change', 'cancelled'],
    ['pode apagar', 'delete', 'answered', go],
    ['só 30 reais', 'pay', 'change', 'cancelled'],
  ] as const) {
    const { answer } = await r.ask({ ...send, kind })

    assert.equal(r.hold.answer(said), how, said)
    assert.deepEqual(await answer, outcome, said)
    assert.equal(r.hold.takeChange(), how === 'change' ? kind : null)
    assert.equal(r.hold.takeChange(), null, 'told once')
  }
  assert.equal(r.hold.answer('sim'), null, 'with nothing asked it is an ordinary request')
})

test('yes and no are understood in every language of the app', () => {
  for (const yes of 'yes sim sí si oui sì ja tak да так ya はい 네 是 ใช่ हाँ হ্যাঁ ہاں heẽ'.split(
    ' ',
  ))
    assert.equal(answerOf(yes, 'send'), 'yes', yes)
  for (const no of 'no não non nein nie нет ні tidak いいえ 아니요 不 ไม่ नहीं না نہیں nahániri'.split(
    ' ',
  ))
    assert.equal(answerOf(no, 'send'), 'no', no)
})

test('a pause before it is shown asks for a new look first', async () => {
  const r = rig(true)

  assert.equal(await r.hold.wait(grant, send, new AbortController().signal), 'interrupted')
  assert.deepEqual(r.seen, [])
})

test('the bar wire takes the question and its answers, and no other text', () => {
  const id = randomUUID()
  const check = randomUUID()
  const ending = { ...send, id, check }
  const frame = {
    step: null,
    needs: null,
    hold: false,
    missed: false,
    job: null,
    ending,
    halt: 'stopped',
    live: null,
    hearsStop: false,
  }
  const proof = { type: 'holdShown', id, check, x: 140, y: 80 }

  for (const kind of ['send', 'delete', 'pay'])
    assert.equal(isBarUpdate({ ...frame, ending: { ...ending, kind } }), true)
  assert.equal(isBarUpdate({ ...frame, missed: 'yes' }), false)
  assert.equal(isBarUpdate({ ...frame, halt: 'paused' }), false)
  assert.equal(isBarUpdate({ ...frame, live: 'needs' }), true)
  assert.equal(isBarUpdate({ ...frame, live: 'what was said' }), false)
  assert.equal(isBarUpdate({ ...frame, hearsStop: 'pare' }), false)
  const goal = { action: 'message', outcome: 'sent' }
  const job = { over: true, goals: [goal], yours: false }

  assert.equal(isBarUpdate({ ...frame, job }), true)
  for (const other of [
    { over: 'yes' },
    { yours: null },
    { goals: null },
    { goals: Array(21).fill(goal) },
    { goals: [{ ...goal, to: 'Bia' }] },
    { goals: [{ ...goal, action: 'type' }] },
    { goals: [{ ...goal, outcome: 'changed' }] },
    { text: 'a message' },
  ])
    assert.equal(isBarUpdate({ ...frame, job: { ...job, ...other } }), false)
  for (const [message, fits] of [
    ['Bom dia, equipe!\nAté já 👩‍👧', true],
    [null, true],
    ['', false],
    ['a'.repeat(20_001), false],
    ['A\u202eB', false],
    ['A\u200bB', false],
    ['A\tB', false],
  ] as const)
    assert.equal(isBarUpdate({ ...frame, ending: { ...ending, message } }), fits)
  assert.equal(isBarUpdate({ ...frame, ending: { ...ending, kind: 'pay', message: 'a' } }), false)
  for (const kind of ['approve', 'delete'])
    for (const [message, fits] of [
      ['Allow downloads on “lab.test”?', true],
      [null, false],
    ] as const)
      assert.equal(isBarUpdate({ ...frame, ending: { ...ending, kind, message } }), fits)
  for (const type of ['holdYes', 'holdCancel', 'holdHidden'])
    assert.equal(isPanelRequest({ type, id }), true)
  assert.equal(isPanelRequest(proof), true)
  for (const other of [
    { kind: 'keys' },
    { to: 'Bia\nOther' },
    { to: 'A\u202eB' },
    { to: ' '.repeat(5) },
    { what: 'draft' },
    { text: 'a message' },
    { check: 'old' },
  ])
    assert.equal(isBarUpdate({ ...frame, ending: { ...ending, ...other } }), false)
  for (const other of [
    { x: 0 },
    { y: -1 },
    { x: Infinity },
    { y: NaN },
    { check: 1 },
    { id: '' },
    { text: 'no' },
  ])
    assert.equal(isPanelRequest({ ...proof, ...other }), false)
  assert.equal(isPanelRequest({ type: 'holdYes', id, check }), false)
})

test('undo said while a send is asked ends the question as a no, and the next send asks again', async () => {
  const r = rig()

  for (const words of ['desfaz', 'undo']) {
    const { answer, now } = await r.ask()

    assert.equal(r.hold.answer(words), 'change', words)
    assert.equal(await answer, 'cancelled', words)
    r.hold.accept(now.id)
    assert.equal(r.hold.current(), null, 'a late yes is for nothing')
  }
  const again = await r.ask()

  assert.equal(again.now.kind, 'send')
  r.hold.cancel(again.now.id)
  assert.equal(await again.answer, 'cancelled')
})

test('access to an app takes a click: a yes in words leaves the question open', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const access: HoldFor = { kind: 'app_access', what: 'other', to: 'reminders' }
  const r = rig()
  const told: string[] = []

  r.hold.onUnconfirmed((code) => told.push(code))
  const first = await r.ask(access)

  assert.ok(isBarQuestion(first.now))
  assert.equal(r.hold.answer('sim'), 'answered')
  assert.equal(r.hold.hear('pode', first.now.id), 'answered')
  assert.equal(r.hold.hear('pode', null), 'answered')
  assert.equal(r.hold.current(), first.now)
  assert.deepEqual(told, ['yes_needs_click', 'yes_needs_click', 'yes_needs_click'])
  r.hold.accept(first.now.id)
  assert.deepEqual(await first.answer, go)

  const second = await r.ask(access)

  assert.equal(r.hold.answer('agora não'), 'answered')
  assert.equal(await second.answer, 'cancelled')

  const third = await r.ask(access)

  t.mock.timers.tick(ANSWER_MS)
  assert.equal(await third.answer, 'cancelled')
})

test('the bar takes the question about access only for the three apps', () => {
  const question = { id: randomUUID(), check: randomUUID(), kind: 'app_access', what: 'other' }

  for (const to of ['reminders', 'calendar', 'notes'])
    assert.ok(isBarQuestion({ ...question, to }), to)
  for (const to of ['contacts', 'Mail', null]) assert.ok(!isBarQuestion({ ...question, to }))
  assert.ok(!isBarQuestion({ ...question, to: 'notes', message: 'Allow everything?' }))
})
