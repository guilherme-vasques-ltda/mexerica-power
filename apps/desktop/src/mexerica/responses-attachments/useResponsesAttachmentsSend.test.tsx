import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useEffect } from 'react'

import type { ComposerSend } from '../../components/agent/panel/composerMentionChips'
import type { ResponsesAttachmentsTarget } from './useResponsesAttachmentsSend'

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

const errors: unknown[][] = []

mock.module('../../components/ui/toast', () => ({
  toast: { error: (...args: unknown[]) => errors.push(args), apiError: () => undefined },
}))

const { createRoot } = await import('react-dom/client')
const { useResponsesAttachmentsSend } = await import('./useResponsesAttachmentsSend')
const { takeResponsesAttachments } = await import('./handoff.ts')
const body = dom.document.body
const container = dom.document.createElement('div')
const root = createRoot(container as unknown as HTMLElement)

body.append(container)

const INSTANCE = 'engine-0b6f3f9e-2c1d-4e5a-9b7c-1a2b3c4d5e6f'
const hostCalls: { capability: unknown[][]; prepare: unknown[] } = { capability: [], prepare: [] }
const target: ResponsesAttachmentsTarget = {
  sessionId: 'conv-1',
  teamId: 'team-1',
  runtimeId: `local_owner_mac_mexerica-engine_${INSTANCE}`,
  options: [
    {
      id: 'model',
      name: 'Model',
      kind: 'model',
      currentValue: 'gpt-6.3-astra',
      options: [{ value: 'gpt-6.3-astra', name: 'GPT-6.3 Astra' }],
    },
  ],
}
const handle: { wrap?: (send: ComposerSend) => ComposerSend } = {}

function Harness({ to }: { to: ResponsesAttachmentsTarget }) {
  const attachments = useResponsesAttachmentsSend(to)

  useEffect(() => {
    handle.wrap = attachments.wrapSend
  })

  return attachments.ui
}

async function mount(to = target) {
  await act(async () => root.render(<Harness to={to} />))
}

function hostApi(allowInspection = true) {
  Object.assign(dom, {
    api: {
      mexericaResponsesAttachmentsCapability: async (...args: unknown[]) => {
        hostCalls.capability.push(args)

        return { version: 1, limits: { count: 4, bytes: 25_000_000, audioMs: 1_200_000 } }
      },
      mexericaInspectResponsesAttachments: async () =>
        allowInspection
          ? [
              {
                ok: true,
                id: 'p',
                version: 'v1',
                name: 'contrato-exemplo.pdf',
                size: 1_000,
                kind: 'pdf',
                pageCount: 3,
              },
            ]
          : null,
      mexericaPrepareResponsesAttachments: async (request: unknown) => {
        hostCalls.prepare.push(request)

        return { receipt: 'rcpt', expiresAt: 0 }
      },
    },
  })
}

afterEach(() => {
  Object.assign(dom, { api: {} })
  hostCalls.capability = []
  hostCalls.prepare = []
})

test('an old host sends in the same call, with the same arguments and result', async () => {
  Object.assign(dom, { api: {} })
  await mount()
  const calls: unknown[][] = []
  const send: ComposerSend = (...args) => {
    calls.push(args)

    return true
  }
  const result = handle.wrap!(send)('oi', ['/x/contrato.pdf'], undefined, { mode: 'queue' })

  assert.equal(result, true)
  assert.deepEqual(calls, [['oi', ['/x/contrato.pdf'], undefined, { mode: 'queue' }]])
})

test('a video where the chat cannot take it is refused before any review or consent', async () => {
  hostApi()
  await mount({ ...target, videoDestination: 'blocked' })
  errors.length = 0
  const result = handle.wrap!(() => assert.fail('the message was sent'))('oi', ['/x/tela.mp4'])

  assert.equal(result, false)
  assert.deepEqual(errors, [
    ['Video attachments are not available here.', 'Remove the video to send your message.'],
  ])
  assert.deepEqual(hostCalls, { capability: [], prepare: [] })
  assert.equal(body.querySelector('[role="dialog"]'), null)
  assert.equal(handle.wrap!(() => true)('oi', []), true)
})

test('a video to an Agent on Pi is sent in the same call, in a chat, a topic or a first message', async () => {
  hostApi()
  const pi = { ...target, runtimeId: 'local_owner_mac_pi', provider: 'pi' }

  for (const to of [
    { ...pi, videoDestination: { channelId: 'channel-1' } },
    { ...pi, videoDestination: 'topic' as const },
    { provider: 'pi', videoDestination: 'blocked' as const },
  ]) {
    await mount(to)
    errors.length = 0
    const calls: unknown[][] = []
    const result = handle.wrap!((...args) => {
      calls.push(args)

      return true
    })('oi', ['/x/tela.mp4'])

    assert.equal(result, true)
    assert.deepEqual(calls, [['oi', ['/x/tela.mp4'], undefined, undefined]])
    assert.deepEqual(errors, [])
  }
  assert.deepEqual(hostCalls, { capability: [], prepare: [] })
  await mount({ ...pi, provider: 'codex', videoDestination: 'blocked' })
  assert.equal(handle.wrap!(() => assert.fail('sent'))('oi', ['/x/tela.mp4']), false)
})

test('a PDF or WAV in a private Bot topic is refused before any consent, and text still goes', async () => {
  hostApi()
  await mount({ ...target, videoDestination: 'topic' })
  for (const path of ['/x/contrato.pdf', '/x/reuniao.wav']) {
    errors.length = 0
    hostCalls.capability = []
    await act(async () => {
      const result = await handle.wrap!(() => assert.fail('the message was sent'))('oi', [path])

      assert.equal(result, false)
    })
    assert.deepEqual(errors, [
      [
        'PDFs and recordings are not available in this topic.',
        'Remove the file to send your message.',
      ],
    ])
    assert.equal(hostCalls.capability.length, 1)
    assert.deepEqual(hostCalls.prepare, [])
    assert.equal(body.querySelector('[role="dialog"]'), null)
  }
  errors.length = 0
  assert.equal(
    handle.wrap!(() => assert.fail('the message was sent'))('oi', ['/x/tela.mp4']),
    false,
  )
  assert.equal(errors[0]?.[0], 'Video attachments are not available here.')
  assert.equal(handle.wrap!(() => true)('oi', ['/x/nota.txt']), true)
  assert.equal(handle.wrap!(() => true)('oi', []), true)
})

test('a new conversation or a send without PDF or WAV never asks', async () => {
  hostApi()
  await mount({ ...target, sessionId: undefined })
  assert.equal(handle.wrap!(() => true)('oi', ['/x/contrato.pdf']), true)
  await mount()
  assert.equal(handle.wrap!(() => true)('oi', ['/x/nota.txt']), true)
})

test('a runtime that is not a local engine never asks and never reaches the host', async () => {
  hostApi()
  for (const runtimeId of [INSTANCE, 'local_owner_mac_claude-code', 'inst-1']) {
    await mount({ ...target, runtimeId })
    assert.equal(handle.wrap!(() => true)('oi', ['/x/contrato.pdf']), true)
  }
  assert.deepEqual(hostCalls.capability, [])
})

test('after the confirmation only the turn being sent takes the receipt', async () => {
  hostApi()
  await mount()
  let taken: unknown
  let mode: unknown
  const send: ComposerSend = (_text, paths, _people, options) => {
    taken = takeResponsesAttachments('conv-1', paths)
    mode = options?.mode

    return true
  }
  let pending: boolean | Promise<boolean> = false

  await act(async () => {
    pending = handle.wrap!(send)('oi', ['/x/contrato.pdf'], undefined, { mode: 'steer' })
    await new Promise((r) => setTimeout(r, 0))
  })
  assert.match(body.textContent ?? '', /The whole file goes\. Pages: 3\./)
  assert.match(body.textContent ?? '', /GPT-6\.3 Astra/)
  const confirm = [...body.querySelectorAll('button')].find(
    (b) => b.textContent === 'Send attachments',
  )

  await act(async () => confirm!.click())
  assert.equal(await pending, true)
  const meta = (taken as { responsesAttachments?: { receipt: string } }).responsesAttachments

  assert.equal(meta?.receipt, 'rcpt')
  // The host gets the engine profile id and the model the runtime reports, never the runtime id.
  assert.deepEqual(hostCalls.capability, [
    [INSTANCE, 'gpt-6.3-astra', { teamId: 'team-1', chatId: 'conv-1' }],
  ])
  assert.equal(hostCalls.prepare.length, 1)
  assert.equal((hostCalls.prepare[0] as { instanceId: string }).instanceId, INSTANCE)
  assert.equal((hostCalls.prepare[0] as { model: string }).model, 'gpt-6.3-astra')
  assert.equal((hostCalls.prepare[0] as { prompt: string }).prompt, 'oi')
  // A steer would upload the files the old way, so the approved send always queues.
  assert.equal(mode, 'queue')
  assert.deepEqual(takeResponsesAttachments('conv-1', ['/x/contrato.pdf']), {})
})

test('refusing the native file check leaves the draft and never calls send', async () => {
  hostApi(false)
  await mount()
  await act(async () => {
    const refused = await handle.wrap!(() => assert.fail('send or fallback ran'))('oi', [
      '/x/contrato.pdf',
    ])

    assert.equal(refused, false)
  })
  assert.deepEqual(hostCalls.prepare, [])
})
