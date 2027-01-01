// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { createLiveQuestion } from '../../skyberga/live/live-question.ts'
import { refused, toolDone } from '../../skyberga/live/live-transport.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { returnThatSends } from './return-question.ts'
import { questionOf } from './step-activity.ts'
import { readWorkSteps } from './work-step.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { FakeMac } from './fake-mac.ts'
import type { StepWindow } from './window-view.ts'

const DRAFT = 'a draft nobody sent'
const MESSAGE: AxFacts = { role: 'AXTextArea', label: 'Message' }
const SEARCH: AxFacts = { role: 'AXTextField', label: 'Search' }
const enter = { action: 'keys', keys: 'return' } as const
const open = { action: 'open_app', app: 'Messenger' }
const find = { action: 'type', role: 'AXTextField', label: 'Search', text: 'Bia' }

/** The person's own text waits in Messenger. A Return in the search box opens that conversation. */
function macWithDraft(focus: () => AxFacts | null) {
  const mac = fakeMac()
  const chat = mac.windows.Messenger!
  let at: AxFacts | null = null

  chat.controls[0]!.value = DRAFT
  chat.controls.push({ role: 'AXTextField', label: 'Search' })
  chat.key = (now, keys) => {
    if (keys === 'return' && at?.label !== 'Search') now.sent.push(DRAFT)
  }
  mac.focusOf = () => {
    at = focus()

    return at
  }

  return mac
}

async function run(
  mac: FakeMac,
  yes: boolean,
  list: object[] = [open, enter],
  mode: 'act' | 'background' = 'act',
) {
  const { steps, controller, hold } = await fakeSession(mac, { bar: false, startMode: () => mode })
  const asked: string[] = []

  hold.subscribe((now) => {
    if (!now) return
    asked.push(now.kind)
    assert.deepEqual(mac.sent, [], 'nothing goes out before the answer')
    hold.shown(now.id, now.check)
    setTimeout(() => (yes ? hold.accept(now.id) : hold.cancel(now.id)), 20)
  })
  const id = randomUUID()

  steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!)
  const report = await steps.wait(id, 60_000)

  return { asked, sent: mac.sent, status: report?.status }
}

const NO = { asked: ['send'], sent: [], status: 'cancelled' }

test('Return on a text the person left written asks first, and a no leaves it there', async () => {
  assert.deepEqual(
    await run(
      macWithDraft(() => MESSAGE),
      false,
    ),
    NO,
  )
  const yes = await run(
    macWithDraft(() => MESSAGE),
    true,
  )

  assert.deepEqual([yes.asked, yes.sent], [['send'], [DRAFT]])
})

test('in the background, with the app behind another, it asks too', async () => {
  for (const yes of [false, true]) {
    const mac = macWithDraft(() => MESSAGE)

    mac.behind = true
    mac.front = 'Notes'
    const { asked, sent } = await run(mac, yes, undefined, 'background')

    assert.deepEqual([asked, sent], [['send'], yes ? [DRAFT] : []])
  }
})

test('an app that takes a while to say where the cursor is still gets the question', async () => {
  for (const first of [null, { role: 'AXWindow' }])
    for (const times of [1, 2, 3, 5]) {
      let reads = 0
      const mac = macWithDraft(() => (reads++ < times ? first : MESSAGE))
      const { asked, sent } = await run(mac, false)

      assert.deepEqual([asked, sent], [['send'], []], `${first?.role} ${times}`)
    }
})

test('an app that never says which field has the cursor is asked about', async () => {
  for (const role of ['AXWindow', 'AXWebArea', 'AXGroup', 'AXScrollArea', 'AXUnknown'])
    assert.deepEqual(
      await run(
        macWithDraft(() => ({ role, title: 'Search' })),
        false,
      ),
      NO,
      role,
    )
})

test('only the first Return after a search is part of it', async () => {
  let searching = true
  const mac = macWithDraft(() => (searching ? SEARCH : MESSAGE))
  const key = mac.windows.Messenger!.key!

  mac.windows.Messenger!.key = (now, keys) => {
    key(now, keys)
    searching = false
  }
  assert.deepEqual(await run(mac, false, [open, find, enter, enter]), NO)
  const once = await run(
    macWithDraft(() => SEARCH),
    false,
    [open, find, enter],
  )

  assert.deepEqual([once.asked, once.sent], [[], []])
})

test('a search written without moving the cursor does not let a Return send what is under it', async () => {
  const left: AxFacts[] = [
    MESSAGE,
    { role: 'AXTextArea' },
    { role: 'AXTextField', label: 'Message' },
    { role: 'AXWindow' },
  ]

  for (const focus of left)
    for (const yes of [false, true]) {
      const { asked, sent } = await run(
        macWithDraft(() => focus),
        yes,
        [open, find, enter],
      )

      assert.ok(!sent.length || asked.length === 1, JSON.stringify([focus, yes, asked, sent]))
      if (!yes) assert.deepEqual(sent, [], JSON.stringify(focus))
    }
  for (const focus of [SEARCH, { role: 'AXTextField' }]) {
    const { asked, status } = await run(
      macWithDraft(() => focus),
      false,
      [open, find, enter],
    )

    assert.deepEqual([asked, status], [[], 'done'], JSON.stringify(focus))
  }
})

async function live(
  focus: () => AxFacts | null,
  {
    yes = false,
    typed = false,
    bundle = 'test.messenger',
    during,
  }: {
    yes?: boolean
    typed?: boolean
    bundle?: string
    during?: (mac: FakeMac) => void
  } = {},
) {
  const mac = fakeMac()

  for (const app of ['Messenger', 'Safari'])
    mac.windows[app]!.key = (now, keys) => void now.sent.push(app + ':' + keys)
  mac.windows.Messenger!.bundle = bundle
  mac.front = 'Messenger'
  mac.focusOf = focus
  const { controller, hold, direct, surface } = await fakeSession(mac, { bar: false })
  let asked = 0

  hold.subscribe((now) => {
    if (!now) return
    asked++
    assert.deepEqual(mac.sent, [])
    hold.shown(now.id, now.check)
    during?.(mac)
    setTimeout(() => (yes ? hold.accept(now.id) : hold.cancel(now.id)), 20)
  })
  const question = createLiveQuestion(hold, surface, focus, 10)

  if (typed) question.typed('AXTextField', 'Search', 'Bia')
  const guarded = question.guard(async (step, grant, signal, there) => {
    const result = await direct(step, grant, signal, there)

    return result === 'done' ? toolDone : refused(result)
  })

  await guarded(enter, controller.grant()!, new AbortController().signal)
  question.dispose()

  return [asked, mac.sent]
}

test('a Return said to Live in an event asks, as it may invite the guests', async () => {
  const guests = { role: 'AXTextField', label: 'Guests' }

  assert.deepEqual(await live(() => guests, { bundle: 'com.apple.iCal' }), [1, []])
})

test('Live asks by where the cursor is when the key goes out, not by what was typed before', async () => {
  assert.deepEqual(await live(() => MESSAGE, { typed: true }), [1, []])
  for (const first of [null, { role: 'AXWindow' }]) {
    let reads = 0

    assert.deepEqual(await live(() => (reads++ < 2 ? first : MESSAGE)), [1, []])
  }
  assert.deepEqual(await live(() => MESSAGE, { yes: true }), [1, ['Messenger:return']])
})

test('a yes said to Live is only for the window it was asked about', async () => {
  const during = (mac: FakeMac) => {
    mac.front = 'Safari'
  }

  assert.deepEqual(await live(() => MESSAGE, { yes: true, during }), [1, []])
})

test('the question of a payment never hides what its button says', () => {
  const to = (label: string, told?: string) =>
    questionOf(
      readWorkSteps([
        { action: 'click', role: 'AXButton', label, ends: 'send', ...(told && { to: told }) },
      ])![0]!,
    ).to

  for (const told of ['$5 to Lab', '€500 to Lab', 'Lab', '$500 to Lab'])
    assert.equal(to('Pay $500', told), '$500')
  assert.equal(to('Pagar R$ 1.200,00', 'R$ 1 para Loja .200,00'), 'R$ 1.200,00')
  assert.equal(to('Buy now', '$500 to Lab'), null)
})

test('only a Return in a field that may send is asked about', () => {
  const sends = (focus: AxFacts | null, bundleId = 'test.messenger', keys = 'return') =>
    returnThatSends(
      readWorkSteps([{ action: 'keys', keys }])![0]!,
      { bundleId } as StepWindow,
      () => focus,
    )?.ends ?? null

  assert.equal(sends({ role: 'AXTextArea' }), 'send')
  assert.equal(sends({ role: 'AXTextField', label: 'Message' }), 'send')
  assert.equal(sends({ role: 'AXComboBox' }), 'send')
  assert.equal(sends({ role: 'AXTextField', label: 'x'.repeat(1000) }), 'send')
  assert.equal(sends({ role: 'AXTextArea', label: 'Write\nhere' }), 'send')
  assert.equal(sends(SEARCH), null)
  assert.equal(sends({ role: 'AXTextField', nameField: true }, 'com.apple.finder'), null)
  assert.equal(sends({ role: 'AXTextField' }, 'com.apple.finder'), null)
  assert.equal(sends({ role: 'AXButton', label: 'OK' }), null)
  assert.equal(sends({ role: 'AXTextArea' }, 'com.apple.Notes'), null)
  assert.equal(sends({ role: 'AXTextArea' }, undefined, 'tab'), null)
  assert.equal(sends(null), null)
})
