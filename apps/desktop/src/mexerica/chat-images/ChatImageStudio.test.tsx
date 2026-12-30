import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, isValidElement, useEffect, useState } from 'react'

import type {
  ChatImageAdvancedDraft,
  ChatImageProgressEvent,
} from '../../../shared/mexerica/chat-image-advanced'
import type {
  ChatImageCatalog,
  ChatImageDraft,
  ChatImagePrepared,
  ChatImageResult,
  ChatImageScope,
} from '../../../shared/mexerica/chat-images'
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
notifyManager.setScheduler(queueMicrotask)

const errors: string[] = []
const warn = (message: string) => errors.push(message)

const notices: string[] = []

mock.module('../../components/ui/toast', () => ({
  toast: { error: warn, apiError: warn, info: (message: string) => notices.push(message) },
}))
mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    ariaLabel: string
    id?: string
    value: string
    options: AppSelectOption[]
    onValueChange: (value: string) => void
    disabled?: boolean
  }) => (
    <select
      id={props.id}
      aria-label={props.ariaLabel}
      value={props.value}
      disabled={props.disabled}
      onChange={(event) => props.onValueChange(event.target.value)}
    >
      <option value="" />
      {props.options.map(({ value, label }) => (
        <option key={value} value={value}>
          {isValidElement<{ children?: string }>(label) ? label.props.children : label}
        </option>
      ))}
    </select>
  ),
}))
mock.module('../../components/ConfirmDialog', () => ({
  ConfirmDialog: (props: {
    open: boolean
    confirmLabel: string
    onConfirm: () => Promise<void>
  }) =>
    props.open ? (
      <button data-confirm onClick={() => void props.onConfirm()}>
        {props.confirmLabel}
      </button>
    ) : null,
}))

const scope: ChatImageScope = { teamId: 'team-1', sessionId: 'session-1' }
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const calls = {
  list: [] as ChatImageScope[],
  prepare: [] as ChatImageDraft[],
  run: [] as string[],
  cancel: [] as string[],
  read: [] as string[],
  remove: [] as string[],
}
const urls = { made: [] as string[], revoked: [] as string[] }
let catalog: ChatImageCatalog | null
let readCatalog = async () => structuredClone(catalog)
let prepared: () => Promise<ChatImagePrepared>
let ran: () => Promise<ChatImageResult>
let removed = true

function catalogWith(count: number, providers = true): ChatImageCatalog {
  return {
    providers: providers
      ? [
          {
            id: 'openai',
            name: 'OpenAI',
            models: ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'],
          },
        ]
      : [],
    attachments: Array.from({ length: count }, (_, index) => ({
      id: `img-${index + 1}`,
      createdAt: Date.UTC(2026, 11, 20, 12, index),
    })),
  }
}

Object.assign(URL, {
  createObjectURL: () => {
    const url = `blob:test/${urls.made.length + 1}`

    urls.made.push(url)

    return url
  },
  revokeObjectURL: (url: string) => urls.revoked.push(url),
})
Object.assign(dom, {
  api: {
    imageStudioList: async (value: ChatImageScope) => {
      calls.list.push(value)

      return readCatalog()
    },
    imageStudioPrepare: async (value: ChatImageScope, draft: ChatImageDraft) => {
      assert.deepEqual(value, scope)
      calls.prepare.push(draft)

      return prepared()
    },
    imageStudioRun: async (approvalId: string) => {
      calls.run.push(approvalId)

      return ran()
    },
    imageStudioCancel: async (approvalId: string) => {
      calls.cancel.push(approvalId)
    },
    imageStudioRead: async (value: ChatImageScope, id: string) => {
      assert.deepEqual(value, scope)
      calls.read.push(id)

      return catalog?.attachments.some((item) => item.id === id) ? png : null
    },
    imageStudioDelete: async (value: ChatImageScope, id: string) => {
      assert.deepEqual(value, scope)
      calls.remove.push(id)
      if (removed && catalog)
        catalog.attachments = catalog.attachments.filter((item) => item.id !== id)

      return removed
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { ChatImageStudio } = await import('./ChatImageStudio')
const body = dom.document.body
const host = dom.document.createElement('div')

body.append(host)
let root: ReturnType<typeof createRoot>
let closeStudio: () => void

function Harness() {
  const [open, setOpen] = useState(true)

  useEffect(() => {
    closeStudio = () => setOpen(false)
  }, [])

  return open ? <ChatImageStudio scope={scope} onClose={() => setOpen(false)} /> : null
}

async function settle() {
  for (let i = 0; i < 5; i++) await act(async () => new Promise((done) => setTimeout(done, 0)))
}

async function show(value: ChatImageCatalog | null = catalogWith(0)) {
  catalog = value
  root = createRoot(host as unknown as HTMLElement)
  await act(async () => root.render(<Harness />))
  await settle()
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  for (const list of [...Object.values(calls), errors, notices, urls.made, urls.revoked])
    list.length = 0
  readCatalog = async () => structuredClone(catalog)
  prepared = async () => ({ ok: true, approvalId: 'approval-1' })
  ran = async () => ({ ok: true, attachment: { id: 'img-new', createdAt: Date.now() } })
  removed = true
  for (const key of [
    'imageStudioAdvancedPrepare',
    'imageStudioChooseFiles',
    'onImageStudioProgress',
  ])
    Reflect.deleteProperty((dom as unknown as Window & { api: Window['api'] }).api, key)
})
prepared = async () => ({ ok: true, approvalId: 'approval-1' })
ran = async () => ({ ok: true, attachment: { id: 'img-new', createdAt: Date.now() } })

function button(label: string) {
  return [...body.querySelectorAll('button')].find((item) => item.textContent?.trim() === label)
}

async function click(label: string) {
  const found = button(label)

  assert.ok(found, `Missing ${label}`)
  assert.equal(found.disabled, false, `${label} is disabled`)
  await act(async () => found.click())
  await settle()
}

async function openImage(number: number) {
  const found = body.querySelectorAll('li button')[number - 1]

  assert.ok(found instanceof dom.HTMLButtonElement)
  await act(async () => found.click())
  await settle()
}

async function pick(label: string, value: string) {
  const labelled = [...body.querySelectorAll('label')].find((item) => item.textContent === label)
  const field = labelled?.control ?? body.querySelector(`select[aria-label="${label}"]`)

  assert.ok(field instanceof dom.HTMLSelectElement)
  await act(async () => {
    field.value = value
    field.dispatchEvent(new dom.Event('change', { bubbles: true }))
  })
}

test('advanced form applies the provider limit and exact order, confirms the cost facts, then discards preview on cancel', async () => {
  const selectModel = 'gpt-image-2.6-sunburst'
  const advanced = catalogWith(1)
  const sizes = [
    { aspectRatio: '1:1', resolution: '1K', width: 1024, height: 1024 },
    { aspectRatio: '16:9', resolution: '4K', width: 3840, height: 2160 },
  ] as const
  const approvals: ChatImageAdvancedDraft[] = []
  const qualityByResolution = { '1K': ['low', 'high'], '4K': ['low', 'high'] } as const
  const contentFilter = 'less-restrictive' as const
  let receive: ((event: ChatImageProgressEvent) => void) | undefined
  let subscribed = false
  let finish!: (value: ChatImageResult) => void

  advanced.providers[0].capabilities = {
    [selectModel]: [
      {
        operation: 'create',
        maxReferences: 0,
        sizes,
        supportsPartialStream: true,
        qualityByResolution,
        contentFilter,
      },
      {
        operation: 'edit',
        maxReferences: 16,
        sizes,
        supportsPartialStream: true,
        qualityByResolution,
        contentFilter,
      },
    ],
  }
  Object.assign((dom as unknown as Window & { api: Window['api'] }).api, {
    imageStudioChooseFiles: async (input: ChatImageScope, remaining: number) => {
      assert.deepEqual(input, scope)
      assert.equal(remaining, 15)

      return {
        ok: true,
        files: Array.from({ length: 15 }, (_, index) => ({
          id: `file-${index + 1}`,
          name: `File ${index + 1}.png`,
        })),
      }
    },
    imageStudioAdvancedPrepare: async (input: ChatImageScope, value: ChatImageAdvancedDraft) => {
      assert.deepEqual(input, scope)
      approvals.push(value)

      return {
        ok: true,
        approvalId: 'advanced-1',
        quote: {
          ...sizes[1],
          preview: true,
          quality: value.output.quality,
          contentFilter,
          operation: 'edit',
          providerId: 'openai',
          model: selectModel,
          referenceCount: value.references.length,
        },
      }
    },
    onImageStudioProgress: (subscriber: typeof receive) => {
      receive = subscriber
      subscribed = true

      return () => {
        subscribed = false
      }
    },
  })
  ran = () =>
    new Promise((resolve) => {
      assert.equal(subscribed, true)
      finish = resolve
    })
  await show(advanced)
  await fillNewImage()
  await click('Choose from conversation')
  await click('Image 1')
  await click('Choose from computer')
  assert.match(body.textContent ?? '', /16 of 16 images/)
  assert.equal(button('Choose from computer')?.disabled, true)
  const move = body.querySelector('button[aria-label="Move Image 1 down"]')
  const remove = body.querySelector('button[aria-label="Remove File 15.png"]')

  assert.ok(move instanceof dom.HTMLButtonElement && remove instanceof dom.HTMLButtonElement)
  await act(async () => move.click())
  await act(async () => remove.click())
  await settle()
  assert.match(body.textContent ?? '', /15 of 16 images/)
  await pick('Aspect ratio', '16:9')
  await pick('Resolution', '4K')
  assert.match(body.textContent ?? '', /Low quality/)
  await pick('Quality', 'high')
  const toggle = body.querySelector('[role="switch"]')

  assert.ok(toggle instanceof dom.HTMLElement)
  await act(async () => toggle.click())
  await click('Review cost')
  assert.deepEqual(calls.prepare, [])
  assert.deepEqual(calls.run, [])
  assert.deepEqual(approvals[0], {
    providerId: 'openai',
    model: selectModel,
    prompt: 'An orange cat',
    output: { aspectRatio: '16:9', resolution: '4K', preview: true, quality: 'high' },
    references: [
      { kind: 'file', id: 'file-1' },
      { kind: 'gallery', id: 'img-1' },
      ...Array.from({ length: 13 }, (_, index) => ({ kind: 'file', id: `file-${index + 2}` })),
    ],
  })
  assert.match(body.textContent ?? '', /3840×2160/)
  assert.match(body.textContent ?? '', /High quality/)
  assert.match(body.textContent ?? '', /Less restrictive filtering/)
  assert.match(body.textContent ?? '', /Higher quality may cost more/)
  assert.doesNotMatch(body.textContent ?? '', /Size 1024×1024/)
  assert.match(body.textContent ?? '', /More references and larger images may cost more/)
  assert.match(body.textContent ?? '', /A preview during generation may cost extra/)
  await click('Accept the charge and send')
  const partial = {
    approvalId: 'advanced-1',
    stage: 'rendering_preview',
    elapsedMs: 2500,
    partialImageBytes: png,
  } as const

  await act(async () => receive?.({ ...partial, approvalId: 'another-window' }))
  assert.doesNotMatch(body.textContent ?? '', /Partial image preview/)
  await act(async () => receive?.(partial))
  const blob = urls.made.at(-1)

  assert.ok(blob)
  assert.ok(body.querySelector('img[alt="Partial image preview"]'))
  assert.match(body.textContent ?? '', /Elapsed time: 2 sec/)
  await click('Cancel')
  assert.equal(subscribed, false)
  assert.ok(urls.revoked.includes(blob))
  assert.deepEqual(calls.cancel, ['advanced-1'])
  await act(async () => {
    receive?.(partial)
    finish({ ok: true, attachment: { id: 'too-late', createdAt: 10 } })
  })
  assert.equal(body.querySelector('img[alt="Partial image preview"]'), null)
  assert.deepEqual(calls.read, [])
})

async function write(text: string) {
  const field = body.querySelector('textarea')
  const setter = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set

  assert.ok(field && setter)
  await act(async () => {
    setter.call(field, text)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

async function fillNewImage(prompt = 'An orange cat') {
  await click('New image')
  await pick('Model', 'gpt-image-2.6-sunburst')
  await write(prompt)
}

test('preparing sends nothing; only the cost confirmation runs the request, once', async () => {
  catalog = catalogWith(0)
  ran = async () => {
    catalog = catalogWith(1)
    catalog.attachments[0].id = 'img-new'

    return { ok: true, attachment: catalog.attachments[0] }
  }
  await show(catalogWith(0))
  assert.deepEqual(calls.list, [scope])
  await fillNewImage()
  await click('Review cost')
  assert.deepEqual(calls.prepare, [
    { providerId: 'openai', model: 'gpt-image-2.6-sunburst', prompt: 'An orange cat' },
  ])
  assert.deepEqual(calls.run, [])
  const text = body.textContent ?? ''

  assert.match(text, /charged to your OpenAI API account, priced by usage/)
  assert.match(text, /Sent to OpenAI: your text\./)
  assert.match(text, /Size 1024×1024, low quality/)
  assert.match(text, /If you stop after sending, you may still be charged/)
  assert.equal(
    body.querySelector('a[target="_blank"]')?.getAttribute('href'),
    'https://developers.openai.com/api/docs/pricing#image-generation',
  )
  await click('Accept the charge and send')
  assert.deepEqual(calls.run, ['approval-1'])
  assert.deepEqual(calls.read, ['img-new'])
  assert.equal(button('Compare with the original'), undefined)
  assert.ok(body.querySelector('img[src^="blob:test/"]'))
  assert.deepEqual(calls.cancel, [])
})

test('a double click sends once and keeps the first answer', async () => {
  let finish!: (value: ChatImageResult) => void

  ran = () =>
    new Promise((resolve) => {
      finish = resolve
    })
  await show()
  await fillNewImage()
  const review = button('Review cost')

  assert.ok(review)
  await act(async () => {
    review.click()
    review.click()
  })
  await settle()
  assert.equal(calls.prepare.length, 1)
  const accept = button('Accept the charge and send')

  assert.ok(accept)
  await act(async () => {
    accept.click()
    accept.click()
  })
  assert.deepEqual(calls.run, ['approval-1'])
  catalog = catalogWith(1)
  catalog.attachments[0].id = 'img-new'
  await act(async () => finish({ ok: true, attachment: catalog!.attachments[0] }))
  await settle()
  assert.deepEqual(errors, [])
  assert.deepEqual(calls.cancel, [])
  assert.deepEqual(calls.read, ['img-new'])
})

test('a saved image opens immediately even when refreshing the catalog is slow', async () => {
  let finishRefresh!: (value: ChatImageCatalog | null) => void

  await show()
  ran = async () => {
    catalog = catalogWith(1)

    return { ok: true, attachment: catalog.attachments[0] }
  }
  readCatalog = () =>
    new Promise((resolve) => {
      finishRefresh = resolve
    })
  await fillNewImage()
  await click('Review cost')
  await click('Accept the charge and send')
  assert.equal(calls.list.length, 2, 'refresh was started but has not returned')
  assert.deepEqual(calls.read, ['img-1'])
  assert.ok(body.querySelector('img[src^="blob:test/"]'))
  assert.doesNotMatch(body.textContent ?? '', /This image is no longer on this computer/)
  await act(() => finishRefresh(catalog))
})

test('a failure is not retried and needs a new confirmation', async () => {
  ran = async () => ({ ok: false, reason: 'rate_limit' })
  await show()
  await fillNewImage()
  await click('Review cost')
  await click('Accept the charge and send')
  assert.deepEqual(calls.run, ['approval-1'])
  assert.deepEqual(errors, ['OpenAI is receiving too many requests. Try again in a moment.'])
  assert.ok(button('Review cost'), 'goes back to the form')
  await settle()
  assert.deepEqual(calls.run, ['approval-1'])
})

test('a locally saved image awaiting access is not presented as failed or offered for retry', async () => {
  ran = async () => {
    catalog = null

    return { ok: false, reason: 'saved_pending_access' }
  }
  await show()
  await fillNewImage()
  await click('Review cost')
  await click('Accept the charge and send')
  assert.deepEqual(notices, [
    'Image saved here. Reopen this conversation when your connection is back.',
  ])
  assert.deepEqual(errors, [])
  assert.deepEqual(calls.run, ['approval-1'])
  assert.deepEqual(calls.read, [])
  assert.equal(button('Review cost'), undefined)
})

test('every failure reason has its own text, and cancelled says nothing', async () => {
  const { chatImageFailureText } = await import('./chatImageCopy')
  const reasons = [
    'unavailable',
    'model_unavailable',
    'discovery_unknown',
    'invalid',
    'busy',
    'expired',
    'refused',
    'rate_limit',
    'quota',
    'storage_limit',
    'storage_failed',
    'saved_pending_access',
    'timeout',
    'failed',
  ] as const
  const texts = reasons.map((reason) => chatImageFailureText(reason))

  assert.equal(new Set(texts).size, reasons.length)
  assert.ok(texts.every(Boolean))
  assert.equal(chatImageFailureText('cancelled'), null)
  root = createRoot(host as unknown as HTMLElement)
})

test('going back or closing drops the approval, and a late answer stays hidden', async () => {
  await show()
  await fillNewImage()
  await click('Review cost')
  await click('Back')
  assert.deepEqual(calls.cancel, ['approval-1'])
  assert.ok(button('Review cost'))

  let answer!: (value: ChatImagePrepared) => void

  prepared = () =>
    new Promise((resolve) => {
      answer = resolve
    })
  await click('Review cost')
  await act(async () => closeStudio())
  await act(async () => answer({ ok: true, approvalId: 'approval-late' }))
  await settle()
  assert.deepEqual(calls.cancel, ['approval-1', 'approval-late'])
  assert.deepEqual(calls.run, [])
  assert.equal(body.textContent?.includes('Confirm before sending'), false)
})

test('stopping while sending cancels and ignores the late result', async () => {
  let finish!: (value: ChatImageResult) => void

  ran = () =>
    new Promise((resolve) => {
      finish = resolve
    })
  await show()
  await fillNewImage()
  await click('Review cost')
  await click('Accept the charge and send')
  assert.match(body.textContent ?? '', /Creating the image…/)
  await click('Stop')
  assert.deepEqual(calls.cancel, ['approval-1'])
  await act(async () => finish({ ok: true, attachment: { id: 'img-late', createdAt: 1 } }))
  await settle()
  assert.deepEqual(calls.read, [])
  assert.ok(button('Review cost'))
})

test('bytes load only for the opened image; editing sends only that image and keeps it', async () => {
  await show(catalogWith(3))
  assert.deepEqual(calls.read, [])
  assert.equal(body.querySelectorAll('li').length, 3)
  await openImage(2)
  assert.deepEqual(calls.read, ['img-2'])
  await click('Edit this image')
  await pick('Model', 'gpt-image-2.6-flare')
  await write('Make the sky blue')
  await click('Review cost')
  assert.deepEqual(calls.prepare.at(-1), {
    providerId: 'openai',
    model: 'gpt-image-2.6-flare',
    prompt: 'Make the sky blue',
    sourceId: 'img-2',
  })
  assert.match(body.textContent ?? '', /your text and only the chosen image/)
  assert.match(body.textContent ?? '', /The original is kept/)
  await act(async () => closeStudio())
  assert.deepEqual(calls.cancel, ['approval-1'])
  assert.deepEqual(new Set(urls.revoked), new Set(urls.made))
})

test('compares against the actual reference of a new edit, only when opened', async () => {
  const current = catalogWith(2)
  const model = 'gpt-image-2.6-flare'
  const size = { aspectRatio: '1:1', resolution: '1K', width: 1024, height: 1024 } as const
  const approvals: ChatImageAdvancedDraft[] = []

  current.providers[0].capabilities = {
    [model]: (['create', 'edit'] as const).map((operation) => ({
      operation,
      maxReferences: operation === 'edit' ? 16 : 0,
      sizes: [size],
      supportsPartialStream: false,
    })),
  }
  Object.assign((dom as unknown as Window & { api: Window['api'] }).api, {
    imageStudioAdvancedPrepare: async (input: ChatImageScope, value: ChatImageAdvancedDraft) => {
      assert.deepEqual(input, scope)
      approvals.push(value)

      return {
        ok: true,
        approvalId: 'approval-1',
        quote: {
          ...size,
          preview: false,
          operation: 'edit',
          providerId: 'openai',
          model,
          referenceCount: 1,
        },
      }
    },
  })
  const edited = { id: 'img-new', createdAt: Date.now() }

  ran = async () => {
    current.attachments.unshift(edited)

    return { ok: true, attachment: edited, comparisonSourceId: 'img-2' }
  }
  await show(current)
  await openImage(1)
  await click('Edit this image')
  await pick('Model', model)
  const remove = body.querySelector('button[aria-label="Remove Image 1"]')

  assert.ok(remove instanceof dom.HTMLButtonElement)
  await act(async () => remove.click())
  await click('Choose from conversation')
  await click('Image 2')
  await write('Make the sky blue')
  await click('Review cost')
  assert.deepEqual(approvals[0]?.references, [{ id: 'img-2', kind: 'gallery' }])
  await click('Accept the charge and send')
  assert.deepEqual(calls.run, ['approval-1'])
  assert.equal(calls.read.at(-1), 'img-new')
  const reads = calls.read.length

  await click('Compare with the original')
  assert.deepEqual(calls.read.slice(reads), ['img-2'])
  assert.ok(body.querySelector('img[alt="Before"]'))
  assert.ok(body.querySelector('img[alt="After"]'))
  assert.equal(
    body.querySelector('input[aria-label="Compare versions"]')?.getAttribute('aria-valuenow'),
    '50',
  )
  const original = urls.made.at(-1)

  assert.ok(original)
  await click('Compare with the original')
  assert.ok(urls.revoked.includes(original))
  assert.equal(body.querySelector('img[alt="Before"]'), null)

  // The original disappeared elsewhere while the result stayed open.
  current.attachments = current.attachments.filter(({ id }) => id !== 'img-2')
  await click('Compare with the original')
  assert.match(body.textContent ?? '', /The original image is unavailable/)
  assert.ok(body.querySelector('img[alt^="Image 1, created"]'))
  assert.deepEqual(calls.run, ['approval-1'])
  await click('Back')
  await openImage(1)
  assert.equal(button('Compare with the original'), undefined)
})

test('deleting removes only the chosen image', async () => {
  await show(catalogWith(2))
  await openImage(1)
  await click('Delete image')
  await act(async () => (body.querySelector('[data-confirm]') as HTMLButtonElement).click())
  await settle()
  assert.deepEqual(calls.remove, ['img-1'])
  assert.equal(body.querySelectorAll('li').length, 1)
  assert.deepEqual(new Set(urls.revoked), new Set(urls.made))
})

test('a failed delete keeps the image and says so', async () => {
  removed = false
  await show(catalogWith(1))
  await openImage(1)
  await click('Delete image')
  await act(async () => (body.querySelector('[data-confirm]') as HTMLButtonElement).click())
  await settle()
  assert.deepEqual(errors, ['Could not delete the image.'])
  assert.ok(button('Edit this image'))
})

test('no connection, a full conversation or an unavailable scope block new requests', async () => {
  await show(catalogWith(1, false))
  assert.equal(button('New image')?.disabled, true)
  assert.match(body.textContent ?? '', /Connect an OpenAI API account/)
  await act(async () => root.unmount())
  queryClient.clear()

  await show(catalogWith(16))
  assert.equal(button('New image')?.disabled, true)
  assert.match(body.textContent ?? '', /Limit reached/)
  await act(async () => root.unmount())
  queryClient.clear()

  await show(null)
  assert.match(body.textContent ?? '', /Images are not available here/)
  assert.equal(button('New image'), undefined)
  assert.deepEqual(calls.prepare, [])
})

test('a connected key without image access can still reopen saved images', async () => {
  await show({ ...catalogWith(1, false), modelAccess: 'denied' })
  assert.match(body.textContent ?? '', /Selected credential does not have permission/)
  assert.doesNotMatch(body.textContent ?? '', /Connect an OpenAI API account/)
  assert.equal(button('New image')?.disabled, true)
  await openImage(1)
  assert.ok(body.querySelector('img[src^="blob:test/"]'))
  assert.equal(button('Edit this image')?.disabled, true)
})

test('a failed gallery read can be retried without creating an image', async () => {
  readCatalog = async () => {
    throw new Error('gallery read failed')
  }
  await show()
  assert.match(body.textContent ?? '', /Could not load image creation/)
  assert.doesNotMatch(body.textContent ?? '', /gallery read failed|No images yet/)
  readCatalog = async () => structuredClone(catalog)
  await click('Retry')
  assert.ok(button('New image'))
  assert.equal(calls.list.length, 2)
  assert.equal(calls.run.length, 0)
})
