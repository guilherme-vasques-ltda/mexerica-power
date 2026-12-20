import assert from 'node:assert/strict'
import test from 'node:test'

import { ResponsesAttachmentHost, responsesAttachmentMeta } from './responses-attachment-host.ts'
import { setup } from './test-host.ts'

import type { AttachmentSource } from './responses-attachments.ts'
import type { TestContext } from 'node:test'

const { prompt, startSession } = await import('./chat-session.ts')

const connection = {
  protocol: 'openai-chat',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-6.3-astra',
} as const
const range = { kind: 'pdf', firstPage: 2, lastPage: 2, pageCount: 4 } as const
const selection = { id: 'file', version: 'version', range }
const request = {
  teamId: 'team',
  conversationId: 'chat',
  turnId: 'turn-1',
  model: connection.model,
  selections: [selection],
}
const bytes = Buffer.from('%PDF-1.7\n%%EOF')
const resolve = async (): Promise<AttachmentSource> => ({
  version: selection.version,
  range,
  size: bytes.length,
  check: () => {},
  open: () =>
    new ReadableStream({
      start(stream) {
        stream.enqueue(bytes)
        stream.close()
      },
    }),
})

async function fixture(t: TestContext, attachments?: ResponsesAttachmentHost) {
  const { host, id } = setup(t, { responsesAttachments: attachments })

  await host.connect(id, connection, 'sk-not-a-real-key')

  return {
    stage: () => host.attachmentIngress.stage(id, request),
    capability: () => host.attachmentIngress.capability(id, connection.model),
    async send(meta: unknown, chat = 'chat', notify = (_method: string, _params: unknown) => {}) {
      return prompt({
        host,
        instanceId: id,
        runtime: await host.runtime(id),
        session: startSession('acp-session', JSON.stringify(['team', chat])),
        requestId: 1,
        params: {
          prompt: [{ type: 'text', text: 'Check page' }],
          _meta: {
            [responsesAttachmentMeta]: meta,
            'dev.openab/sessionMeta': {
              'dev.openab/credentials': { NUPHOS_TOKEN: 'fake-chat-session' },
              'ai.nuphos/session': { env: { NUPHOS_TEAM_ID: 'team', NUPHOS_SESSION_ID: chat } },
            },
          },
        },
        notify,
      })
    },
  }
}

test('the real ACP prompt sends scoped media through the E worker bridge only once', async (t) => {
  let calls = 0
  let counts = 0

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === 'https://api.openai.com/v1/responses/input_tokens') {
      counts++
      assert.doesNotMatch(String(init.body), /input_file|input_audio|base64|prompt_cache_options/u)

      return Response.json({ object: 'response.input_tokens', input_tokens: 4 })
    }
    calls++
    const media = JSON.parse(String(init.body))

    assert.equal(url, 'https://api.openai.com/v1/responses')
    assert.equal(media.store, false)
    assert.doesNotMatch(
      String(init.body),
      /receipt|version-1|previous_response_id|context_management/u,
    )
    if (calls === 1) {
      assert.deepEqual(media.prompt_cache_options, { mode: 'explicit' })
      assert.ok(media.input[0].content.some((item: { type: string }) => item.type === 'input_file'))

      return Response.json({ continue: true })
    }

    assert.doesNotMatch(String(init.body), /input_file|input_audio|base64/u)

    return Response.json({
      history: [{ role: 'assistant', content: [{ type: 'text', text: '“Answer” [1, p. 1]' }] }],
    })
  })
  const attachments = new ResponsesAttachmentHost(resolve)
  const current = await fixture(t, attachments)

  assert.equal((await current.capability())?.version, 1)
  const { receipt } = await current.stage()
  const intent = { version: 1, receipt, turnId: request.turnId }
  const usage: unknown[] = []

  await assert.rejects(current.send(intent, 'other-chat'))
  await assert.rejects(current.send({ ...intent, turnId: 'wrong-turn' }))
  assert.equal(calls, 0)
  const result = await current.send(intent, 'chat', (_method, params) => {
    const { update } = params as { update?: { sessionUpdate: string; usage?: unknown } }

    if (update?.sessionUpdate === 'turn_usage') usage.push(update.usage)
  })

  assert.deepEqual(result, {
    stopReason: 'end_turn',
    _meta: {
      [responsesAttachmentMeta]: {
        version: 1,
        coverage: [
          {
            id: selection.id,
            submitted: range,
            status: 'partial',
            evidence: [{ kind: 'pdf', page: 2, excerpt: 'Answer' }],
          },
        ],
      },
    },
  })
  assert.deepEqual(usage, [{ inputTokens: 4, outputTokens: 3, totalTokens: 7 }])
  await assert.rejects(current.send(intent))
  assert.equal(counts, 1)
  assert.equal(calls, 2)
})

test('the host refuses expired consent before opening an attachment', async (t) => {
  let now = 1000

  t.mock.method(Date, 'now', () => now)
  const current = await fixture(
    t,
    new ResponsesAttachmentHost(async () => {
      assert.fail('expired asset was opened')
    }),
  )
  const { receipt } = await current.stage()

  now += 300_000
  await assert.rejects(current.send({ version: 1, receipt, turnId: request.turnId }))
})

test('without the E adapter the host does not advertise or silently downgrade attachments', async (t) => {
  const current = await fixture(t)

  assert.equal(await current.capability(), null)
  await assert.rejects(current.stage())
  await assert.rejects(current.send({ version: 1, receipt: 'unknown', turnId: request.turnId }))
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.doesNotMatch(String(init.body), /input_file|input_audio/u)

    return Response.json({})
  })
  assert.deepEqual(await current.send(undefined), { stopReason: 'end_turn' })
})

test('the host refuses to put attachment parts in local conversation history', async (t) => {
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const media = JSON.parse(String(init.body))

    return Response.json({ history: media.input })
  })
  const attachments = new ResponsesAttachmentHost(resolve)
  const current = await fixture(t, attachments)
  const { receipt } = await current.stage()

  await assert.rejects(current.send({ version: 1, receipt, turnId: request.turnId }))
})
