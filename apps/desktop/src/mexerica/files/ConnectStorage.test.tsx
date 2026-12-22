import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { StorageQuota } from './contract'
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
let offersMove = true
let unavailable = false
let quota: StorageQuota | null = null
const ops: StoragePlaceOp[] = []
const toasts: string[] = []

const dom = new Window()

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    mexericaStorageCapabilities: async () => ({ botStorage: true, quota: true, move: offersMove }),
    mexericaStorageQuota: async () => quota,
    mexericaStoragePlace: async (_team: string, op: StoragePlaceOp) => {
      ops.push(op)
      if (op.kind === 'moves') return []
      if (unavailable) throw new Error('fixture timeout')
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
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { ConnectStoragePage } = await import('./ConnectStorage')
const { FilesSettings } = await import('./FilesSettings')
const viewer = { id: 'viewer', name: 'Test', username: 'test', email: '' }

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))

async function waitFor(container: ParentNode, selector: string) {
  for (let attempt = 0; attempt < 20 && !container.querySelector(selector); attempt++)
    await settle()
  assert.ok(container.querySelector(selector), `Missing ${selector}: ${container.textContent}`)
}

async function render(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(<CurrentUserContext value={viewer}>{node}</CurrentUserContext>))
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
      offersMove = true
      unavailable = false
      quota = null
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

test('settings show managed usage and the server catalog; the button only opens the form', async () => {
  connection = null
  quota = { bytes: 0, limitBytes: 1024 ** 3, freeBytes: 1024 ** 3 }
  const view = await render(<FilesSettings teamId="team" />)

  try {
    await waitFor(view.container, '[role="meter"]')
    await waitFor(view.container, 'ul img')
    const text = view.container.textContent ?? ''

    assert.ok(text.includes('Mexerica storage') && text.includes('Files you already have'))
    assert.ok(text.includes('0 B') && text.includes('free'))
    assert.ok(text.includes('Not connected') && text.includes('Being tested'))
    assert.ok(!text.includes('Mamute Cloud'))
    assert.equal(view.container.querySelectorAll('ul img').length, SERVICES.length)
    assert.equal(ops.filter(({ kind }) => kind === 'connectPage').length, 1)
    assert.ok(ops.every(({ kind }) => ['connectPage', 'moves'].includes(kind)))
    await act(async () => button(view.container, 'Connect my storage')?.click())
    await settle()
    assert.ok(view.container.querySelector('[data-testid="storage-connect-form"]'))
    assert.ok(ops.every(({ kind }) => ['connectPage', 'moves'].includes(kind)))
    await act(async () => button(view.container, 'Files and storage')?.click())
    await settle()
    assert.equal(dom.document.activeElement?.textContent, 'Connect my storage')
    await act(async () => button(view.container, 'Move my files here')?.click())
    assert.equal(ops.filter(({ kind }) => kind === 'startMove').length, 1)
  } finally {
    await view.unmount()
  }
})

test('settings distinguish a connected bucket from missing usage', async () => {
  connection = CONNECTED
  const view = await render(<FilesSettings teamId="team" />)

  try {
    await waitFor(view.container, 'ul img')
    await waitFor(view.container, '[role="alert"]')
    const text = view.container.textContent ?? ''

    assert.ok(text.includes('Your bucket “fotos-da-familia” (Backblaze B2)'))
    assert.ok(text.includes('Could not measure your storage use.'))
    assert.ok(!text.includes('7Q2K'))
    assert.equal(view.container.querySelector('[role="meter"]'), null)
    assert.ok(button(view.container, 'Manage storage connection'))
    assert.ok(!button(view.container, 'Connect my storage'))
  } finally {
    await view.unmount()
  }
})

test('a failed destination read does not imply the default destination or enable moving', async () => {
  unavailable = true
  connection = null
  const view = await render(<FilesSettings teamId="team" />)

  try {
    await waitFor(view.container, '[data-testid="storage-place"] [role="alert"]')
    assert.ok(button(view.container, 'Move my files here')?.disabled)
    assert.equal(button(view.container, 'Connect my storage'), undefined)
    assert.ok(!view.container.textContent?.includes('Not connected'))
    assert.equal(
      ops.some(({ kind }) => kind === 'startMove'),
      false,
    )
  } finally {
    await view.unmount()
  }
})

test('a storage help link cannot enable a connector on a server that does not offer it', async () => {
  offersMove = false
  const view = await render(<FilesSettings teamId="team" startConnecting />)

  try {
    assert.equal(view.container.querySelector('[data-testid="storage-connect-page"]'), null)
    assert.deepEqual(ops, [])
  } finally {
    await view.unmount()
  }
})

test('a new connection: pick the service, see where each value is, and fix a bad one first', async () => {
  connection = null
  const view = await render(<ConnectStoragePage teamId="team" onBack={() => {}} />)

  try {
    const text = view.container.textContent ?? ''

    assert.ok(text.includes('Connect my storage'))
    assert.ok(text.includes('Cloudflare R2') && text.includes('Bunny Storage'))
    assert.ok(text.includes('Being tested'))
    assert.ok(text.includes('R2 Object Storage'))
    assert.ok(text.includes('Keep files in a bucket in your Cloudflare account.'))
    assert.ok(text.includes('Enter your keys only here. Never share them in chat.'))
    assert.ok(ops.every(({ kind }) => kind === 'connectPage'))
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
