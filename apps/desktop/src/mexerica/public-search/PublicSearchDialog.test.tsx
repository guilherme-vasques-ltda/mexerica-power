import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type {
  PublicSearchConfirmResult,
  PublicSearchPreviewResult,
  PublicSearchRequest,
  PublicSearchScope,
} from '../../../shared/mexerica/public-search'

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
notifyManager.setScheduler(queueMicrotask)

const scope: PublicSearchScope = { teamId: 'team-1', sessionId: 'session-1' }
const clock = { now: 1_800_000_000_000 }
const calls = {
  available: [] as PublicSearchScope[],
  preview: [] as PublicSearchRequest[],
  confirm: [] as [PublicSearchRequest, string][],
}
let available: () => Promise<boolean>
let previewed: (request: PublicSearchRequest) => Promise<PublicSearchPreviewResult>
let confirmed: () => Promise<PublicSearchConfirmResult>

const offerFor = (request: PublicSearchRequest, patch = {}) => ({
  v: 1 as const,
  offerId: 'offer-1',
  query: request.query,
  connection: {
    provider: 'anthropic' as const,
    label: 'Claude da Ana',
    model: 'claude-sonnet-5-5',
  },
  payer: 'connection_owner' as const,
  currency: 'USD' as const,
  requestedMaxCostMicros: request.maxCostMicros,
  maxCostMicros: 400_000,
  reservedCostMicros: 123_401,
  actualCostMicros: null,
  expiresAt: clock.now + 90_000,
  deadline: clock.now + 90_000,
  ...patch,
})

function reset() {
  available = async () => true
  previewed = async (request) => ({ ok: true, offer: offerFor(request) })
  confirmed = async () => ({
    ok: true,
    accepted: { v: 1, requestId: 'req-1', status: 'accepted', actualCostMicros: null },
  })
}
reset()

Object.assign(dom, {
  api: {
    mexericaPublicSearchAvailable: async (value: PublicSearchScope) => {
      calls.available.push(value)

      return available()
    },
    mexericaPublicSearchPreview: async (value: PublicSearchScope, request: PublicSearchRequest) => {
      assert.deepEqual(value, scope)
      calls.preview.push(request)

      return previewed(request)
    },
    mexericaPublicSearchConfirm: async (
      value: PublicSearchScope,
      request: PublicSearchRequest,
      offerId: string,
    ) => {
      assert.deepEqual(value, scope)
      calls.confirm.push([request, offerId])

      return confirmed()
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { PublicSearchDialog } = await import('./PublicSearchDialog')
const { usePublicSearchAvailable } = await import('./publicSearchQuery')
const body = dom.document.body
const host = dom.document.createElement('div')

body.append(host)
let root: ReturnType<typeof createRoot> | undefined
let closed = 0

async function settle() {
  for (let i = 0; i < 5; i++) await act(async () => new Promise((done) => setTimeout(done, 0)))
}

async function render(node: React.ReactNode) {
  root = createRoot(host as unknown as HTMLElement)
  await act(async () => root?.render(node))
  await settle()
}

const showDialog = () =>
  render(<PublicSearchDialog scope={scope} now={() => clock.now} onClose={() => closed++} />)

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
  const proto = Object.getPrototypeOf(field) as object
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set

  await act(async () => {
    setter?.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

async function fill(query = 'feriados no Brasil em 2027', cost = '0,50') {
  await type('textarea', query)
  await type('input[inputmode="decimal"]', cost)
}

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  queryClient.clear()
  for (const list of Object.values(calls)) list.length = 0
  closed = 0
  reset()
})

test('review shows provider, payer, ceiling, reserve rounded up and no cost yet', async () => {
  await showDialog()
  assert.match(text(), /chat history is not sent/u)
  assert.equal(button('Review cost')?.disabled, true)
  await fill()
  await click('Review cost')
  assert.deepEqual(calls.preview, [
    { v: 1, query: 'feriados no Brasil em 2027', maxCostMicros: 500_000 },
  ])
  const shown = text()

  assert.match(shown, /Anthropic · Claude da Ana/u)
  assert.match(shown, /claude-sonnet-5-5/u)
  assert.match(shown, /The owner of this connection/u)
  assert.match(shown, /\$0\.40/u)
  assert.match(shown, /You asked for up to \$0\.50/u)
  assert.match(shown, /\$0\.13/u)
  assert.match(shown, /Expected reserve/u)
  assert.match(shown, /Not a charge\. Rounded up to the cent\./u)
  assert.match(shown, /What will be sent/u)
  assert.doesNotMatch(shown, /Reserved now|Sent to the web search/u)
  assert.match(shown, /Not known yet/u)
  assert.equal(calls.confirm.length, 0)
})

test('confirm sends the reviewed request once and says accepted, not done', async () => {
  let release: () => void = () => {}

  confirmed = () =>
    new Promise((done) => {
      release = () =>
        done({
          ok: true,
          accepted: { v: 1, requestId: 'req-1', status: 'accepted', actualCostMicros: null },
        })
    })
  await showDialog()
  await fill()
  await click('Review cost')
  await click('Confirm search')
  assert.equal(button('Confirm search')?.disabled, true)
  await act(async () => button('Confirm search')?.click())
  assert.equal(calls.confirm.length, 1)
  assert.deepEqual(calls.confirm[0], [
    { v: 1, query: 'feriados no Brasil em 2027', maxCostMicros: 500_000 },
    'offer-1',
  ])
  await act(async () => release())
  await settle()
  assert.match(text(), /Search accepted/u)
  assert.match(text(), /has not finished yet/u)
  assert.match(text(), /actual cost is not known yet/u)
})

test('an expired offer cannot be confirmed and asks for a new review', async () => {
  await showDialog()
  await fill()
  await click('Review cost')
  clock.now += 91_000
  await act(async () => new Promise((done) => setTimeout(done, 1_100)))
  assert.equal(button('Confirm search'), undefined)
  assert.match(text(), /This offer expired/u)
  await click('Review again')
  assert.equal(calls.preview.length, 2)
  assert.equal(calls.confirm.length, 0)
  clock.now -= 91_000
})

test('a lost confirm answer is not repeated', async () => {
  confirmed = async () => ({ ok: false, reason: 'unknown' })
  await showDialog()
  await fill()
  await click('Review cost')
  await click('Confirm search')
  assert.match(text(), /Could not confirm the search/u)
  assert.match(text(), /not sent again/u)
  assert.equal(button('Confirm search'), undefined)
  assert.equal(calls.confirm.length, 1)
})

test('an offer for other values is refused before review', async () => {
  previewed = async (request) => ({ ok: true, offer: offerFor({ ...request, query: 'outra' }) })
  await showDialog()
  await fill()
  await click('Review cost')
  assert.match(text(), /did not prove the cost limit/u)
  assert.equal(button('Confirm search'), undefined)
})

test('a late preview after closing is dropped', async () => {
  let release: () => void = () => {}

  previewed = (request) =>
    new Promise((done) => {
      release = () => done({ ok: true, offer: offerFor(request) })
    })
  await showDialog()
  await fill()
  await click('Review cost')
  assert.match(text(), /Preparing/u)
  previewed = async (request) => ({ ok: true, offer: offerFor(request) })
  await act(async () => root?.unmount())
  await showDialog()
  await act(async () => release())
  await settle()
  assert.equal(button('Confirm search'), undefined)
})

test('an amount outside the range keeps Review cost off', async () => {
  await showDialog()
  await fill('oi', '0')
  assert.equal(button('Review cost')?.disabled, true)
  await fill('oi', '5,01')
  assert.equal(button('Review cost')?.disabled, true)
  await fill('   ', '1')
  assert.equal(button('Review cost')?.disabled, true)
})

function Probe({ value }: { value?: PublicSearchScope }) {
  return <span data-available={String(usePublicSearchAvailable(value))} />
}

test('the action shows only on the server yes', async () => {
  const read = () => body.querySelector('[data-available]')?.getAttribute('data-available')

  await render(<Probe value={scope} />)
  assert.equal(read(), 'true')
  await act(async () => root?.unmount())
  queryClient.clear()
  for (const answer of [
    async () => false,
    async () => {
      throw new Error('old server')
    },
  ]) {
    available = answer
    await render(<Probe value={scope} />)
    assert.equal(read(), 'false')
    await act(async () => root?.unmount())
    queryClient.clear()
  }
  calls.available.length = 0
  await render(<Probe />)
  assert.equal(read(), 'false')
  assert.equal(calls.available.length, 0)
})
