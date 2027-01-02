// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { NO_DRAFTS } from './recipient.ts'
import { createStepPlace } from './step-place.ts'
import { refreshedForm, refusalCheck, safariForm } from './step-retry.ts'
import { readWorkSteps } from './work-step.ts'

import type { Sight } from './window-view.ts'

const TAB = '100:0/helper:1:1'
const page = (content: string, identity = 'first', around = content): Sight => ({
  window: { appPid: 10, windowId: 2, identity, site: 'https://lab.test' },
  page: true,
  pageContent: content,
  content,
  around,
  names: [],
  sentItems: [],
  screen: { app: 'Safari', title: 'Test', controls: [], more: false },
})

test('what was typed is not kept with what is left to send', () => {
  const steps = readWorkSteps([
    { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana at home' },
  ])!
  const shown = {
    window: page('form').window,
    content: null,
    tab: TAB,
    wrote: { tab: TAB, generation: 1, fields: steps },
  }
  const pending = new Map()
  const place = createStepPlace({
    steps,
    turnId: 'test',
    shown,
    drafts: NO_DRAFTS,
    pending,
    here: () => page('form').window,
    look: async () => null,
    appears: async () => true,
    wait: async () => false,
  })

  place.written(steps[0]!, true, TAB)

  assert.equal(pending.size, 1)
  assert.ok(!JSON.stringify([...pending.values()]).includes('Ana at home'))
})

test('a text left in another site does not hold a link that opens a reply', async () => {
  const reply = readWorkSteps([{ action: 'click', role: 'AXLink', label: 'Reply' }])!
  const mail = page('mail')
  const check = (site: string | undefined) =>
    createStepPlace({
      steps: reply,
      turnId: 'now',
      shown: null,
      drafts: NO_DRAFTS,
      pending: new Map([
        ['10', { window: { ...mail.window, site }, content: null, draft: null, turnId: 'before' }],
      ]),
      here: () => mail.window,
      look: async () => mail,
      appears: async () => true,
      wait: async () => false,
    }).check(0, false)

  assert.equal(await check('https://notes.test'), 'here')
  // What was written in this site, or nobody knows where, may still be what goes out.
  assert.equal(await check('https://lab.test'), 'recipient')
  assert.equal(await check(undefined), 'recipient')
})

function opening(items: object[], readings: Sight[]) {
  const steps = readWorkSteps(items)!
  const place = createStepPlace({
    steps,
    turnId: 'test',
    shown: null,
    drafts: NO_DRAFTS,
    pending: new Map(),
    here: () => page('loading').window,
    look: async () => readings.shift() ?? null,
    appears: async () => true,
    wait: async () => readings.length > 0,
  })

  return place
}

test('the first field waits for two matching page readings in the same window', async () => {
  const form = [
    { action: 'open_url', url: 'https://lab.test/form' },
    { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' },
    { action: 'type', role: 'AXTextField', label: 'City', text: 'Recife' },
    { action: 'click', role: 'AXButton', label: 'Send', ends: 'send', what: 'form' },
  ]
  const reads = ['header', 'fields', 'complete', 'complete'].map((part) => page(part))
  const place = opening(form, reads)

  await place.settle(0)
  assert.equal(await place.check(1, false), 'here')
  assert.equal(place.of(1)?.content, 'complete')
  assert.equal(reads.length, 0)
  const changed = opening(form, [page('loading'), page('done', 'other'), page('done', 'other')])

  await changed.settle(0)
  assert.equal(await changed.check(1, false), 'changed')
})

test('a changed Safari frame needs two new matching reads after a refusal, never on Continue', async () => {
  const form = [
    { action: 'open_url', url: 'https://lab.test/form' },
    { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' },
    { action: 'type', role: 'AXTextField', label: 'City', text: 'Recife' },
    { action: 'click', role: 'AXButton', label: 'Send', ends: 'send', what: 'form' },
  ]
  const reading = (content: string) => {
    const sight = page(content, 'first', 'unchanged')

    sight.window.bundleId = 'com.apple.Safari'
    sight.pageContent = 'same form'

    return sight
  }

  for (const trial of ['no refusal', 'paused', 'partial', 'other window', 'moving', 'stable']) {
    const last = reading(trial === 'moving' ? 'new menu' : 'menu')

    if (trial === 'partial') last.screen.more = true
    if (trial === 'other window') last.window.windowId++
    const place = opening(form, [reading('a'), reading('a'), reading('menu'), last])

    await place.settle(0)
    assert.equal(await place.check(1, false), 'here')
    const outcome = await place.check(1, trial === 'paused', trial !== 'no refusal')

    assert.equal(outcome, trial === 'stable' ? 'here' : 'changed', trial)
    assert.equal(place.of(1)?.content, trial === 'stable' ? 'menu' : 'a')
  }
})

test('only a complete matching page with a different named field can rule out a loading wait', async () => {
  const form = readWorkSteps([
    { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' },
    { action: 'click', role: 'AXButton', label: 'Send', ends: 'send', what: 'form' },
  ])!
  const { window, content } = page('form')
  const place = { window, content }

  for (const state of ['missing', 'present', 'partial', 'unnamed', 'changed', 'never seen']) {
    const sight = page(state === 'changed' ? 'next' : 'form')
    const label = state === 'unnamed' ? '' : state === 'present' ? 'Full Name' : 'City'

    sight.screen.controls.push({ role: 'AXTextField', label })
    sight.screen.more = state === 'partial'
    const shown = state === 'never seen' ? null : place
    const check = refusalCheck(form, 0, new AbortController().signal, shown)
    let waited = false
    const failure = await check('target_changed', {
      place,
      look: async () => sight,
      appears: async () => {
        waited = true

        return true
      },
    })

    assert.equal(waited, state !== 'missing', state)
    assert.equal(failure, state === 'missing' ? 'not_found' : null, state)
  }
})

test('a refused field is still in its place when only what is in the fields differs', async () => {
  const form = [
    { action: 'open_url', url: 'https://lab.test/form' },
    { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' },
    { action: 'type', role: 'AXTextField', label: 'City', text: 'Recife' },
    { action: 'click', role: 'AXButton', label: 'Send', ends: 'send', what: 'form' },
  ]
  const after = async (reading: Sight | null) => {
    const place = opening(form, [page('form'), page('form'), ...(reading ? [reading] : [])])

    await place.settle(0)
    assert.equal(await place.check(1, false), 'here')

    return { gone: await place.gone(1), content: place.of(1)?.content }
  }

  // The cursor went into the field and the browser drew its own button there.
  assert.deepEqual(await after(page('with button', 'first', 'form')), {
    gone: false,
    content: 'with button',
  })
  assert.deepEqual(await after(null), { gone: false, content: 'form' })
  assert.equal((await after(page('other page'))).gone, true)
  assert.equal((await after(page('with button', 'other', 'form'))).gone, true)
})

test('a connection lost between two fields does not forget the tab the first one was typed in', async () => {
  const form = [
    { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' },
    { action: 'type', role: 'AXTextField', label: 'Email', text: 'ana at lab' },
  ]
  const back = page('form')

  back.screen.controls.push({ role: 'AXTextField', label: 'Email' })
  const place = opening(form, [back])

  assert.equal(await place.check(0, false), 'here')
  place.written(readWorkSteps(form)![0]!, true, TAB)
  await place.settle(0, false)
  assert.equal(await place.check(1, true, false, true), 'here')
  assert.equal(place.of(1)?.tab, TAB)
})

test('delete after opening cannot follow a different title during the first reading', async () => {
  const place = opening(
    [
      { action: 'open_app', app: 'Messenger' },
      { action: 'click', role: 'AXButton', label: 'Delete', ends: 'delete' },
    ],
    [page('other', 'other')],
  )

  await place.settle(0)
  assert.equal(await place.check(1, false), 'changed')
})

test('a lookalike or unproven origin cannot take the fields of the page asked for', async () => {
  const form = [
    { action: 'open_url', url: 'https://lab.test/form' },
    { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' },
    { action: 'type', role: 'AXTextField', label: 'City', text: 'Recife' },
    { action: 'click', role: 'AXButton', label: 'Send', ends: 'send', what: 'form' },
  ]

  for (const site of ['https://other.test', 'http://lab.test', 'https://lab.test:8443', null]) {
    const sight = page('identical')

    sight.window.site = site
    const place = opening(form, [sight, sight])

    await place.settle(0)
    assert.notEqual(await place.check(1, false), 'here')
  }
})

test('a window that moved only around the page is looked at again before the first write', async () => {
  const form = readWorkSteps([
    { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' },
    { action: 'type', role: 'AXTextField', label: 'City', text: 'Recife' },
    { action: 'click', role: 'AXButton', label: 'Send', ends: 'send', what: 'form' },
  ])!
  const reading = (content: string, change: (sight: Sight) => void = () => {}) => {
    const sight = page(content, 'first', 'same surroundings')

    sight.window.bundleId = 'com.apple.Safari'
    sight.pageContent = 'same form'
    sight.tab = TAB
    change(sight)

    return sight
  }
  const shownPlace = (readings: Sight[], steps = form) => {
    const looked = reading('as looked')

    return createStepPlace({
      steps,
      turnId: 'test',
      shown: {
        window: looked.window,
        content: looked.content,
        form: safariForm(looked),
        tab: looked.tab,
      },
      drafts: NO_DRAFTS,
      pending: new Map(),
      here: () => looked.window,
      look: async () => (readings.length > 1 ? readings.shift()! : readings[0]!),
      appears: async () => true,
      wait: async () => false,
    })
  }
  const first = (readings: Sight[], paused = false, steps = form) =>
    shownPlace(readings, steps).check(0, paused)
  const moved = (change?: (sight: Sight) => void) => [reading('frame moved', change)]
  const refused = {
    'another page': moved((sight) => {
      sight.pageContent = 'another form'
    }),
    'other surroundings': moved((sight) => {
      sight.around = 'other surroundings'
    }),
    'another window': moved((sight) => sight.window.windowId++),
    'another origin': moved((sight) => {
      sight.window.site = 'https://other.test'
    }),
    'part of the page unread': moved((sight) => {
      sight.screen.more = true
    }),
    'still moving': [reading('frame moved'), reading('moved again')],
    'another tab': moved((sight) => {
      sight.tab = '100:0/helper:2:1'
    }),
    'another address': moved((sight) => {
      sight.tab = '100:0/helper:1:2'
    }),
    'no answer about the tab': moved((sight) => {
      delete sight.tab
    }),
    'another helper': moved((sight) => {
      sight.tab = '100:0/another:1:1'
    }),
    'Safari opened again': moved((sight) => {
      sight.tab = '200:0/another:1:1'
    }),
    'no number at the second reading': [
      reading('frame moved'),
      reading('frame moved', (sight) => {
        delete sight.tab
      }),
    ],
  }

  for (const [name, readings] of Object.entries(refused))
    assert.equal(await first(readings), 'changed', name)
  assert.equal(await first(moved(), true), 'changed', 'after a pause')
  assert.equal(await first(moved()), 'here')

  // With nothing moved at all, only a number that differs stops: without one, it is as it was.
  const same = (tab?: string) => [
    reading('as looked', (sight) => {
      sight.tab = tab
    }),
  ]

  assert.equal(await first(same('100:0/helper:2:1')), 'changed', 'the same content in another tab')
  assert.equal(await first(same('100:0/helper:2:1'), true), 'changed', 'another tab after a pause')
  assert.equal(
    await first(same('100:0/helper:1:2')),
    'changed',
    'the same content, another address',
  )
  assert.equal(await first(same()), 'here', 'no answer')
  assert.equal(await first(same('100:0/another:1:1')), 'here', 'another helper')
  // Opened again, the browser is another process with another window, which stops as it always did.
  const reopened = reading('as looked', (sight) => {
    sight.tab = '200:0/another:1:1'
    sight.window.appPid++
    sight.window.windowId++
  })

  assert.equal(await first([reopened]), 'changed', 'Safari opened again')

  for (const send of [
    { action: 'click', role: 'AXButton', label: 'Send', ends: 'send', what: 'form' },
    { action: 'keys', keys: 'enter', ends: 'send', what: 'form' },
  ])
    assert.equal(await first(moved(), false, readWorkSteps([send])!), 'changed', send.action)

  const readings = [reading('as looked')]
  const written = shownPlace(readings)

  assert.equal(await written.check(0, false), 'here')
  await written.settle(0)
  readings[0] = reading('frame moved')
  assert.equal(await written.check(1, false), 'changed', 'after a write in these steps')

  const switched = [reading('as looked')]
  const typing = shownPlace(switched)

  assert.equal(await typing.check(0, false), 'here')
  await typing.settle(0)
  switched[0] = same('100:0/helper:1:2')[0]!
  assert.equal(
    await typing.check(1, false),
    'here',
    'the page changed its address as it was filled',
  )
  switched[0] = same('100:0/helper:2:1')[0]!
  assert.equal(await typing.check(1, false), 'changed', 'another tab between two fields')
})

test('only typing goes on when a button of Safari is renamed beside a long page', async () => {
  const [type, click] = readWorkSteps([
    { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' },
    { action: 'click', role: 'AXButton', label: 'Next' },
  ])!
  const sight = page('renamed button', 'first', 'read to its start')

  sight.window.bundleId = 'com.apple.Safari'
  sight.tab = TAB
  sight.screen.more = true
  sight.unnamedButtons = 'as shown'
  const place = { window: sight.window, content: 'as shown', form: 'as shown', tab: TAB }
  const read = (step: typeof type) => refreshedForm(false, sight, async () => sight, step!, place)

  assert.equal(await read(type), sight)
  assert.equal(await read(click), null)
})
