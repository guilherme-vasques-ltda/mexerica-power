import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type {
  MetaPdfConnectionView,
  MetaPdfOffer,
  MetaPdfResult,
} from '../../../shared/mexerica/meta-pdf'
import type { MetaPdfWindowApi } from './api'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const teamId = 'team-1'
const clock = { now: Date.UTC(2026, 11, 21, 12) }
const question = 'Quais são os prazos de pagamento?'
const calls: Record<string, unknown[]> = {}
let view: MetaPdfConnectionView
let proof: unknown
let previewed: (input: { question: string }) => Promise<unknown>
let ran: () => Promise<unknown>
let tested: () => Promise<unknown>

const offer = (patch: Partial<MetaPdfOffer> = {}): MetaPdfOffer => ({
  approvalId: 'approval-1',
  expiresAt: clock.now + 110_000,
  destination: { provider: 'meta', model: 'muse-spark-1.3', payerLabel: 'Conta da Ana' },
  file: { id: 'file-1', name: 'contrato-exemplo.pdf', bytes: 2_400_000 },
  question,
  coverage: { pages: 72, textThrough: 72, visualThrough: 50 },
  maxUsdMicros: 1_315_072,
  ...patch,
})
const answer: MetaPdfResult = {
  text: 'O pagamento vence no dia 10.',
  sources: [{ page: 4, kind: 'text', excerpt: 'vence no dia 10', verification: 'unverified' }],
  coverage: { pages: 72, textThrough: 72, visualThrough: 50 },
}
const proven = () => ({
  destination: { provider: 'meta', model: 'muse-spark-1.3', payerLabel: 'Conta da Ana' },
  expiresAt: Date.UTC(2027, 0, 19),
})

function reset() {
  view = { status: 'configured', revision: 'rev-1', payerLabel: 'Conta da Ana' }
  proof = proven()
  previewed = async () => ({ ok: true, value: offer() })
  ran = async () => ({ ok: true, value: answer })
  tested = async () => {
    proof = proven()

    return { ok: true, value: proof }
  }
  for (const key of Object.keys(calls)) delete calls[key]
}
reset()

function log<T>(name: string, value: unknown, result?: T): T {
  calls[name] ??= []
  calls[name].push(value)

  return result as T
}
const api: MetaPdfWindowApi = {
  connection: async (value) => log('connection', value, view),
  connect: async (input) => {
    log('connect', input)
    view = { status: 'configured', revision: 'rev-2', payerLabel: input.payerLabel }

    return { ok: true, value: view }
  },
  revoke: async (input) => {
    log('revoke', input)
    view = { status: 'missing' }

    return { ok: true, value: null }
  },
  test: async (value) => log('test', value, tested() as never),
  available: async (value) => log('available', value, proof as never),
  preview: async (input) => log('preview', input, previewed(input) as never),
  run: async (input) => log('run', input, ran() as never),
  discard: async (input) => log('discard', input, { ok: true as const, value: null }),
}

Object.assign(dom, { api: { metaPdf: api } })

const { createRoot } = await import('react-dom/client')
const { MetaPdfDialog } = await import('./MetaPdfDialog')
const { metaPdfApi } = await import('./api')
const body = dom.document.body
const host = dom.document.createElement('div')

body.append(host)
let root: ReturnType<typeof createRoot> | undefined

async function settle() {
  for (let i = 0; i < 6; i++) await act(async () => new Promise((done) => setTimeout(done, 0)))
}

async function show() {
  root = createRoot(host as unknown as HTMLElement)
  await act(async () =>
    root?.render(
      <MetaPdfDialog teamId={teamId} api={api} now={() => clock.now} onClose={() => {}} />,
    ),
  )
  await settle()
}

const text = () => body.textContent ?? ''
const button = (label: string) =>
  [...body.querySelectorAll('button')].find((item) => item.textContent?.trim() === label) as
    HTMLButtonElement | undefined

async function click(label: string) {
  const target = button(label)

  assert.ok(target, `button ${label}`)
  await act(async () => target.click())
  await settle()
}

async function type(selector: string, value: string) {
  const field = body.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement
  const setter = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(field) as object,
    'value',
  )?.set

  await act(async () => {
    setter?.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  reset()
})

test('the review names file, question, destination, payer, ceiling, coverage and the limits', async () => {
  await show()
  assert.match(text(), /100 pages/u)
  assert.match(text(), /first 50 pages/u)
  assert.equal(button('Choose PDF and review')?.disabled, true)
  await type('textarea', question)
  await click('Choose PDF and review')
  assert.deepEqual(calls.preview, [{ teamId, question }])
  const shown = text()

  assert.match(shown, /contrato-exemplo\.pdf/u)
  assert.match(shown, /Up to 72 pages of text and 50 of images/u)
  assert.doesNotMatch(shown, /Pages read|Sent to|store: false/u)
  assert.match(shown, /Destination/u)
  assert.match(shown, /muse-spark-1\.3/u)
  assert.match(shown, /Conta da Ana/u)
  assert.match(shown, /\$1\.32/u)
  assert.match(shown, new RegExp(question.replace('?', '\\?'), 'u'))
  assert.match(shown, /storage turned off\. That does not guarantee Meta keeps nothing/u)
  assert.match(shown, /does not guarantee Meta keeps nothing/u)
  assert.match(shown, /no guarantee the whole document is read/u)
  assert.match(shown, /not saved in the chat history/u)
  assert.equal(calls.run, undefined)
})

test('send runs the reviewed approval once and the answer stays out of the history', async () => {
  let release: () => void = () => {}

  ran = () =>
    new Promise((done) => {
      release = () => done({ ok: true, value: answer })
    })
  await show()
  await type('textarea', question)
  await click('Choose PDF and review')
  await click('Send to Meta')
  assert.equal(button('Send to Meta')?.disabled, true)
  await act(async () => button('Send to Meta')?.click())
  assert.deepEqual(calls.run, [{ teamId, approvalId: 'approval-1' }])
  await act(async () => release())
  await settle()
  assert.match(text(), /O pagamento vence no dia 10/u)
  assert.match(text(), /Page 4/u)
  assert.match(text(), /Not checked/u)
  assert.match(text(), /were not checked against the PDF/u)
  assert.match(text(), /Not saved in the chat history/u)
})

test('a saved key without a test is not offered for reading, and the test is separate', async () => {
  proof = null
  await show()
  assert.match(text(), /Saved on this computer/u)
  assert.match(text(), /Not proven yet/u)
  assert.match(text(), /Saving the key does not prove it works/u)
  assert.equal(body.querySelector('textarea'), null)
  assert.equal(calls.test, undefined)
  await click('Test connection')
  assert.deepEqual(calls.test, [teamId])
  assert.ok(body.querySelector('textarea'))
  await click('Documents key')
  assert.match(text(), /Proven until/u)
  await click('Continue')
  assert.ok(body.querySelector('textarea'))
})

test('a proof past its expiry counts as not proven', async () => {
  proof = { ...proven(), expiresAt: clock.now - 1 }
  await show()
  assert.match(text(), /Not proven yet/u)
})

test('connecting stores a documents key with its payer, and revoking asks first', async () => {
  view = { status: 'missing' }
  proof = null
  await show()
  assert.match(text(), /image and voice keys are not used here/u)
  assert.match(text(), /no conversation is opened with Meta/u)
  assert.equal(button('Save key')?.disabled, true)
  await type('input[type="password"]', 'meta-exemplo-0000000000000000')
  await type('input[maxlength="80"]', 'Conta da Ana')
  await click('Save key')
  assert.deepEqual(calls.connect, [
    { teamId, key: 'meta-exemplo-0000000000000000', payerLabel: 'Conta da Ana' },
  ])
  assert.match(text(), /Not proven yet/u)
  await click('Remove key')
  assert.equal(calls.revoke, undefined)
  assert.match(text(), /Remove the documents key\?/u)
  await click('Remove key')
  assert.deepEqual(calls.revoke, [{ teamId, revision: 'rev-2' }])
  assert.ok(body.querySelector('input[type="password"]'))
})

for (const [issue, words] of [
  ['page_limit', /more than 100 pages/u],
  ['protected_pdf', /protected by a password/u],
  ['cost_unverified', /could not be proven/u],
] as const)
  test(`a refused preview (${issue}) says nothing was sent`, async () => {
    previewed = async () => ({ ok: false, issue })
    await show()
    await type('textarea', question)
    await click('Choose PDF and review')
    assert.match(text(), words)
    assert.match(text(), /nothing was sent/iu)
    assert.equal(button('Send to Meta'), undefined)
  })

test('an offer for another question or past the page limit is not shown', async () => {
  for (const bad of [
    offer({ question: 'outra pergunta' }),
    offer({ coverage: { pages: 101, textThrough: 101, visualThrough: 50 } }),
    offer({ coverage: { pages: 72, textThrough: 72, visualThrough: 72 } }),
    { ...offer(), destination: { provider: 'other', model: 'x', payerLabel: 'y' } },
  ]) {
    previewed = async () => ({ ok: true, value: bad })
    await show()
    await type('textarea', question)
    await click('Choose PDF and review')
    assert.equal(button('Send to Meta'), undefined)
    assert.match(text(), /Could not finish this/u)
    await act(async () => root?.unmount())
  }
})

test('an expired review cannot be sent and Back discards the approval', async () => {
  await show()
  await type('textarea', question)
  await click('Choose PDF and review')
  clock.now += 111_000
  await act(async () => new Promise((done) => setTimeout(done, 1_100)))
  assert.equal(button('Send to Meta'), undefined)
  assert.match(text(), /Review it again/u)
  await click('Back')
  assert.deepEqual(calls.discard, [{ teamId, approvalId: 'approval-1' }])
  assert.equal(calls.run, undefined)
  clock.now -= 111_000
})

test('a failed run is not repeated and does not claim nothing was sent', async () => {
  ran = async () => ({ ok: false, issue: 'failed' })
  await show()
  await type('textarea', question)
  await click('Choose PDF and review')
  await click('Send to Meta')
  assert.match(text(), /may already have reached Meta/u)
  assert.match(text(), /not sent again/u)
  assert.equal(calls.run?.length, 1)
})

const lost = {
  'a new host that cannot tell': async () => ({ ok: false, issue: 'delivery_unknown' }),
  'an older host that says failed': async () => ({ ok: false, issue: 'failed' }),
  'an older host that says unavailable': async () => ({ ok: false, issue: 'unavailable' }),
  'an older host that says cancelled': async () => ({ ok: false, issue: 'cancelled' }),
  'a raw error or a lost answer': async () => {
    throw new Error('IPC closed')
  },
  'an answer of an unknown shape': async () => ({ ok: false, issue: 'something_new' }),
}

for (const [name, failure] of Object.entries(lost)) {
  test(`after Send, ${name} may have reached Meta and is not repeated`, async () => {
    ran = failure
    await show()
    await type('textarea', question)
    await click('Choose PDF and review')
    await click('Send to Meta')
    assert.match(text(), /The PDF may already have reached Meta\. It was not sent again\./u)
    assert.doesNotMatch(text(), /Nothing was sent|Nothing more was sent|Try again/u)
    assert.equal(button('Send to Meta'), undefined)
    assert.equal(calls.run?.length, 1)
  })

  test(`after the test, ${name} may have charged and is not repeated`, async () => {
    proof = null
    tested = failure
    await show()
    await click('Test connection')
    assert.match(
      text(),
      /The test may have reached Meta and made a charge\. It was not sent again\./u,
    )
    assert.doesNotMatch(text(), /Nothing was sent|Nothing more was sent|Try again/u)
    assert.equal(calls.test?.length, 1)
    assert.equal(body.querySelector('textarea'), null)
  })
}

test('losing access after a test keeps the possible charge visible', async () => {
  proof = null
  tested = async () => {
    view = { status: 'unavailable' }

    return { ok: false, issue: 'delivery_unknown' }
  }
  await show()
  await click('Test connection')
  assert.match(text(), /Not available on this computer/u)
  assert.match(text(), /The test may have reached Meta and made a charge/u)
  assert.doesNotMatch(text(), /Nothing was sent/u)
  assert.equal(calls.test?.length, 1)
})

test('a test refused at its confirmation says nothing was sent', async () => {
  proof = null
  tested = async () => ({ ok: false, issue: 'consent_required' })
  await show()
  await click('Test connection')
  assert.match(text(), /not approved, so nothing was sent/u)
  assert.doesNotMatch(text(), /may have reached Meta/u)
})

test('a Send refused at its confirmation goes back to the review', async () => {
  ran = async () => ({ ok: false, issue: 'consent_required' })
  await show()
  await type('textarea', question)
  await click('Choose PDF and review')
  await click('Send to Meta')
  assert.match(text(), /Review it again/u)
  assert.doesNotMatch(text(), /may already have reached Meta/u)
  assert.equal(calls.run?.length, 1)
})

test('closing with a pending review discards it', async () => {
  await show()
  await type('textarea', question)
  await click('Choose PDF and review')
  await act(async () => root?.unmount())
  root = undefined
  assert.deepEqual(calls.discard, [{ teamId, approvalId: 'approval-1' }])
})

test('the menu item needs every host method', () => {
  assert.equal(metaPdfApi(), api)
  Object.assign(dom, { api: { metaPdf: { ...api, run: undefined } } })
  assert.equal(metaPdfApi(), null)
  Object.assign(dom, { api: {} })
  assert.equal(metaPdfApi(), null)
  Object.assign(dom, { api: { metaPdf: api } })
})
