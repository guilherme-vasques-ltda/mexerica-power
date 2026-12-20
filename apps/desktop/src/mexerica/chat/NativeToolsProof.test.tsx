import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { NativeToolsCheck } from '../connect-ai/checks'
import type { LocalEngine } from '../engine/contract'

type Profile = LocalEngine['profiles'][number]

const dom = new Window()
const requests: NativeToolsCheck[] = []
const reads: string[] = []
const opened: string[] = []
let respond: () => Promise<unknown> = async () => ({ status: 'ok' })
type Access = { status: string; billing?: string; privateAllowed?: boolean }
let access: () => Promise<Access> = async () => ({ status: 'declared', privateAllowed: true })

Object.assign(dom, {
  api: {
    mexericaModelCheck: (input: NativeToolsCheck) => {
      requests.push(input)

      return respond()
    },
    googleAccessRead: (_team: string, instance: string) => {
      reads.push(instance)

      return access()
    },
  },
})
for (const [key, value] of Object.entries({
  localStorage: { getItem: () => 'en', setItem: mock() },
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  NodeFilter: dom.NodeFilter,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

mock.module('../connect-ai/openConnection', () => ({
  openConnection: (id: string) => opened.push(id),
  takeConnectionOpening: () => undefined,
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { ProofDetail } = await import('./NativeToolsProof')
const { chosenModel, nativeConnection, proofStatus, proofText } =
  await import('./native-tools-proof')

const card = (over: Partial<Profile> = {}): Profile => ({
  instanceId: 'conn-a',
  runtimeId: 'rt-a',
  primary: true,
  label: 'Grok',
  card: 'xai',
  model: 'grok-example',
  kind: 'card',
  ready: true,
  ...over,
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

async function fixture(profile: Profile) {
  requests.length = 0
  reads.length = 0
  opened.length = 0
  queryClient.clear()
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      <ProofDetail profile={profile} model="model-x" teamId="team-a" chatId="chat-a" open />,
    ),
  )
  await settle()
  const text = () => container.textContent ?? ''
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label) as
      HTMLButtonElement | undefined
  const done = () => {
    act(() => root.unmount())
    container.remove()
  }

  return { text, button, done }
}

test('only a direct Google or Grok card created here offers the proof', () => {
  assert.equal(nativeConnection([card()], 'rt-a')?.instanceId, 'conn-a')
  assert.equal(nativeConnection([card({ card: 'google' })], 'rt-a')?.card, 'google')
  assert.equal(nativeConnection([card()], 'rt-b'), undefined)
  assert.equal(nativeConnection([card({ card: 'openai' })], 'rt-a'), undefined)
  assert.equal(nativeConnection([card({ imported: true })], 'rt-a'), undefined)
  assert.equal(nativeConnection([card({ sourceInstanceId: 'other' })], 'rt-a'), undefined)
  assert.equal(nativeConnection([card({ primary: undefined })], 'rt-a'), undefined)
  assert.equal(nativeConnection([card({ kind: 'managed' })], 'rt-a'), undefined)
})

test('the proof needs a chosen model', () => {
  const option = (currentValue: string) => ({
    status: 'ready' as const,
    options: [{ kind: 'model' as const, id: 'm', name: 'Model', currentValue, options: [] }],
  })

  assert.equal(chosenModel(option(' model-x ')), 'model-x')
  assert.equal(chosenModel(option('  ')), undefined)
  assert.equal(chosenModel(null), undefined)
})

test('every answer reads as a plain sentence, and an unknown one as a refusal', () => {
  assert.equal(proofStatus('weird'), 'api')
  assert.equal(proofStatus(undefined), 'api')
  assert.equal(proofStatus('route'), 'route')
  const ok = proofText('ok', 'xAI', 'model-x')

  assert.match(ok, /model-x called the example tool through xAI/)
  assert.match(ok, /can now use tools through this confirmed route/)
  assert.match(ok, /does not approve any action/)
  assert.equal(proofText('cancelled', 'xAI', 'm'), 'Test cancelled.')
  assert.match(proofText('unsupported', 'xAI', 'm'), /did not call the example tool/)
  assert.match(proofText('route', 'xAI', 'm'), /not available for this conversation/)
  assert.match(proofText('unreached', 'xAI', 'm'), /Could not reach xAI/)
  assert.match(proofText('api', 'xAI', 'm'), /xAI could not run the test/)
  for (const status of ['ok', 'cancelled', 'unsupported', 'route', 'unreached', 'api'] as const)
    assert.doesNotMatch(proofText(status, 'P', 'M'), /[{}]/)
})

test('the test sends only names, once, and says what came back', async () => {
  respond = async () => ({ status: 'ok' })
  const view = await fixture(card())

  assert.match(view.text(), /one made-up example/)
  assert.match(view.text(), /may charge your account/)
  assert.equal(reads.length, 0)
  await act(async () => view.button('Test')?.click())
  await settle()
  assert.deepEqual(requests, [
    {
      action: 'native-tools',
      teamId: 'team-a',
      chatId: 'chat-a',
      instanceId: 'conn-a',
      model: 'model-x',
    },
  ])
  assert.deepEqual(Object.keys(requests[0]).sort(), [
    'action',
    'chatId',
    'instanceId',
    'model',
    'teamId',
  ])
  assert.match(view.text(), /called the example tool/)
  view.done()
})

test('a broken or unknown answer shows the provider failure, never a raw error', async () => {
  respond = async () => {
    throw new Error('Room not found')
  }
  const view = await fixture(card())

  await act(async () => view.button('Test')?.click())
  await settle()
  assert.match(view.text(), /could not run the test/)
  assert.doesNotMatch(view.text(), /Room not found/)
  view.done()

  respond = async () => ({ status: 'route' })
  const route = await fixture(card())

  await act(async () => route.button('Test')?.click())
  await settle()
  assert.match(route.text(), /not available for this conversation/)
  route.done()
})

const blocked: [string, () => Promise<Access>, RegExp][] = [
  [
    'missing',
    async () => ({ status: 'missing', privateAllowed: false }),
    /needs the professional-use declaration/,
  ],
  ['revoked', async () => ({ status: 'revoked', privateAllowed: false }), /was withdrawn/],
  ['outdated', async () => ({ status: 'outdated', privateAllowed: false }), /terms .* changed/],
  [
    'unavailable',
    async () => ({ status: 'unavailable', privateAllowed: false }),
    /not available for this connection/,
  ],
  [
    'unreadable',
    async () => {
      throw new Error('read failed')
    },
    /Could not check the Google declaration/,
  ],
  [
    'billing off',
    async () => ({ status: 'declared', billing: 'verified-inactive', privateAllowed: false }),
    /billing is not active/,
  ],
  [
    'not allowed',
    async () => ({ status: 'declared', privateAllowed: false }),
    /does not allow this test yet/,
  ],
]

for (const [name, read, reason] of blocked)
  test(`Google ${name} shows the reason and the connection instead of testing`, async () => {
    access = read
    const view = await fixture(card({ card: 'google', label: 'Google' }))

    assert.deepEqual(reads, ['conn-a'])
    assert.match(view.text(), reason)
    assert.match(view.text(), /keeps working as it does today/)
    assert.doesNotMatch(view.text(), /read failed/)
    assert.equal(view.button('Test'), undefined)
    await act(async () => view.button('Check the connection')?.click())
    assert.deepEqual(opened, ['conn-a'])
    assert.equal(requests.length, 0)
    view.done()
  })

test('Google declared with private use allowed offers the test', async () => {
  access = async () => ({ status: 'declared', billing: 'declared-active', privateAllowed: true })
  const view = await fixture(card({ card: 'google', label: 'Google' }))

  assert.ok(view.button('Test'))
  assert.equal(view.button('Check the connection'), undefined)
  await act(async () => view.button('Test')?.click())
  await settle()
  assert.equal(requests.length, 1)
  view.done()
})
