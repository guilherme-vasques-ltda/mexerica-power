import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { StoragePlaceOp } from './places'
import type { ReactNode } from 'react'

const SERVICES = [
  { id: 'r2', label: 'Cloudflare R2', testing: false },
  { id: 'aws', label: 'Amazon S3', testing: false },
  { id: 'b2', label: 'Backblaze B2', testing: false },
  { id: 'bunny', label: 'Bunny Storage', testing: true },
]
const CONNECTED = {
  service: 'b2',
  label: 'Backblaze B2',
  bucket: 'fotos-da-familia',
  region: 'us-west-004',
  endpoint: 'https://s3.us-west-004.backblazeb2.com',
  keyTail: '7Q2K',
  state: 'ok',
}
const REFUSED = new Error(
  `__ATLAS_API_ERROR__${JSON.stringify({ message: 'These keys were not accepted', code: 'storage_keys_refused' })}`,
)

let connection: typeof CONNECTED | null = null
let refuse = false
const ops: StoragePlaceOp[] = []
const toasts: string[] = []

const dom = new Window()

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    mexericaStoragePlace: async (_team: string, op: StoragePlaceOp) => {
      ops.push(op)
      if (op.kind === 'connect' && refuse) throw REFUSED
      if (op.kind === 'connect') connection = { ...CONNECTED, bucket: op.input.bucket }
      if (op.kind === 'disconnect') {
        connection = null

        return null
      }

      return { connection, services: SERVICES }
    },
  },
})
mock.module('posthog-js', () => ({ default: {} }))
mock.module('../../components/ui/toast', () => ({
  toast: {
    info: (title: string) => toasts.push(`info:${title}`),
    success: (title: string) => toasts.push(`success:${title}`),
    error: (title: string, description?: string) => toasts.push(`error:${title}|${description}`),
    apiError: (title: string) => toasts.push(`apiError:${title}`),
  },
}))

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  ResizeObserver: dom.ResizeObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: (element: Element) => dom.getComputedStyle(element as never),
  requestAnimationFrame: (callback: FrameRequestCallback) => dom.requestAnimationFrame(callback),
  cancelAnimationFrame: (id: number) => dom.cancelAnimationFrame(id),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { ConnectStoragePage } = await import('./ConnectStorage')

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))

async function render(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(node))
  await settle()

  return {
    container,
    unmount: async () => {
      await act(() => root.unmount())
      container.remove()
      queryClient.clear()
      ops.length = 0
      toasts.length = 0
      refuse = false
    },
  }
}

const button = (root: ParentNode, text: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) as
    HTMLButtonElement | undefined

async function type(root: ParentNode, name: string, value: string) {
  const input = root.querySelector(`input[name="${name}"]`) as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

  await act(async () => {
    setter?.call(input, value)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })
}

async function submit(root: ParentNode) {
  await act(async () => button(root, 'Test and save')?.click())
  await settle()
}

test('a new connection: pick the service, see where each value is, and fix a bad one first', async () => {
  connection = null
  const view = await render(<ConnectStoragePage teamId="team" onBack={() => {}} />)

  try {
    const text = view.container.textContent ?? ''

    assert.ok(text.includes('Connect my storage'))
    assert.ok(text.includes('Cloudflare R2') && text.includes('Bunny Storage'))
    assert.ok(text.includes('Being tested'))
    assert.ok(text.includes('R2 Object Storage'))
    assert.ok(text.includes('No fee when your files are downloaded.'))
    assert.equal(view.container.querySelectorAll('[role="radio"] img').length, SERVICES.length)
    const steps = view.container.querySelector('[data-testid="storage-steps"]')
    const link = steps?.querySelector('a') as HTMLAnchorElement

    assert.ok(steps?.textContent?.includes('How to connect Cloudflare R2'))
    assert.equal(steps?.querySelectorAll('li').length, 3)
    assert.equal(link.textContent, 'How to get the keys')
    assert.equal(link.getAttribute('href'), 'https://docs.mexerica.app/en/storage/r2')
    assert.equal(link.getAttribute('target'), '_blank')
    const where = [...view.container.querySelectorAll('details')]

    assert.equal(where.length, 3)
    assert.ok(where.every((item) => !item.open))
    assert.ok(
      where.every((item) => item.querySelector('summary')?.textContent === 'Where do I find this?'),
    )
    assert.ok(where[0]?.textContent?.includes("copy the bucket's name"))
    assert.equal(view.container.querySelector('input[name="region"]'), null)
    assert.equal(
      (view.container.querySelector('input[name="secretAccessKey"]') as HTMLInputElement).type,
      'password',
    )
    await type(view.container, 'bucket', 'Fotos Grandes')
    await submit(view.container)
    assert.ok(!ops.some((op) => op.kind === 'connect'))
    assert.ok(toasts[0]?.startsWith('error:Could not connect your storage|Bucket name:'))
  } finally {
    await view.unmount()
  }
})

test('Amazon S3 asks for the region instead of an address, and the bucket is tested and saved', async () => {
  connection = null
  const view = await render(<ConnectStoragePage teamId="team" onBack={() => {}} />)

  try {
    const aws = [...view.container.querySelectorAll('[role="radio"]')].find((radio) =>
      radio.textContent?.includes('Amazon S3'),
    ) as HTMLElement

    await act(async () => aws.click())
    await settle()
    assert.equal(view.container.querySelector('input[name="endpoint"]'), null)
    assert.equal(
      view.container.querySelector('[data-testid="storage-steps"] a')?.getAttribute('href'),
      'https://docs.mexerica.app/en/storage/aws-s3',
    )
    assert.ok(view.container.textContent?.includes('In IAM, create a user'))
    await type(view.container, 'bucket', 'fotos-da-familia')
    await type(view.container, 'region', 'sa-east-1')
    await type(view.container, 'accessKeyId', 'AKIAEXEMPLO7Q2K')
    await type(view.container, 'secretAccessKey', 'segredo-ficticio-123')
    await submit(view.container)
    const sent = ops.find((op) => op.kind === 'connect')

    assert.deepEqual(sent, {
      kind: 'connect',
      input: {
        service: 'aws',
        bucket: 'fotos-da-familia',
        region: 'sa-east-1',
        endpoint: '',
        accessKeyId: 'AKIAEXEMPLO7Q2K',
        secretAccessKey: 'segredo-ficticio-123',
      },
    })
    assert.ok(toasts.includes('success:Your storage is connected'))
    assert.ok(view.container.textContent?.includes('Key ending in 7Q2K'))
  } finally {
    await view.unmount()
  }
})

test('a refused test says so in the toast and keeps the form', async () => {
  connection = null
  refuse = true
  const view = await render(<ConnectStoragePage teamId="team" onBack={() => {}} />)

  try {
    await type(view.container, 'bucket', 'fotos')
    await type(
      view.container,
      'endpoint',
      'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com',
    )
    await type(view.container, 'accessKeyId', 'AKIAEXEMPLO7Q2K')
    await type(view.container, 'secretAccessKey', 'segredo-ficticio-123')
    await submit(view.container)
    assert.ok(toasts.includes('apiError:Could not connect your storage'))
    assert.ok(view.container.querySelector('[data-testid="storage-connect-form"]'))
  } finally {
    await view.unmount()
  }
})

test('connected: the bucket and key ending, a change keeps all but the keys, and disconnect asks first', async () => {
  connection = { ...CONNECTED }
  const view = await render(<ConnectStoragePage teamId="team" onBack={() => {}} />)

  try {
    const card =
      view.container.querySelector('[data-testid="storage-connected"]')?.textContent ?? ''

    assert.ok(card.includes('fotos-da-familia') && card.includes('Backblaze B2'))
    assert.ok(card.includes('7Q2K'))
    assert.ok(view.container.querySelector('[data-testid="storage-connected"] img'))
    await act(async () => button(view.container, 'Change')?.click())
    await settle()
    const value = (name: string) =>
      (view.container.querySelector(`input[name="${name}"]`) as HTMLInputElement).value

    assert.equal(value('bucket'), 'fotos-da-familia')
    assert.equal(value('endpoint'), 'https://s3.us-west-004.backblazeb2.com')
    assert.equal(value('accessKeyId'), '')
    assert.equal(value('secretAccessKey'), '')
    assert.ok(view.container.textContent?.includes('Enter the secret key again'))
    await act(async () => button(view.container, 'Cancel')?.click())
    await settle()
    await act(async () => button(view.container, 'Disconnect')?.click())
    await settle()
    assert.ok(!ops.some((op) => op.kind === 'disconnect'))
    assert.ok(dom.document.body.textContent?.includes('Nothing in your bucket is deleted.'))
  } finally {
    await view.unmount()
  }
})
