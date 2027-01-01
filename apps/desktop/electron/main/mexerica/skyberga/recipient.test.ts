// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { openNames } from './window-names.ts'
import { afterStep, NO_DRAFTS, recipientOf } from './recipient.ts'
import { readWorkSteps, sendsOnReturn } from './work-step.ts'

import type { AxSnapshot } from './ax-resolver.ts'

type Node = [role: string, label: string, parent?: number]
const names = (windowTitle: string, nodes: Node[] = [], bundleId = 'test.messenger') =>
  openNames({
    bundleId,
    appName: 'Messenger',
    windowTitle,
    nodes: nodes.map(([role, label, parent], index) => ({
      index,
      role,
      label,
      parent_index: parent ?? null,
    })),
  } as unknown as AxSnapshot)

test('the title says who is open, whole and never by a part of a name', () => {
  assert.ok(names('Ana').includes('ana'))
  assert.ok(names('(2) Ana | Messenger').includes('ana'))
  assert.ok(names('Ana (DM) - Team - Messenger').includes('ana'))
  for (const title of ['Ana Paula', 'Ana, Bia', 'Ana & Bia', 'Mariana - Messenger', 'Messenger'])
    assert.ok(!names(title).includes('ana'), title)
  assert.ok(!names('Bia - Messenger').includes('messenger'))
  assert.ok(!names('Ana (escola) - Messenger').includes('ana'))
})

test('only the heading right above the message counts, not a list or what a message says', () => {
  const field: Node = ['AXTextArea', 'Message']

  assert.ok(names('Messenger', [['AXHeading', 'Ana'], field]).includes('ana'))
  assert.ok(
    !names('Messenger', [['AXHeading', 'Ana'], ['AXHeading', 'Bia'], field]).includes('ana'),
  )
  assert.ok(!names('Messenger', [['AXRow', ''], ['AXHeading', 'Ana', 0], field]).includes('ana'))
  assert.ok(!names('Messenger', [['AXStaticText', 'Ana'], field]).includes('ana'))
  assert.ok(!names('Messenger', [field, ['AXHeading', 'Ana']]).includes('ana'))
})

/** What is left after a call that only wrote a text. */
const left = readWorkSteps([
  { action: 'type', role: 'AXTextArea', label: 'Message', text: 'Hi' },
])!.reduce(afterStep, NO_DRAFTS)

test('a message has to say who it is for, and a form does not', () => {
  const text = (label: string, value: string, role = 'AXTextField') => ({
    action: 'type',
    role,
    label,
    text: value,
  })
  const send = (extra: object) => ({ action: 'click', role: 'AXButton', label: 'Send', ...extra })
  const first = (...steps: object[]) => recipientOf(readWorkSteps(steps)!, 0, NO_DRAFTS)

  assert.deepEqual(first(text('Message', 'Hi'), send({ what: 'message', to: '@Ana' })), {
    name: 'ana',
    form: false,
  })
  assert.deepEqual(first(text('Message', 'Hi'), send({})), { name: null, form: false })
  assert.deepEqual(first(text('Name', 'Ana'), text('City', 'Recife'), send({ what: 'form' })), {
    name: null,
    form: true,
  })
  assert.equal(first(text('Message', 'Hi')), null)
  assert.equal(first(send({ label: 'Reply' })), null)
  assert.deepEqual(first(send({ ends: 'send' })), { name: null, form: false })
  assert.deepEqual(recipientOf(readWorkSteps([send({})])!, 0, left), { name: null, form: false })
  const mail = send({ what: 'message', to: 'ana@lab.test' })

  assert.equal(first(text('To', 'ana@lab.test'), text('Body', 'Hi', 'AXTextArea'), mail), null)
  assert.deepEqual(first(text('Body', 'ana@lab.test', 'AXTextArea'), mail), {
    name: 'ana@lab.test',
    form: false,
  })
  assert.deepEqual(first(text('Message', 'Hi', 'AXTextArea'), { action: 'keys', keys: 'return' }), {
    name: null,
    form: false,
  })
})

test('only how the title begins names who is open, never the program, the site or the team', () => {
  const page = (title: string, nodes: Node[] = []) => names(title, nodes, 'com.google.Chrome')

  assert.ok(names('Ana (DM) - Team - Messenger').includes('ana'))
  assert.ok(!names('Ana (DM) - Team - Messenger').includes('team'))
  assert.ok(page('(3) Ana | WhatsApp - Google Chrome - Work').includes('ana'))
  for (const title of ['WhatsApp', '(3) WhatsApp', 'WhatsApp - Google Chrome - Ana'])
    assert.deepEqual(page(title), [], title)
  assert.ok(!page('Ana | WhatsApp - Google Chrome - Work').includes('whatsapp'))
  assert.ok(!page('Ana | WhatsApp - Google Chrome - Work').includes('work'))
  assert.ok(names('#ana - Messenger').includes('#ana'))
  assert.ok(!names('#ana - Messenger').includes('ana'))
})

test('a heading written inside a message cannot pass for who is open', () => {
  const field: Node = ['AXTextArea', 'Message']

  assert.deepEqual(names('Bia - Messenger', [['AXHeading', 'Ana'], field]), [])
  assert.ok(
    names('Bia - Messenger', [['AXHeading', 'Bia'], ['AXHeading', 'Ana'], field]).includes('bia'),
  )
  assert.deepEqual(names('Messenger', [['AXHeading', 'Bia'], ['AXHeading', 'Ana'], field]), [])
})

test('among several headings, the one the message field says too is who is open', () => {
  const page = (field: object, windowTitle = 'Chats', first = 'Chats') =>
    openNames({
      bundleId: 'com.apple.Safari',
      appName: 'Safari',
      windowTitle,
      nodes: [
        { role: 'AXHeading', title: first },
        { role: 'AXHeading', title: 'Bia' },
        { role: 'AXTextArea', ...field },
        { role: 'AXTextField', description: 'smart search field' },
      ].map((node, index) => ({ ...node, index, parent_index: null })),
    } as unknown as AxSnapshot)

  assert.deepEqual(page({ description: 'Write to Bia' }), ['bia'])
  assert.deepEqual(page({ title: 'Message @Bia' }), ['bia'])
  assert.deepEqual(page({ description: 'Write a message' }), [])
  assert.deepEqual(page({ description: 'Write to Ana Bia' }, 'Chats', 'Ana Bia'), [])
  assert.deepEqual(page({ description: 'Write to Ana Bia' }), [])
  assert.deepEqual(page({ description: 'Reply to Caio about Bia' }), [])
  assert.deepEqual(page({ description: 'Write to Bia', title: 'Message Caio' }), [])
  assert.deepEqual(page({ description: 'Escreva para Bia' }), ['bia'])
  assert.deepEqual(page({ description: 'Write to Bia' }, 'Chats', 'Caio'), [])
  assert.deepEqual(page({ description: 'Write to Caio' }), [])
  // What is typed in the field, and a search box, name nobody.
  assert.deepEqual(page({ label: 'Say hi to Bia' }), [])
  assert.deepEqual(page({ description: 'Search in Bia' }), [])
  assert.deepEqual(page({ description: 'Write to Bia' }, 'Caio - Chats - Safari'), [])
})

test('text waits to be sent through other clicks and calls, and a search does not', () => {
  const type = (label: string, role = 'AXTextField') => ({
    action: 'type',
    role,
    label,
    text: 'Ana',
  })
  const click = (label: string, extra = {}) => ({
    action: 'click',
    role: 'AXButton',
    label,
    ...extra,
  })
  const enter = { action: 'keys', keys: 'return' }
  const at = (steps: object[], index: number, drafts = NO_DRAFTS) =>
    recipientOf(readWorkSteps(steps)!, index, drafts)
  const nobody = { name: null, form: false }

  assert.deepEqual(at([type('Message'), click('Emoji'), click('Send')], 2), nobody)
  assert.deepEqual(at([click('Emoji'), click('Send')], 1, left), nobody)
  const open = (app: string) => ({ action: 'open_app', app })
  const chat = [open('Messenger'), type('Message'), open('Notes')]

  assert.equal(at([...chat, click('Send')], 3), null)
  assert.deepEqual(at([...chat, open('Messenger'), click('Send')], 4), nobody)
  assert.deepEqual(at([...chat, open('Messenger'), enter], 4), nobody)
  assert.equal(at([...chat, { action: 'open_url', url: 'https://lab.test' }, enter], 4), null)
  // Written before any app was named, so it may be in the one that comes next.
  assert.deepEqual(at([type('Message'), open('Notes'), click('Send')], 2), nobody)
  // Fields of another place do not make a form of this message.
  assert.deepEqual(
    at(
      [
        open('Notes'),
        type('Name'),
        open('Messenger'),
        type('Message'),
        click('Send', { what: 'form' }),
      ],
      4,
    ),
    nobody,
  )
  assert.deepEqual(at([type('Message'), enter], 1), nobody)
  assert.deepEqual(at([type('Message #research'), enter], 1), nobody)
  assert.deepEqual(at([type('Search', 'AXTextArea'), enter], 1), nobody)
  assert.deepEqual(
    at(
      [
        { action: 'open_url', url: 'https://lab.test' },
        type('Message'),
        open('Notes'),
        open('Safari'),
        enter,
      ],
      4,
    ),
    nobody,
  )
  assert.deepEqual(at([type('Message'), click('Emoji'), enter], 2), nobody)
  assert.equal(at([type('Search'), enter], 1), null)
  assert.equal(at([type('', 'AXSearchField'), enter], 1), null)
  assert.equal(readWorkSteps([enter])![0]!.ends, null)
  assert.equal(sendsOnReturn(readWorkSteps([enter])!, left)[0]!.ends, 'send')
  const page = [{ action: 'open_url', url: 'https://lab.test' }, enter]

  assert.equal(sendsOnReturn(readWorkSteps(page)!, left)[1]!.ends, null)
})

test('a name typed in a search box is not an address, and a lone message is not a form', () => {
  const type = (label: string, text: string, role = 'AXTextField') => ({
    action: 'type',
    role,
    label,
    text,
  })
  const send = (what: string, to?: string) => ({
    action: 'click',
    role: 'AXButton',
    label: 'Send',
    what,
    ...(to && { to }),
  })
  const first = (...steps: object[]) => recipientOf(readWorkSteps(steps)!, 0, NO_DRAFTS)

  assert.deepEqual(
    first(type('Search', 'Ana'), type('', 'Hi', 'AXTextArea'), send('message', 'Ana')),
    {
      name: 'ana',
      form: false,
    },
  )
  assert.deepEqual(
    first(type('Para:', 'Ana'), type('', 'Hi', 'AXTextArea'), send('message', 'Ana')),
    { name: 'ana', form: false },
  )
  assert.deepEqual(first(type('', 'Hi', 'AXTextArea'), send('form')), { name: null, form: false })
})

test('Return starts a new line in an app for writing, and sends in any other', () => {
  const note = { action: 'type', role: 'AXTextArea', text: 'one' }
  const steps = readWorkSteps([note, { action: 'keys', keys: 'return' }])!

  assert.equal(steps[1]!.ends, 'send')
  assert.equal(sendsOnReturn(steps, NO_DRAFTS, 'com.apple.Notes')[1]!.ends, null)
  assert.equal(sendsOnReturn(steps, NO_DRAFTS, 'com.apple.MobileSMS')[1]!.ends, 'send')
})

test('Return in a search box searches, also when it was marked as sending a form', () => {
  const type = (label: string) => ({ action: 'type', role: 'AXTextField', label, text: 'apple' })
  const enter = { action: 'keys', keys: 'return', ends: 'send', what: 'form' }
  const ends = (...steps: object[]) => readWorkSteps(steps)!.at(-1)!.ends

  assert.equal(ends(type('Search'), enter), null)
  assert.equal(ends(type('Message'), enter), 'send')
  assert.equal(ends(type('Search'), { ...enter, to: 'Bia' }), 'send')
  assert.equal(ends(type('Search'), { ...enter, what: 'message' }), 'send')
  assert.equal(ends(type('Search'), { ...enter, keys: 'cmd+return' }), 'send')
})

test('a field name that repeats itself is read at once, as anyone who can name a field may', () => {
  const addressed = (label: string) =>
    readWorkSteps([{ action: 'type', role: 'AXTextField', label, text: 'x' }])!.reduce(
      afterStep,
      NO_DRAFTS,
    ).addressed.size

  for (const word of ['to ', 'an ']) {
    const started = performance.now()

    assert.equal(addressed(word.repeat(28) + 'x'), 0)
    assert.equal(addressed(word.repeat(28)), 1)
    assert.ok(performance.now() - started < 1000, word)
  }
})
