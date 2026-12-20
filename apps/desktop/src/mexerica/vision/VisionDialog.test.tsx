import assert from 'node:assert/strict'
import { crc32 } from 'node:zlib'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import { cleanVisionImage } from '../../../electron/main/mexerica/vision/image'

import {
  readReduceImages,
  REDUCE_IMAGES_KEY,
  resetReduceImagesForTest,
  setReduceImages,
} from './reducePref'
import { MAX_RAW_PICK_BYTES } from './resize'

import type { AppSelectOption } from '../../components/ui/select'
import type { VisionProvider, VisionRequest, VisionResult } from './types'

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
const send = 'Send for analysis'
const MB = 1024 * 1024
const smallJpeg = Buffer.from(
  '/9j/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCLAGVxf//Z',
  'base64',
)
const image = new File([smallJpeg], 'private.jpg', { type: 'image/jpeg' })

function pngChunk(type: string, data: Uint8Array) {
  const chunk = new Uint8Array(12 + data.length)
  const view = new DataView(chunk.buffer)

  view.setUint32(0, data.length)
  chunk.set(Buffer.from(type, 'latin1'), 4)
  chunk.set(data, 8)
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)))

  return chunk
}

function realPng(name: string, width: number, height: number, metadataBytes = 0) {
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)

  view.setUint32(0, width)
  view.setUint32(4, height)
  header.set([8, 2, 0, 0, 0], 8)
  const parts = [
    Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('tEXt', new Uint8Array(metadataBytes).fill(0x41)),
    pngChunk('IDAT', Uint8Array.from([0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01])),
    pngChunk('IEND', new Uint8Array()),
  ]
  const file = new File(parts, name, { type: 'image/png' })

  sizes.set(file, { width, height })

  return file
}

function picture(name: string, width: number, height: number, bytes: number) {
  const type = name.endsWith('.png') ? 'image/png' : 'image/jpeg'
  const view = new DataView(new ArrayBuffer(24))

  view.setUint32(16, width)
  view.setUint32(20, height)
  const top =
    type === 'image/png'
      ? [
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
        ].concat([...new Uint8Array(view.buffer, 16, 8)])
      : [0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255]

  return new File([Uint8Array.from(top), new Uint8Array(bytes - top.length)], name, { type })
}

const sizes = new Map<
  File,
  { width: number; height: number } | Promise<{ width: number; height: number }>
>()
const released: string[] = []
const canvases: number[][] = []
const decoding = { order: [] as string[], now: 0, most: 0 }

// Decoding and canvas encoding are simulated here; scripts/mexerica/vision-resize-chromium.mjs runs them in Chromium.
Object.assign(globalThis, {
  createImageBitmap: async (file: File) => {
    decoding.order.push(file.name)
    decoding.most = Math.max(decoding.most, ++decoding.now)
    try {
      const size = await (sizes.get(file) ?? { width: 2, height: 2 })

      return { ...size, close: () => released.push(file.name) }
    } finally {
      decoding.now--
    }
  },
  OffscreenCanvas: class {
    constructor(width: number, height: number) {
      canvases.push([width, height])
    }

    getContext() {
      return { drawImage: () => true, fillRect: () => true }
    }

    async convertToBlob({ type }: { type: string }) {
      return new Blob([smallJpeg], { type })
    }
  },
})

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
  for (const list of [requests, cancellations, errors, drafts, released, canvases]) list.length = 0
  sizes.clear()
  Object.assign(decoding, { order: [], now: 0, most: 0 })
  resetReduceImagesForTest()
  dom.localStorage.removeItem(REDUCE_IMAGES_KEY)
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

function reduceSwitch() {
  const item = body.querySelector('button[role="switch"][aria-label="Reduce large images"]')

  assert.ok(item instanceof dom.HTMLButtonElement)

  return item
}

async function toggleReduce() {
  const item = reduceSwitch()

  assert.equal(item.disabled, false)
  await act(async () => item.click())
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
    image: new Uint8Array(smallJpeg),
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
  const file = new File([smallJpeg], 'pending.jpg', { type: 'image/jpeg' })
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
  const corrupted = picture('broken.png', 640, 480, 4096)
  const disguised = new File(
    [Uint8Array.of(0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 8, 7, 132, 3, 0x80, 0, 0)],
    'green.png',
    { type: 'image/png' },
  )

  const failure = Promise.reject(new Error('The source image could not be decoded.'))

  failure.catch(() => 'handled when awaited')
  sizes.set(corrupted, failure)
  await show()
  await prepare()
  for (const file of [
    new File(['text'], 'image.svg', { type: 'image/svg+xml' }),
    new File([], 'empty.png', { type: 'image/png' }),
    new File([new Uint8Array(MAX_RAW_PICK_BYTES + 1)], 'big.png', { type: 'image/png' }),
    disguised,
    corrupted,
  ]) {
    await attach(file)
    assert.equal(button(send)?.disabled, true)
    assert.doesNotMatch(body.textContent, /private\.jpg/)
  }
  assert.deepEqual(errors, [
    'Choose a PNG, JPEG or WebP image up to 25 MB.',
    'Choose a PNG, JPEG or WebP image up to 25 MB.',
    'Choose a PNG, JPEG or WebP image up to 25 MB.',
    'Choose a PNG, JPEG or WebP image up to 25 MB.',
    'Could not read this image. Choose another PNG, JPEG or WebP file.',
  ])
  assert.equal(button('Choose')?.disabled, false)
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
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    assert.deepEqual(drawn, [48])
    assert.deepEqual(closed, [96, 48, 48])
    assert.equal(requests.length, 0)
  } finally {
    Reflect.set(surface, 'getContext', saved)
    Reflect.set(globalThis, 'createImageBitmap', decode)
  }
})

test('the reduce preference is on by default and only the stored 0 turns it off', () => {
  resetReduceImagesForTest()
  dom.localStorage.removeItem(REDUCE_IMAGES_KEY)
  assert.equal(readReduceImages(), true)
  setReduceImages(false)
  assert.equal(dom.localStorage.getItem(REDUCE_IMAGES_KEY), '0')
  resetReduceImagesForTest()
  assert.equal(readReduceImages(), false)
  dom.localStorage.setItem(REDUCE_IMAGES_KEY, '1')
  resetReduceImagesForTest()
  assert.equal(readReduceImages(), true)
  dom.localStorage.setItem(REDUCE_IMAGES_KEY, 'yes')
  resetReduceImagesForTest()
  assert.equal(readReduceImages(), true)
})

test('a storage failure keeps reduction on', () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      getItem() {
        throw new Error('blocked')
      },
      setItem() {
        throw new Error('blocked')
      },
    },
  })
  try {
    resetReduceImagesForTest()
    assert.equal(readReduceImages(), true)
    setReduceImages(false)
    assert.equal(readReduceImages(), false)
  } finally {
    resetReduceImagesForTest()
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved)
  }
})

test('turning reduction off keeps the original tall screenshot and sends its bytes', async () => {
  const long = realPng('long.png', 1080, 8000, 1 * MB)
  const reply = await show()

  await attach(long)
  assert.deepEqual(canvases, [[212, 1568]])
  assert.equal(reduceSwitch().getAttribute('aria-checked'), 'true')
  await toggleReduce()
  assert.equal(reduceSwitch().getAttribute('aria-checked'), 'false')
  assert.match(body.textContent, /long\.png/)
  assert.deepEqual(canvases, [[212, 1568]])
  await pick('Provider', 'one')
  await pick('Model', 'shared')
  await confirmDestination()
  await click(send)
  const [request] = requests

  assert.equal(request.mime, 'image/png')
  assert.deepEqual(request.image, new Uint8Array(await long.arrayBuffer()))
  assert.ok(cleanVisionImage(request.image, request.mime))
  await reply({ ok: true, text: 'Sharp answer' })
  assert.equal(body.querySelector('textarea')?.value, 'Sharp answer')
  assert.deepEqual(errors, [])
})

test('turning reduction off for an image over 5 MB explains how to fix it', async () => {
  const huge = picture('huge.jpg', 1080, 8000, 6 * MB)

  sizes.set(huge, { width: 1080, height: 8000 })
  await show()
  await attach(huge)
  assert.deepEqual(canvases, [[212, 1568]])
  await toggleReduce()
  assert.deepEqual(errors, [
    'This image is larger than 5\u00A0MB. Turn on “Reduce large images” or choose a smaller image.',
  ])
  assert.doesNotMatch(body.textContent, /huge\.jpg/)
  await toggleReduce()
  assert.match(body.textContent, /huge\.jpg/)
  assert.deepEqual(canvases, [
    [212, 1568],
    [212, 1568],
  ])
  assert.deepEqual(errors, [
    'This image is larger than 5\u00A0MB. Turn on “Reduce large images” or choose a smaller image.',
  ])
})

test('a phone photo over 5 MB is reduced before sending and passes the main-process check', async () => {
  const photo = picture('phone.jpg', 4032, 3024, 12 * MB)
  let decode!: (size: { width: number; height: number }) => void

  sizes.set(
    photo,
    new Promise((resolve) => {
      decode = resolve
    }),
  )
  const reply = await show()

  await attach(photo)
  assert.match(body.textContent, /Preparing image…/)
  assert.equal(button(send)?.disabled, true)
  await act(async () => decode({ width: 4032, height: 3024 }))
  assert.doesNotMatch(body.textContent, /Preparing image…/)
  assert.match(body.textContent, /phone\.jpg/)
  assert.deepEqual(canvases, [[1568, 1176]])
  assert.deepEqual(released, ['phone.jpg'])
  await pick('Provider', 'one')
  await pick('Model', 'shared')
  await confirmDestination()
  await click(send)
  const [request] = requests

  assert.equal(request.mime, 'image/jpeg')
  assert.deepEqual(request.image, new Uint8Array(smallJpeg))
  assert.ok(request.image.length <= 5 * MB)
  assert.ok(cleanVisionImage(request.image, request.mime))
  await reply({ ok: true, text: 'Simulated answer' })
  assert.equal(body.querySelector('textarea')?.value, 'Simulated answer')
  assert.deepEqual(errors, [])
})

test('a slower earlier pick never replaces the latest one', async () => {
  const slow = picture('slow.png', 5000, 3000, 8 * MB)
  let decode!: (size: { width: number; height: number }) => void

  sizes.set(
    slow,
    new Promise((resolve) => {
      decode = resolve
    }),
  )
  await show()
  await attach(slow)
  await attach(image)
  assert.match(body.textContent, /Preparing image…/)
  await act(async () => decode({ width: 5000, height: 3000 }))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
  assert.match(body.textContent, /private\.jpg/)
  assert.doesNotMatch(body.textContent, /slow\.png/)
  assert.ok(released.includes('slow.png'))
  assert.deepEqual(errors, [])
})

test('one image is prepared at a time and only the latest waiting choice runs', async () => {
  const first = picture('first.jpg', 4032, 3024, 12 * MB)
  const second = picture('second.jpg', 4032, 3024, 12 * MB)
  const third = picture('third.jpg', 4032, 3024, 12 * MB)
  let decode!: (size: { width: number; height: number }) => void

  sizes.set(
    first,
    new Promise((resolve) => {
      decode = resolve
    }),
  )
  sizes.set(second, { width: 4032, height: 3024 })
  sizes.set(third, { width: 4032, height: 3024 })
  await show()
  await attach(first)
  await attach(second)
  await attach(third)
  assert.deepEqual(decoding.order, ['first.jpg'])
  assert.match(body.textContent, /Preparing image…/)
  await act(async () => decode({ width: 4032, height: 3024 }))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
  assert.deepEqual(decoding.order, ['first.jpg', 'third.jpg'])
  assert.equal(decoding.most, 1)
  assert.deepEqual(canvases, [[1568, 1176]])
  assert.ok(released.includes('first.jpg'))
  assert.match(body.textContent, /third\.jpg/)
  assert.doesNotMatch(body.textContent, /second\.jpg|first\.jpg|Preparing image…/)
  assert.deepEqual(errors, [])
})

test('closing the dialog while preparing drops the result', async () => {
  const photo = picture('late.jpg', 4032, 3024, 12 * MB)
  let decode!: (size: { width: number; height: number }) => void

  sizes.set(
    photo,
    new Promise((resolve) => {
      decode = resolve
    }),
  )
  await show()
  await attach(photo)
  await click('Cancel')
  await act(async () => decode({ width: 4032, height: 3024 }))
  assert.deepEqual(released, ['late.jpg'])
  assert.deepEqual(canvases, [])
  assert.deepEqual(errors, [])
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
