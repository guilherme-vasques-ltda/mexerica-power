import assert from 'node:assert/strict'
import { test } from 'node:test'

import { offerFor, prepareConsent } from './consent-flow.ts'
import { parseCoverage, parseVideoCoverage } from './coverage.ts'
import { armResponsesAttachments, receiptTurn, takeChannelVideo } from './handoff.ts'

const context = {
  instanceId: 'instance',
  conversationId: 'conversation',
  teamId: 'team',
  model: 'example',
  modelLabel: 'Example',
  provider: 'OpenAI',
}
const path = '/example/video.webm'
const id = '12345678-1234-1234-1234-123456789abc'
const clip = {
  id,
  version: '1',
  name: 'video.webm',
  mime: 'video/webm',
  kind: 'video',
  durationMs: 3000,
  size: 940,
}

test('a legacy or disabled server never triggers video inspection or upload', async () => {
  assert.equal(await offerFor([path], context, {}), 'video_unavailable')
  assert.equal(
    await offerFor([path], context, {
      mexericaVideoAttachmentCapability: async () => null,
      mexericaInspectResponsesAttachments: async () => assert.fail('must not inspect'),
      mexericaPrepareResponsesAttachments: async () => assert.fail('must not prepare'),
    }),
    'video_unavailable',
  )
  assert.equal(receiptTurn(context.conversationId, [path]).blocked, true)
})

test('a video for an Agent on Pi goes like any other file, and no other AI gets that pass', () => {
  const sent = receiptTurn(context.conversationId, [path], 'pi')

  assert.equal(sent.blocked, undefined)
  assert.deepEqual(sent.sentPaths, [path])
  for (const provider of ['codex', 'claude-code', 'opencode', 'mexerica-engine', null, undefined])
    assert.equal(receiptTurn(context.conversationId, [path], provider).blocked, true)
})

test('the renderer shows actual adaptation and reuses a single receipt with no file paths', async () => {
  const offer = await offerFor([path], context, {
    mexericaVideoAttachmentCapability: async () => ({
      version: 1,
      via: 'responses',
      inputs: ['image'],
      transport: { image: true },
    }),
    mexericaInspectResponsesAttachments: async (paths) => {
      assert.deepEqual(paths, [path])

      return [clip]
    },
    mexericaPrepareResponsesAttachments: async () => assert.fail('must not prepare yet'),
  })

  assert.ok(offer && typeof offer !== 'string')
  assert.deepEqual(offer.video?.review, {
    mode: 'frames',
    durationMs: 3000,
    atMs: [500, 1500, 2500],
  })
  const meta = await prepareConsent(
    offer.picked,
    context,
    'Check this',
    {
      mexericaPrepareResponsesAttachments: async (request) => {
        assert.equal(request.videoVersion, 1)
        assert.ok(!JSON.stringify(request).includes(path))

        return { receipt: 'receipt' }
      },
    },
    () => id,
  )

  armResponsesAttachments(context.conversationId, [path], meta, {})
  assert.equal(receiptTurn('other-conversation', [path]).blocked, true)
  assert.deepEqual(receiptTurn(context.conversationId, [path]), {
    fields: { responsesAttachments: meta },
    receipt: true,
    sentPaths: [],
    videoMessageId: id,
  })
  assert.equal(receiptTurn(context.conversationId, [path]).blocked, true)
})

test('video coverage is safe to ignore by older renderers and does not imply successful reading', () => {
  const video = { mode: 'native', durationMs: 3000, atMs: [] }
  const report = { id, status: 'unknown', video }

  assert.deepEqual(parseCoverage([report]), [])
  assert.deepEqual(parseVideoCoverage([report]), [{ id, review: video }])
  assert.deepEqual(parseVideoCoverage([{ ...report, status: 'full' }]), [])
})

test('a Bot chat cannot offer original or frames or use a normal turn receipt', async () => {
  const target = { ...context, channelBot: 'bot-task' }
  const api = {
    mexericaVideoAttachmentCapability: async () => ({
      version: 1,
      via: 'gemini',
      inputs: ['video'],
      transport: { image: true },
    }),
    mexericaInspectResponsesAttachments: async () => assert.fail('must not inspect'),
    mexericaPrepareResponsesAttachments: async () => assert.fail('must not prepare'),
    mexericaPostChannelVideo: async () => assert.fail('must not post'),
  }

  assert.equal(await offerFor([path], target, api), 'video_unavailable')
  const meta = { version: 1 as const, receipt: 'receipt', turnId: id }
  const route = { instanceId: target.instanceId, model: target.model, botId: target.channelBot }

  armResponsesAttachments(target.conversationId, [path], meta, {}, route)
  assert.equal(receiptTurn(target.conversationId, [path]).blocked, true)
  assert.equal(takeChannelVideo(target.channelBot, [path]), null)
  assert.deepEqual(takeChannelVideo(target.conversationId, [path]), { ...route, receipt: meta })
  assert.equal(takeChannelVideo(target.conversationId, [path]), null)
})
