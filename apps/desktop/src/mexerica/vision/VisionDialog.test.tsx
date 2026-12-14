import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import type { VisionProvider, VisionRequest, VisionResult } from './types'
import type { AppSelectOption } from '../../components/ui/select'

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

const providers: VisionProvider[] = [
  { id: 'one', name: 'First', host: 'first.example.test', models: ['shared', 'other'] },
  { id: 'two', name: 'Second', host: 'second.example.test:8443', models: ['shared'] },
]
const requests: VisionRequest[] = []
const cancellations: string[] = []
const errors: string[] = []
const drafts: string[] = []
const image = new File([Uint8Array.of(0xff, 0xd8, 0xff)], 'private.jpg', { type: 'image/jpeg' })
const send = 'Send for analysis'

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (message: string) => errors.push(message),
    apiError: (message: string) => errors.push(message),
  },
}))
mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    ariaLabel: string
    value: string
    options: AppSelectOption[]
    onValueChange: (value: string) => void
    disabled?: boolean
  }) => (
    <select
      aria-label={props.ariaLabel}
      value={props.value}
      disabled={props.disabled}
      onChange={(event) => props.onValueChange(event.target.value)}
    >
      <option value="" />
      {props.options.map(({ value, label }) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  ),
}))

const { createRoot } = await import('react-dom/client')
const { VisionDialog } = await import('./VisionDialog')
const body = dom.document.body
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

body.append(container)

function Harness() {
  const [open, setOpen] = useState(true)

  return open ? (
    <VisionDialog onClose={() => setOpen(false)} onInsert={(text) => drafts.push(text)} />
  ) : null
}

async function show(available = providers) {
  let reply!: (result: VisionResult) => void
  const result = new Promise<VisionResult>((resolve) => {
    reply = resolve
  })

  Object.assign(dom, {
    api: {
      visionProviders: async () => available,
      visionAnalyze: (request: VisionRequest) => {
        requests.push(request)

        return result
      },
      visionCancel: async (id: string) => cancellations.push(id),
    },
  })
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<Harness />))

  return (answer: VisionResult) => act(async () => reply(answer))
}

afterEach(async () => {
  await act(async () => root.unmount())
  for (const list of [requests, cancellations, errors, drafts]) list.length = 0
})

function button(label: string) {
  return [...body.querySelectorAll('button')].find((item) => item.textContent === label)
}

async function click(label: string) {
  const item = button(label)

  assert.ok(item, `Missing ${label}`)
  assert.equal(item.disabled, false)
  await act(async () => item.click())
}

async function pick(label: string, value: string) {
  const field = body.querySelector(`select[aria-label="${label}"]`)

  assert.ok(field instanceof dom.HTMLSelectElement && !field.disabled)
  await act(async () => {
    field.value = value
    field.dispatchEvent(new dom.Event('change', { bubbles: true }))
  })
}

async function attach(file: File) {
  const field = body.querySelector('input[type="file"]')

  assert.ok(field)
  Object.defineProperty(field, 'files', { configurable: true, value: [file] })
  await act(async () => {
    field.dispatchEvent(new dom.Event('change', { bubbles: true }))
  })
}

async function edit(text: string) {
  const field = body.querySelector('textarea')
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

  assert.ok(field && setter)
  await act(async () => {
    setter.call(field, text)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

async function confirmDestination() {
  const check = body.querySelector('input[type="checkbox"]')

  assert.ok(check instanceof dom.HTMLInputElement && !check.checked)
  await act(async () => check.click())
}

async function prepare() {
  await attach(image)
  await pick('Provider', 'one')
  await pick('Model', 'shared')
  assert.equal(button(send)?.disabled, true)
  await confirmDestination()
}

test('changing provider requires choosing a model again, sending and inserting need separate clicks', async () => {
  const reply = await show()

  assert.equal(button(send)?.disabled, true)
  await prepare()
  assert.equal(button(send)?.disabled, false)
  await pick('Provider', 'two')
  assert.equal(button(send)?.disabled, true)
  assert.match(body.textContent, /second\.example\.test:8443/)
  assert.match(body.textContent, /may charge/)
  await pick('Model', 'shared')
  await edit('  ')
  assert.equal(button(send)?.disabled, true)
  await edit('  Read the sign  ')
  assert.equal(button(send)?.disabled, true)
  await confirmDestination()
  assert.deepEqual(requests, [])
  await click(send)
  assert.equal(requests.length, 1)
  const [request] = requests

  assert.ok(request.requestId)
  assert.deepEqual(request, {
    requestId: request.requestId,
    providerId: 'two',
    model: 'shared',
    instruction: 'Read the sign',
    mime: 'image/jpeg',
    image: Uint8Array.of(0xff, 0xd8, 0xff),
    confirmed: true,
  })
  assert.equal(button('Sending…')?.disabled, true)
  await reply({ ok: true, text: 'Original answer' })
  assert.equal(body.querySelector('textarea')?.value, 'Original answer')
  assert.deepEqual(drafts, [])
  await edit('  ')
  assert.equal(button('Add to draft')?.disabled, true)
  await edit('  Reviewed answer  ')
  await click('Add to draft')
  assert.deepEqual(drafts, ['Analyze an image · shared\nReviewed answer'])
  assert.deepEqual(cancellations, [])
  assert.deepEqual(errors, [])
})

test('approval is for one image, model and attempt', async () => {
  const reply = await show()

  await prepare()
  await pick('Model', 'other')
  assert.equal(button(send)?.disabled, true)
  await confirmDestination()
  await edit('New question')
  assert.equal(button(send)?.disabled, true)
  await confirmDestination()
  await attach(new File([image], 'next.jpg', { type: 'image/jpeg' }))
  assert.equal(button(send)?.disabled, true)
  await confirmDestination()
  await click(send)
  await reply({ ok: false, reason: 'failed' })
  assert.equal(button(send)?.disabled, true)
  assert.equal(requests.length, 1)
  assert.deepEqual(errors, ['Could not analyze the image.'])
})

test('stopping an analysis cancels its request and ignores a late error', async () => {
  const reply = await show()

  await prepare()
  await click(send)
  await click('Stop')
  assert.deepEqual(cancellations, [requests[0].requestId])
  await reply({ ok: false, reason: 'failed' })
  assert.equal(button('Add to draft'), undefined)
  assert.deepEqual(drafts, [])
  assert.deepEqual(errors, [])
})

test('stopping during a slow image read prevents the upload', async () => {
  const file = new File(['pending'], 'pending.jpg', { type: 'image/jpeg' })
  let release!: () => void
  const read = new Promise<ArrayBuffer>((resolve) => {
    release = () => resolve(new ArrayBuffer(3))
  })

  Object.defineProperty(file, 'arrayBuffer', { value: () => read })
  await show()
  await attach(file)
  await pick('Provider', 'one')
  await pick('Model', 'shared')
  await confirmDestination()
  await click(send)
  await click('Stop')
  await act(async () => release())
  assert.deepEqual(requests, [])
  assert.deepEqual(drafts, [])
  assert.deepEqual(errors, [])
})

test('an invalid replacement clears the previously selected image', async () => {
  await show()
  await prepare()
  for (const file of [
    new File(['text'], 'image.svg', { type: 'image/svg+xml' }),
    new File([], 'empty.png', { type: 'image/png' }),
    new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' }),
  ]) {
    await attach(file)
    assert.equal(button(send)?.disabled, true)
    assert.doesNotMatch(body.textContent, /private\.jpg/)
  }
  assert.equal(errors.length, 3)
  assert.deepEqual(requests, [])
})

test('only the current file draws a thumbnail and both decoded images are released', async () => {
  const drawn: number[] = []
  const closed: number[] = []
  const bitmap = (width: number) => ({ width, height: 48, close: () => closed.push(width) })
  let release!: () => void
  const pending = new Promise<ReturnType<typeof bitmap>>((resolve) => {
    release = () => resolve(bitmap(96))
  })
  const surface = dom.HTMLCanvasElement.prototype
  const saved = surface.getContext
  const decode = globalThis.createImageBitmap

  Reflect.set(surface, 'getContext', () => ({
    clearRect: () => undefined,
    drawImage: (pic: { width: number }) => drawn.push(pic.width),
  }))
  Reflect.set(globalThis, 'createImageBitmap', async (file: File) =>
    file === image ? pending : bitmap(48),
  )
  try {
    await show()
    await attach(image)
    await attach(new File([image], 'next.jpg', { type: 'image/jpeg' }))
    await act(async () => release())
    assert.deepEqual(drawn, [48])
    assert.deepEqual(closed, [48, 96])
    assert.equal(requests.length, 0)
  } finally {
    Reflect.set(surface, 'getContext', saved)
    Reflect.set(globalThis, 'createImageBitmap', decode)
  }
})

test('no saved provider means no image picker or analysis request', async () => {
  await show([])
  assert.equal(body.querySelector('input[type="file"]'), null)
  assert.equal(button(send), undefined)
  await click('Cancel')
  assert.deepEqual(requests, [])
})

test('a removed connection closes the dialog without retrying another provider', async () => {
  const reply = await show()

  await prepare()
  await click(send)
  await reply({ ok: false, reason: 'unavailable' })
  assert.equal(button(send), undefined)
  assert.equal(requests.length, 1)
  assert.equal(errors.length, 1)
  assert.deepEqual(drafts, [])
})
