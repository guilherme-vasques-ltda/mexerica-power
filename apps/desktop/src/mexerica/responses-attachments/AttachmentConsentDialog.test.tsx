import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useEffect } from 'react'

import type { ConsentContext } from './consent-flow'
import type { PrepareRequest } from './contract'
import type { ConsentOutcome } from './useResponsesAttachmentsConsent'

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

const errors: string[][] = []

mock.module('../../components/ui/toast', () => ({
  toast: { error: (...args: string[]) => errors.push(args), apiError: () => undefined },
}))

const { createRoot } = await import('react-dom/client')
const { useResponsesAttachmentsConsent } = await import('./useResponsesAttachmentsConsent')
const { AttachmentCoverage } = await import('./AttachmentCoverage')
const body = dom.document.body
const container = dom.document.createElement('div')
let root: ReturnType<typeof createRoot>

body.append(container)

const context: ConsentContext = {
  instanceId: 'i',
  teamId: 't',
  conversationId: 'c',
  model: 'gpt-6.3-astra',
  modelLabel: 'GPT-6.3 Astra',
  provider: 'OpenAI',
}
const prepared: PrepareRequest[] = []
let refuse: string | null = null

function hostApi(
  capability: unknown = { version: 1, limits: { count: 4, bytes: 25_000_000, audioMs: 1_200_000 } },
) {
  Object.assign(dom, {
    api: {
      mexericaResponsesAttachmentsCapability: async () => capability,
      mexericaInspectResponsesAttachments: async (paths: string[]) =>
        paths.map((path) =>
          path.endsWith('.pdf')
            ? {
                ok: true,
                id: 'p',
                version: 'v1',
                name: 'contrato-exemplo.pdf',
                size: 1_800_000,
                kind: 'pdf',
                pageCount: 12,
              }
            : {
                ok: true,
                id: 'w',
                version: 'v1',
                name: 'reuniao-exemplo.wav',
                size: 30_000_000,
                kind: 'audio',
                durationMs: 2_700_000,
              },
        ),
      mexericaPrepareResponsesAttachments: async (request: PrepareRequest) => {
        prepared.push(request)
        if (refuse) throw Object.assign(new Error('x'), { code: refuse })

        return { receipt: 'rcpt', expiresAt: 0 }
      },
    },
  })
}

const handle: { request?: (paths: string[], ctx: ConsentContext) => Promise<ConsentOutcome> } = {}

function Harness() {
  const consent = useResponsesAttachmentsConsent()

  useEffect(() => {
    handle.request = (paths, ctx) => consent.request(paths, ctx, 'Question')
  })

  return consent.dialog
}

async function mount() {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<Harness />))
}

async function ask(paths: string[]) {
  let outcome: Promise<ConsentOutcome> | undefined

  await act(async () => {
    outcome = handle.request!(paths, context)
    await new Promise((r) => setTimeout(r, 0))
  })

  return { outcome: outcome! }
}

const button = (label: string) =>
  [...body.querySelectorAll('button')].find((b) => b.textContent === label)

async function click(label: string) {
  const item = button(label)

  assert.ok(item, `Missing ${label}`)
  await act(async () => item.click())
}

async function type(label: string, value: string) {
  const field = body.querySelector(`input[aria-label="${label}"]`) as unknown as HTMLInputElement

  assert.ok(field, `Missing ${label}`)
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!

    setter.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

afterEach(async () => {
  await act(async () => root.unmount())
  prepared.length = 0
  errors.length = 0
  refuse = null
})

test('without the host capability the send keeps the old flow and nothing opens', async () => {
  hostApi(null)
  await mount()
  assert.deepEqual(await (await ask(['/x/contrato.pdf'])).outcome, { kind: 'legacy' })
  assert.equal(body.textContent?.includes('Send attachments'), false)
  Object.assign(dom, { api: {} })
  assert.deepEqual(await (await ask(['/x/contrato.pdf'])).outcome, { kind: 'legacy' })
})

test('the person sees provider, model, charge and partial reading before confirming', async () => {
  hostApi()
  await mount()
  const { outcome } = await ask(['/x/contrato.pdf', '/x/reuniao.wav'])

  const text = body.textContent ?? ''

  assert.match(text, /Send attachments to OpenAI\?/)
  assert.match(text, /GPT-6\.3 Astra/)
  assert.match(text, /may charge your account/)
  assert.match(text, /whole PDF and only the clips you choose/)
  assert.match(text, /contrato-exemplo\.pdf/)
  assert.match(text, /Up to 20 minutes per clip/)
  assert.equal(prepared.length, 0)
  await click('Cancel')
  assert.deepEqual(await outcome, { kind: 'cancelled' })
  assert.equal(prepared.length, 0)
})

test('a PDF goes whole, a clip is checked, then only the one-time receipt comes back', async () => {
  hostApi()
  await mount()
  const { outcome } = await ask(['/x/contrato.pdf', '/x/reuniao.wav'])

  assert.match(body.textContent ?? '', /The whole file goes\. Pages: 12\./)
  assert.equal(body.querySelector('input[aria-label="First page"]'), null)
  await type('Start', '10:00')
  await type('End', '35:00')
  assert.match(body.textContent ?? '', /Choose up to 20 minutes/)
  assert.equal(button('Send attachments')?.disabled, true)
  await type('End', '25:00')
  assert.equal(button('Send attachments')?.disabled, false)
  await click('Send attachments')
  const result = await outcome

  assert.equal(result.kind, 'approved')
  assert.deepEqual(
    result.kind === 'approved' && { ...result.meta, turnId: typeof result.meta.turnId },
    { version: 1, receipt: 'rcpt', turnId: 'string' },
  )
  assert.deepEqual(prepared[0]?.selections, [
    { id: 'p', version: 'v1', range: { kind: 'pdf', firstPage: 1, lastPage: 12, pageCount: 12 } },
    {
      id: 'w',
      version: 'v1',
      range: { kind: 'audio', startMs: 600_000, endMs: 1_500_000, durationMs: 2_700_000 },
    },
  ])
})

test('a refusal stays in the dialog with a plain message; sending without reading is legacy', async () => {
  hostApi()
  refuse = 'consent_required'
  await mount()
  const { outcome } = await ask(['/x/contrato.pdf'])

  await click('Send attachments')
  assert.deepEqual(errors, [
    ['Could not prepare the attachments', 'The confirmation expired. Send again to confirm.'],
  ])
  await click('Send without reading')
  assert.deepEqual(await outcome, { kind: 'legacy' })
})

test('another file in the same send blocks reading, so nothing is dropped in silence', async () => {
  hostApi()
  prepared.length = 0
  await mount()
  const { outcome } = await ask(['/x/contrato.pdf', '/x/planilha.xlsx'])

  assert.match(body.textContent ?? '', /planilha\.xlsx/)
  assert.match(body.textContent ?? '', /Only PDF and mono 16-bit WAV files can be read\./)
  assert.match(body.textContent ?? '', /Remove the files that cannot be read/)
  assert.equal(button('Send attachments')?.disabled, true)
  await click('Send without reading')
  assert.deepEqual(await outcome, { kind: 'legacy' })
  assert.equal(prepared.length, 0)
})

test('coverage shows what was sent and the cited parts as unchecked text', async () => {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <AttachmentCoverage
        names={{ p: 'contrato-exemplo.pdf' }}
        coverage={[
          {
            id: 'p',
            submitted: { kind: 'pdf', firstPage: 1, lastPage: 12, pageCount: 12 },
            status: 'unknown',
            evidence: [{ kind: 'pdf', page: 4, excerpt: 'Prazo de 30 dias.' }],
          },
        ]}
      />,
    ),
  )
  const text = body.textContent ?? ''

  assert.match(text, /Pages 1–12 of 12/)
  assert.match(text, /no confirmation that the AI read all of it/)
  assert.match(text, /Page 4/)
  assert.match(text, /Prazo de 30 dias\./)
})
