import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AppSelectOption } from '../../components/ui/select'
import type {
  ChatImageAttachment,
  ChatImageCatalog,
  ChatImageDirectDraft,
  ChatImageDirectOption,
  ChatImageDirectPrepared,
  ChatImageDraft,
  ChatImageResult,
  ChatImageScope,
} from '../../../shared/mexerica/chat-images'
import type { MetaImageConnect } from '../../../shared/mexerica/meta-image-access'
import type { ChatImageMetaState } from './chatImageDirect'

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

mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (message: string) => errors.push(message),
    apiError: (message: string) => errors.push(message),
    info: (message: string) => errors.push(message),
  },
}))
mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    id?: string
    ariaLabel: string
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
          {label}
        </option>
      ))}
    </select>
  ),
}))
mock.module('../../components/ui/checkbox', () => ({
  Checkbox: (props: {
    checked: boolean
    disabled?: boolean
    'aria-label': string
    onCheckedChange: (value: boolean) => void
  }) => (
    <input
      type="checkbox"
      aria-label={props['aria-label']}
      checked={props.checked}
      disabled={props.disabled}
      onChange={(event) => props.onCheckedChange(event.target.checked)}
    />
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
const gemini = { providerId: 'conn-gemini', provider: 'gemini', name: 'Gemini do estúdio' } as const
const grok = { providerId: 'conn-grok', provider: 'grok', name: 'Grok pessoal' } as const
const offerList: ChatImageDirectOption[] = [
  { ...gemini, model: 'gemini-3-pro-image', operation: 'create' },
  { ...gemini, model: 'gemini-3-pro-image', operation: 'edit' },
  { ...grok, model: 'grok-imagine-2', operation: 'create' },
]
const calls = {
  list: 0,
  direct: 0,
  prepare: [] as ChatImageDraft[],
  directPrepare: [] as ChatImageDirectDraft[],
  run: [] as string[],
  cancel: [] as string[],
  connect: [] as MetaImageConnect[],
  revoke: [] as { revision: string }[],
}
let catalog: ChatImageCatalog
let offers: () => Promise<ChatImageDirectOption[]>
let directPrepared: (draft: ChatImageDirectDraft) => Promise<ChatImageDirectPrepared>
let ran: () => Promise<ChatImageResult>
let metaState: ChatImageMetaState | undefined
let connected: ChatImageMetaState
const api: Record<string, unknown> = {}

function catalogWith(openai: boolean, attachments: ChatImageAttachment[] = []): ChatImageCatalog {
  return {
    providers: openai ? [{ id: 'openai', name: 'OpenAI', models: ['gpt-image-2.6-flare'] }] : [],
    attachments,
  }
}

function quote(draft: ChatImageDirectDraft, extra: Partial<ChatImageDirectOption> = {}) {
  const offer = offerList.find(
    (item) =>
      item.providerId === draft.providerId &&
      item.model === draft.model &&
      item.operation === (draft.sourceId ? 'edit' : 'create'),
  )

  assert.ok(offer)

  return {
    ok: true as const,
    approvalId: 'direct-approval',
    quote: { ...offer, ...extra, payerLabel: 'Conta Google da agência', usdMicros: 39_000 },
  }
}

function reset() {
  for (const key of Object.keys(api)) delete api[key]
  Object.assign(api, {
    imageStudioList: async () => {
      calls.list++

      return structuredClone(catalog)
    },
    imageStudioPrepare: async (_: ChatImageScope, draft: ChatImageDraft) => {
      calls.prepare.push(draft)

      return { ok: true, approvalId: 'openai-approval' }
    },
    imageStudioRun: async (id: string) => {
      calls.run.push(id)

      return ran()
    },
    imageStudioCancel: async (id: string) => {
      calls.cancel.push(id)
    },
    imageStudioRead: async () => png,
    imageStudioDelete: async () => true,
    imageStudioDirectList: async (value: ChatImageScope) => {
      assert.deepEqual(value, scope)
      calls.direct++

      return offers()
    },
    imageStudioDirectPrepare: async (value: ChatImageScope, draft: ChatImageDirectDraft) => {
      assert.deepEqual(value, scope)
      calls.directPrepare.push(draft)

      return directPrepared(draft)
    },
  })
  if (metaState)
    Object.assign(api, {
      imageStudioMetaRead: async (teamId: string) => {
        assert.equal(teamId, scope.teamId)

        return metaState
      },
      imageStudioMetaConnect: async (teamId: string, input: MetaImageConnect) => {
        assert.equal(teamId, scope.teamId)
        calls.connect.push(input)
        metaState = connected

        return connected
      },
      imageStudioMetaRevoke: async (teamId: string, input: { revision: string }) => {
        assert.equal(teamId, scope.teamId)
        calls.revoke.push(input)
        metaState = { status: 'missing', revision: 'rev-3' }

        return metaState
      },
    })
}

Object.assign(URL, { createObjectURL: () => 'blob:test/1', revokeObjectURL: () => {} })
Object.assign(dom, { api })

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { ChatImageStudio } = await import('./ChatImageStudio')
const body = dom.document.body
const host = dom.document.createElement('div')

body.append(host)
let root: ReturnType<typeof createRoot>

async function settle() {
  for (let i = 0; i < 6; i++) await act(async () => new Promise((done) => setTimeout(done, 0)))
}

async function show() {
  reset()
  root = createRoot(host as unknown as HTMLElement)
  await act(async () => root.render(<ChatImageStudio scope={scope} onClose={() => {}} />))
  await settle()
}

function defaults() {
  catalog = catalogWith(true)
  offers = async () => structuredClone(offerList)
  directPrepared = async (draft) => quote(draft)
  ran = async () => ({ ok: true, attachment: { id: 'img-new', createdAt: Date.now() } })
  metaState = undefined
  connected = { status: 'ready', revision: 'rev-2', payerLabel: 'Conta Meta do estúdio' }
}

defaults()
afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  errors.length = 0
  calls.list = 0
  calls.direct = 0
  for (const list of [
    calls.prepare,
    calls.directPrepare,
    calls.run,
    calls.cancel,
    calls.connect,
    calls.revoke,
  ])
    list.length = 0
  defaults()
})

const text = () => body.textContent ?? ''
const button = (label: string) =>
  [...body.querySelectorAll('button')].find((item) => item.textContent?.trim() === label)

async function click(label: string) {
  const found = button(label)

  assert.ok(found, `Missing ${label}`)
  assert.equal(found.disabled, false, `${label} is disabled`)
  await act(async () => found.click())
  await settle()
}

function options(label: string) {
  const field = body.querySelector(`select[aria-label="${label}"]`)

  assert.ok(field instanceof dom.HTMLSelectElement)

  return [...field.options].map((item) => item.textContent).filter(Boolean)
}

async function pick(label: string, value: string) {
  const labelled = [...body.querySelectorAll('label')].find((item) => item.textContent === label)
  const field = labelled
    ? dom.document.getElementById(labelled.htmlFor)
    : body.querySelector(`select[aria-label="${label}"]`)

  assert.ok(field instanceof dom.HTMLSelectElement)
  await act(async () => {
    field.value = value
    field.dispatchEvent(new dom.Event('change', { bubbles: true }))
  })
}

async function type(selector: string, value: string) {
  const field = body.querySelector(selector)
  const proto =
    field instanceof dom.HTMLTextAreaElement
      ? dom.HTMLTextAreaElement.prototype
      : dom.HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set

  assert.ok(field && setter, `Missing ${selector}`)
  await act(async () => {
    setter.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

async function fill(connection: string, model: string, prompt = 'Um gato laranja') {
  await click('New image')
  await pick('Connection', connection)
  await pick('Model', model)
  await type('textarea', prompt)
}

test('an app without direct offers keeps the OpenAI flow and shows no other provider', async () => {
  await show()
  delete api.imageStudioDirectList
  delete api.imageStudioDirectPrepare
  queryClient.clear()
  await act(async () => root.unmount())
  root = createRoot(host as unknown as HTMLElement)
  await act(async () => root.render(<ChatImageStudio scope={scope} onClose={() => {}} />))
  await settle()
  await click('New image')
  assert.deepEqual(options('Connection'), ['OpenAI'])
  assert.doesNotMatch(text(), /Gemini|Grok|Meta/)
})

test('an empty direct list shows no provider and keeps the OpenAI hint', async () => {
  catalog = catalogWith(false)
  offers = async () => []
  await show()
  assert.equal(calls.direct, 1)
  assert.match(text(), /Connect an OpenAI API account/)
  assert.doesNotMatch(text(), /Gemini|Grok|Meta/)
  assert.equal(button('New image')?.disabled, true)
})

test('a direct offer sends only the draft and confirms payer and price before running', async () => {
  catalog = catalogWith(false)
  await show()
  await fill('conn-gemini', 'gemini-3-pro-image')
  assert.deepEqual(options('Connection'), ['Gemini do estúdio', 'Grok pessoal'])
  await click('Review cost')
  assert.deepEqual(calls.directPrepare, [
    { providerId: 'conn-gemini', model: 'gemini-3-pro-image', prompt: 'Um gato laranja' },
  ])
  assert.deepEqual(calls.prepare, [])
  assert.deepEqual(calls.run, [])
  assert.match(text(), /Paid by\s*Conta Google da agência/)
  assert.match(text(), /Price\s*\$0\.039/)
  assert.match(text(), /Sent to Google Gemini: your text\./)
  assert.doesNotMatch(text(), /estimated ceiling/)
  await click('Accept the charge and send')
  assert.deepEqual(calls.run, ['direct-approval'])
  assert.deepEqual(calls.cancel, [])
})

test('a conservative Gemini quote is shown as an estimated ceiling', async () => {
  directPrepared = async (draft) => {
    const prepared = quote(draft)

    return { ...prepared, quote: { ...prepared.quote, basis: 'conservative' } }
  }
  await show()
  await fill('conn-gemini', 'gemini-3-pro-image')
  await click('Review cost')
  assert.match(text(), /Up to\s*\$0\.039/)
  assert.match(text(), /estimated ceiling, not the expected price/)
})

test('Grok quality defaults to low and a different quality needs matching consent', async () => {
  offers = async () =>
    offerList.map((item) =>
      item.provider === 'grok' ? { ...item, qualities: ['low', 'medium'] } : item,
    )
  directPrepared = async (draft) => {
    const prepared = quote(draft, { qualities: ['low', 'medium'] })
    const quality = draft.quality === 'medium' ? 'medium' : 'low'

    return { ...prepared, quote: { ...prepared.quote, quality, usdMicros: 60_000 } }
  }
  await show()
  await fill('conn-grok', 'grok-imagine-2')
  const qualityField = [...body.querySelectorAll('label')].find(
    (item) => item.textContent === 'Quality',
  )

  assert.ok(qualityField)
  const select = dom.document.getElementById(qualityField.htmlFor)

  assert.ok(select instanceof dom.HTMLSelectElement)
  assert.equal(select.value, 'low')
  await pick('Quality', 'medium')
  await pick('Connection', 'conn-gemini')
  assert.doesNotMatch(text(), /Medium quality/)
  await pick('Connection', 'conn-grok')
  await pick('Model', 'grok-imagine-2')
  const resetLabel = [...body.querySelectorAll('label')].find(
    (item) => item.textContent === 'Quality',
  )

  assert.ok(resetLabel)
  const resetSelect = dom.document.getElementById(resetLabel.htmlFor)

  assert.ok(resetSelect instanceof dom.HTMLSelectElement)
  assert.equal(resetSelect.value, 'low')
  await pick('Quality', 'medium')
  await click('Review cost')
  assert.equal(calls.directPrepare[0]?.quality, 'medium')
  assert.match(text(), /Quality\s*Medium quality/)
  assert.match(text(), /Published price\s*\$0\.06/)
  assert.deepEqual(calls.run, [])
  await click('Accept the charge and send')
  assert.deepEqual(calls.run, ['direct-approval'])
})

test('a chosen direct offer never falls back to OpenAI', async () => {
  directPrepared = async () => ({ ok: false, reason: 'unavailable' })
  await show()
  await fill('conn-grok', 'grok-imagine-2')
  await click('Review cost')
  assert.equal(calls.directPrepare.length, 1)
  assert.deepEqual(calls.prepare, [])
  assert.deepEqual(errors, ['The connection changed. Choose it again.'])
  assert.ok(button('Review cost'))
  offers = async () => offerList.filter((item) => item.provider !== 'grok')
  await act(async () => queryClient.invalidateQueries())
  await settle()
  assert.equal(button('Review cost')?.disabled, true, 'nothing is sent once the offer is gone')
})

test('a quote for another model is dropped and cancelled', async () => {
  directPrepared = async (draft) => quote(draft, { model: 'gemini-other' })
  await show()
  await fill('conn-gemini', 'gemini-3-pro-image')
  await click('Review cost')
  assert.deepEqual(calls.cancel, ['direct-approval'])
  assert.doesNotMatch(text(), /Paid by/)
  assert.deepEqual(errors, ['The connection changed. Choose it again.'])
})

test('direct failures name their provider, not OpenAI', async () => {
  ran = async () => ({ ok: false, reason: 'rate_limit' })
  await show()
  await fill('conn-grok', 'grok-imagine-2')
  await click('Review cost')
  await click('Accept the charge and send')
  assert.deepEqual(errors, ['Grok is receiving too many requests. Try again in a moment.'])
})

test('editing offers only connections that can edit, and the image shows where it came from', async () => {
  catalog = catalogWith(false, [
    {
      id: 'img-1',
      createdAt: Date.UTC(2026, 11, 20, 12),
      origin: { provider: 'gemini', model: 'gemini-3-pro-image', operation: 'create' },
    },
  ])
  await show()
  const open = body.querySelector('li button')

  assert.ok(open instanceof dom.HTMLButtonElement)
  await act(async () => open.click())
  await settle()
  assert.match(text(), /Made with Google Gemini · gemini-3-pro-image/)
  await click('Edit this image')
  assert.deepEqual(options('Connection'), ['Gemini do estúdio'])
  await pick('Model', 'gemini-3-pro-image')
  await type('textarea', 'Fundo azul')
  await click('Review cost')
  assert.deepEqual(calls.directPrepare, [
    {
      providerId: 'conn-gemini',
      model: 'gemini-3-pro-image',
      prompt: 'Fundo azul',
      sourceId: 'img-1',
    },
  ])
  assert.match(text(), /Sent to Google Gemini: your text and only the chosen image\./)
})

test('Meta Image 2 connects only after confirming the own paying key, then reloads offers', async () => {
  metaState = { status: 'missing', revision: 'rev-1' }
  await show()
  assert.match(text(), /Meta Image 2 is not connected\./)
  const before = calls.direct

  await click('Connect Meta Image 2')
  await type('input[type="password"]', 'meta-fake-key')
  await type('input[maxlength="80"]', 'Conta Meta do estúdio')
  assert.equal(button('Connect')?.disabled, true, 'needs the confirmation')
  const box = body.querySelector('input[type="checkbox"]')

  assert.ok(box instanceof dom.HTMLInputElement)
  await act(async () => box.click())
  await click('Connect')
  assert.deepEqual(calls.connect, [
    {
      revision: 'rev-1',
      apiKey: 'meta-fake-key',
      payerLabel: 'Conta Meta do estúdio',
      confirmedOwnAccount: true,
    },
  ])
  assert.ok(calls.direct > before, 'offers are read again')
  assert.match(text(), /Meta Image 2 connected · paid by Conta Meta do estúdio/)
  assert.doesNotMatch(text(), /meta-fake-key/)
})

test('a refused Meta key stays on the form and says why', async () => {
  metaState = { status: 'missing', revision: 'rev-1' }
  connected = { status: 'invalid' }
  await show()
  await click('Connect Meta Image 2')
  await type('input[type="password"]', 'meta-fake-key')
  await type('input[maxlength="80"]', 'Conta Meta')
  const box = body.querySelector('input[type="checkbox"]')

  assert.ok(box instanceof dom.HTMLInputElement)
  await act(async () => box.click())
  await click('Connect')
  assert.match(text(), /Meta refused this key\. Check it and try again\./)
  assert.equal(calls.connect[0]?.revision, 'rev-1')
  assert.doesNotMatch(text(), /meta-fake-key/)
})

test('removing Meta Image 2 sends its revision and reloads offers', async () => {
  metaState = { status: 'ready', revision: 'rev-2', payerLabel: 'Conta Meta do estúdio' }
  await show()
  const before = calls.direct

  await click('Remove')
  const confirm = body.querySelector('button[data-confirm]')

  assert.ok(confirm instanceof dom.HTMLButtonElement)
  await act(async () => confirm.click())
  await settle()
  assert.deepEqual(calls.revoke, [{ revision: 'rev-2' }])
  assert.ok(calls.direct > before)
  assert.match(text(), /Meta Image 2 is not connected\./)
})

test('an app without the Meta connection shows nothing about it', async () => {
  await show()
  assert.doesNotMatch(text(), /Meta Image 2/)
})

test('a Meta state without a revision cannot be connected or removed', async () => {
  metaState = { status: 'ready', payerLabel: 'Conta Meta' }
  await show()
  assert.doesNotMatch(text(), /Meta Image 2/)
  assert.equal(button('Remove'), undefined)
})
