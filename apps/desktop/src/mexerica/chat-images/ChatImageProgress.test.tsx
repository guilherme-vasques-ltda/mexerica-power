import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import type { ChatImageProgressEvent } from '../../../shared/mexerica/chat-image-advanced'
import type { ChatImageReferenceItem } from './ChatImageAdvancedControls'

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

const { createRoot } = await import('react-dom/client')
const { ChatImageProgress } = await import('./ChatImageProgress')
const { useChatImageProgress } = await import('./useChatImageProgress')
const { ChatImageReferenceControls, ChatImageOutputControls } =
  await import('./ChatImageAdvancedControls')

function ReferenceFixture() {
  const [items, setItems] = useState<readonly ChatImageReferenceItem[]>([
    { kind: 'gallery', id: '1', label: 'Gallery image' },
    { kind: 'file', id: '2', label: 'Local image' },
  ])

  return (
    <ChatImageReferenceControls
      references={items}
      maxReferences={1}
      disabled={false}
      onChange={setItems}
    />
  )
}

test('moves and removes references without losing keyboard focus', async () => {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  async function click(label: string) {
    const button = host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)

    assert.ok(button)
    button.focus()
    await act(async () => button.click())
  }

  await act(async () => root.render(<ReferenceFixture />))
  assert.match(host.textContent ?? '', /Remove references to fit this model/)
  await click('Move Local image up')
  assert.match(host.querySelector('li')?.textContent ?? '', /Local image/)
  assert.match(
    host.querySelector('[role="status"]')?.textContent ?? '',
    /Local image moved to position 1/,
  )
  await click('Remove Local image')
  assert.doesNotMatch(host.textContent ?? '', /Remove references to fit this model/)
  await click('Remove Gallery image')
  await dom.happyDOM.whenAsyncComplete()
  assert.equal(document.activeElement, host.querySelector('h3'))
  await act(async () => root.unmount())
  host.remove()
})

test('explains unavailable 4K and lets the person clear a preview carried from a different model', async () => {
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)
  const changes: unknown[] = []

  await act(async () =>
    root.render(
      <ChatImageOutputControls
        capabilities={{
          operation: 'create',
          maxReferences: 0,
          sizes: [{ aspectRatio: '1:1', resolution: '1K', width: 1024, height: 1024 }],
          supportsPartialStream: false,
        }}
        value={{ aspectRatio: '1:1', resolution: '4K', preview: true }}
        disabled={false}
        onChange={(next) => changes.push(next)}
      />,
    ),
  )
  assert.match(host.textContent ?? '', /4K is not available/)
  assert.match(host.textContent ?? '', /Image preview unavailable/)
  const toggle = host.querySelector<HTMLButtonElement>('[role="switch"]')

  assert.ok(toggle)
  assert.equal(toggle.getAttribute('aria-checked'), 'true')
  assert.deepEqual(changes, [])
  await act(async () => toggle.click())
  assert.deepEqual(changes, [{ aspectRatio: '1:1', resolution: '4K', preview: false }])
  await act(async () => root.unmount())
  host.remove()
})

test('shows only the active request, replaces the preview and revokes it on cancel', async () => {
  const made: string[] = []
  const revoked: string[] = []

  Object.assign(URL, {
    createObjectURL: () => {
      const url = `blob:test/${made.length + 1}`

      made.push(url)

      return url
    },
    revokeObjectURL: (url: string) => revoked.push(url),
  })

  const channel: { send?: (event: ChatImageProgressEvent) => void } = {}
  const unsubscribe = mock()
  let cancelled = 0
  const subscribe = (receive: NonNullable<typeof channel.send>) => {
    channel.send = receive

    return unsubscribe
  }
  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  function View({ active }: { active?: string }) {
    const progress = useChatImageProgress(active, subscribe)

    return (
      active && (
        <ChatImageProgress
          progress={progress}
          preview
          editing
          onCancel={() => {
            cancelled++
          }}
        />
      )
    )
  }

  await act(async () => root.render(<View active="approved" />))
  assert.equal(host.querySelector('progress'), null)
  assert.ok(host.querySelector('[data-motion="loading"]'))
  assert.ok(host.querySelector('.mx-orchard'))
  assert.equal(host.querySelector('img'), null)
  const preview = {
    stage: 'rendering_preview',
    approvalId: 'different',
    elapsedMs: 1200,
    partialImageBytes: Uint8Array.of(137, 80, 78, 71),
  } as const

  assert.ok(channel.send)
  const send = channel.send

  await act(async () => send({ approvalId: 'approved', stage: 'generating', elapsedMs: 0 }))
  assert.match(host.querySelector('[role="status"]')?.textContent ?? '', /Editing the image/)
  assert.ok(host.querySelector('[data-motion="generating"]'))
  await act(async () => send(preview))
  assert.deepEqual(made, [])
  await act(async () => send({ ...preview, approvalId: 'approved', percent: 25 }))
  assert.equal(host.querySelector('img')?.getAttribute('src'), made[0])
  assert.equal(host.querySelector('progress')?.getAttribute('value'), '25')
  const first = host.querySelector('img')!

  async function reveal(image: HTMLImageElement) {
    const fade: { onfinish?: () => void } = {}

    Object.defineProperty(image, 'animate', { value: () => fade })
    await act(async () => image.dispatchEvent(new dom.Event('load') as unknown as Event))
    assert.ok(fade.onfinish)

    return fade.onfinish
  }

  const firstReady = await reveal(first)

  assert.ok(host.querySelector('.mx-orchard'))
  await act(firstReady)
  await act(async () => send({ ...preview, approvalId: 'approved', elapsedMs: 2400 }))
  const layers = host.querySelectorAll('img')

  assert.equal(host.querySelector('.mx-orchard'), null)
  assert.equal(layers.length, 2)
  assert.equal(layers[0], first)
  assert.equal(layers[1].getAttribute('src'), made[1])
  const secondReady = await reveal(layers[1])

  assert.equal(host.querySelectorAll('img').length, 2)
  await act(secondReady)
  assert.equal(host.querySelectorAll('img').length, 1)
  assert.equal(host.querySelector('img')?.getAttribute('src'), made[1])
  assert.deepEqual(revoked, [made[0]])
  await act(async () => send({ ...preview, approvalId: 'approved', elapsedMs: 1800 }))
  assert.equal(host.querySelector('img')?.getAttribute('src'), made[1])
  assert.equal(made.length, 2)
  await act(async () => host.querySelector('button')?.click())
  assert.equal(cancelled, 1)
  await act(async () => root.render(<View />))
  assert.equal(unsubscribe.mock.calls.length, 1)
  assert.deepEqual(revoked, made)
  await act(async () => send({ ...preview, approvalId: 'approved', elapsedMs: 3000 }))
  assert.equal(made.length, 2)
  await act(async () => root.unmount())
  host.remove()
})
