import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { ResponsesAttachmentHost, responsesAttachmentMeta } from './responses-attachment-host.ts'
import { setup } from './test-host.ts'

const { prompt, startSession } = await import('./chat-session.ts')
const connection = {
  protocol: 'openai-chat',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-6.3-astra',
} as const

test('video reaches the scoped worker once as timestamped frames, not as the original or a replay', async (t) => {
  const original = Buffer.from('1a45dfa3874282847765626d', 'hex')
  const range = {
    kind: 'video',
    mime: 'video/webm',
    size: original.length,
    durationMs: 3000,
  } as const
  const selection = { id: randomUUID(), version: randomUUID(), range }
  const turnId = randomUUID()
  const ask = 'Check page'
  const saved: unknown[] = []
  const posts: string[] = []
  const actualTimes = [500, 1500, 2500]
  const requests: string[] = []

  t.mock.module('../../../mexerica/video-attachments/decode-window.ts', {
    namedExports: {
      decodeSelectedVideo: async (_source: unknown, mode: string) => {
        assert.equal(mode, 'frames')

        return {
          durationMs: 3000,
          frames: actualTimes.map((atMs) => ({ atMs, bytes: Buffer.from('fixture frame') })),
        }
      },
    },
  })
  t.mock.module('../../../mexerica/video-attachments/archive-electron.ts', {
    namedExports: {
      selectedVideoArchive: () => ({
        save: async (scope: unknown, clip: { bytes: Buffer }, check: () => void, ref: string) => {
          check()
          saved.push([scope, Buffer.from(clip.bytes), ref])
        },
      }),
    },
  })
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(url)
    if (url.endsWith('/input_tokens'))
      return Response.json({ object: 'response.input_tokens', input_tokens: 4 })
    assert.equal(url, 'https://api.openai.com/v1/responses')
    posts.push(String(init.body))
    if (posts.length === 1) return Response.json({ continue: true })

    return Response.json({
      history: [{ role: 'assistant', content: [{ type: 'text', text: 'Synthetic.' }] }],
    })
  })
  const transport = new ResponsesAttachmentHost()
  const { host, id } = setup(t, { responsesAttachments: transport })

  await host.connect(id, connection, 'sk-not-a-real-key')
  const session = startSession('local-session', JSON.stringify(['team', 'chat']))
  const scope = {
    instanceId: id,
    team: 'team',
    chat: 'chat',
    conversation: session.id,
    sessionEpoch: session.epoch,
  }
  const request = {
    teamId: 'team',
    conversationId: 'chat',
    turnId,
    model: connection.model,
    prompt: ask,
    selections: [selection],
    videoVersion: 1 as const,
  }
  const stage = () =>
    host.attachmentIngress.stage(
      id,
      request,
      async ({ video }) => {
        assert.deepEqual(video?.[selection.id], {
          mode: 'frames',
          durationMs: 3000,
          atMs: actualTimes,
        })

        return async () => ({
          name: 'fixture.webm',
          size: original.length,
          version: selection.version,
          range,
          check: () => {},
          open: () =>
            new ReadableStream({
              start(stream) {
                stream.enqueue(original)
                stream.close()
              },
            }),
        })
      },
      scope,
    )
  let token = 'fake-chat-session'
  const send = async (meta?: unknown, text = ask) =>
    prompt({
      host,
      instanceId: id,
      runtime: await host.runtime(id),
      session,
      requestId: 1,
      params: {
        prompt: [{ type: 'text', text }],
        _meta: {
          ...(meta ? { [responsesAttachmentMeta]: meta } : {}),
          'dev.openab/sessionMeta': {
            'dev.openab/credentials': { NUPHOS_TOKEN: token },
            'ai.nuphos/session': { env: { NUPHOS_TEAM_ID: 'team', NUPHOS_SESSION_ID: 'chat' } },
          },
        },
      },
      notify: () => {},
    })

  await send(undefined, 'Prior conversation context')
  await assert.rejects(
    host.attachmentIngress.stage(id, request, async () => null, scope),
    { code: 'consent_required' },
  )
  const { receipt } = await stage()
  const intent = { version: 1, receipt, turnId }

  await assert.rejects(send({ ...intent, turnId: randomUUID() }))
  assert.equal(posts.length, 0)
  const before = requests.length

  token = `header.${Buffer.from(JSON.stringify({ aud: 'mexerica-engine', engine: { publicSearch: true, turn: turnId } })).toString('base64url')}.fixture`
  await assert.rejects(send(intent))
  assert.equal(posts.length, 0)
  assert.equal(saved.length, 0)
  assert.equal(requests.length, before)
  token = 'fake-chat-session'
  const reply = await send(intent)

  assert.deepEqual(reply, {
    stopReason: 'end_turn',
    _meta: {
      [responsesAttachmentMeta]: {
        version: 1,
        coverage: [
          {
            id: selection.id,
            status: 'partial',
            video: { mode: 'frames', durationMs: 3000, atMs: actualTimes },
          },
        ],
      },
    },
  })
  assert.equal(saved.length, 1)
  assert.deepEqual((saved[0] as unknown[]).slice(1), [original, turnId])
  assert.equal(posts.length, 2)
  assert.equal(posts[0].match(/input_image/gu)?.length, 3)
  assert.match(posts[0], /Frame at 00:01\.500/u)
  assert.match(posts[0], /Prior conversation context/u)
  assert.doesNotMatch(posts[0], /video\/webm|input_video|fixture\.webm/u)
  assert.doesNotMatch(posts[1], /input_image|base64/u)
  await assert.rejects(send(intent))
  assert.equal(posts.length, 2)
})
