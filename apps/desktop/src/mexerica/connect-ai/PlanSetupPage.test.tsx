import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { PlanOpening } from './PlanRuntimeCards'
import type { Modal } from '../../components/Modal'
import type { ComponentProps, ComponentType } from 'react'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

type Frame = ComponentType<ComponentProps<typeof Modal>>
const calls: string[] = []
const flow =
  (name: string, finish: () => void) =>
  ({ frame: Frame }: { frame: Frame }) => (
    <Frame
      open
      title={name}
      onClose={() => {
        calls.push(`${name} left`)
        finish()
      }}
      footer={<button type="button">Cancel sign-in</button>}
    >
      <p>Enter this one-time code</p>
    </Frame>
  )
let finishSignIn = () => {}
let shownOn: string | undefined
let finishSetup = () => {}

mock.module('../../views/settings/RuntimeLoginDialog', () => ({
  RuntimeLoginDialog: (props: {
    frame: Frame
    instance: { local?: { deviceLabel?: string } }
    onClose: (connected: boolean) => void
  }) => {
    finishSignIn = () => props.onClose(false)
    shownOn = props.instance.local?.deviceLabel

    return flow('Sign in with ChatGPT', () => finishSignIn())(props)
  },
}))
mock.module('../../views/settings/BoxAgentSetup', () => ({
  BoxAgentSetup: (props: { frame: Frame; onDone: (id: string | null) => void }) => {
    finishSetup = () => props.onDone(null)

    return flow('New Codex runtime', () => finishSetup())(props)
  },
}))

const { createRoot } = await import('react-dom/client')
const { PlanSetupPage } = await import('./PlanSetupPage')

const device = { deviceId: 'fixture', label: 'Test computer' } as PlanOpening['device']
const signIn = { id: 'codex-1', provider: 'codex', local: { signedIn: false, deviceLabel: '' } }

async function show(opening: PlanOpening, run: (node: HTMLElement) => Promise<void>) {
  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)

  calls.length = 0
  dom.document.body.append(node as never)
  try {
    await act(async () =>
      root.render(
        <PlanSetupPage
          opening={opening}
          heading="h1"
          onAdd={() => calls.push('add')}
          onDone={() => calls.push('list')}
        />,
      ),
    )
    await run(node)
  } finally {
    await act(async () => root.unmount())
    node.remove()
  }
}

const crumb = (node: HTMLElement, label: string) =>
  [...node.querySelectorAll('nav button')].find((button) => button.textContent === label) as
    HTMLButtonElement | undefined

test('a sign-in shows on the page with its trail, and leaving by the trail cancels it first', async () => {
  const opening = {
    teamId: 'team',
    provider: 'codex',
    device,
    agents: [],
    signIn,
  } as unknown as PlanOpening

  await show(opening, async (node) => {
    assert.equal(node.querySelector('[role="dialog"]'), null)
    assert.equal(node.querySelector('h1')?.textContent, 'Sign in with ChatGPT')
    assert.match(node.textContent ?? '', /Enter this one-time code/u)
    // An agent listed without its computer's name takes the device's, so no step reads "started on".
    assert.equal(shownOn, 'Test computer')
    assert.match(
      node.querySelector('nav')?.textContent ?? '',
      /Connect your AI.*Add connection.*Codex/u,
    )
    const add = crumb(node, 'Add connection')

    assert.ok(add)
    await act(async () => add.click())
    assert.deepEqual(calls, ['Sign in with ChatGPT left', 'add'])
  })
})

test('a new subscription sets up on the page and returns to the list when done', async () => {
  const opening = {
    teamId: 'team',
    provider: 'codex',
    device,
    agents: [],
  } as unknown as PlanOpening

  await show(opening, async (node) => {
    assert.equal(node.querySelector('h1')?.textContent, 'New Codex runtime')
    await act(async () => finishSetup())
    assert.deepEqual(calls, ['list'])
    const home = crumb(node, 'Connect your AI')

    assert.ok(home)
    await act(async () => home.click())
    assert.deepEqual(calls, ['list', 'New Codex runtime left', 'list'])
  })
})
