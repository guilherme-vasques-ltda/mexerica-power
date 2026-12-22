import { expect, test } from 'bun:test'

import { config } from '@/config'
import { attachmentPrompt } from '@/lib/claude-code-preview/openab-acp-lifecycle'
import { promptMeta } from '@/lib/claude-code-preview/openab-acp-session'
import { runtimeAttachments } from '@/lib/claude-code-preview/runtime-attachments'

import { engineCapabilities } from './report'
import {
  emitResponsesAttachmentCoverage,
  hasLegacyResponsesMedia,
  relayResponsesAttachments,
  responsesAttachmentIntent,
  responsesAttachmentMeta,
} from './responses-attachments'

const intent = {
  version: 1 as const,
  receipt: '12345678-1234-1234-1234-123456789abc',
  turnId: '12345678-1234-1234-1234-123456789abc',
}
const header = JSON.stringify(intent)

test('the enabled server advertises version 1 and legacy clients can omit it', () => {
  const before = config.mexericaEngineEnabled

  try {
    config.mexericaEngineEnabled = false
    expect(engineCapabilities()).not.toHaveProperty('mexericaResponsesAttachments')
    expect(engineCapabilities()).not.toHaveProperty('mexericaVideoAttachments')
    expect(() => responsesAttachmentIntent(header, true)).toThrow()
    config.mexericaEngineEnabled = true
    expect(engineCapabilities()).toHaveProperty('mexericaResponsesAttachments', 1)
    expect(engineCapabilities()).toHaveProperty('mexericaVideoAttachments', 1)
    expect(responsesAttachmentIntent(header, true)).toEqual(intent)
    expect(responsesAttachmentIntent(undefined, false)).toBeNull()
  } finally {
    config.mexericaEngineEnabled = before
  }
  expect(() => responsesAttachmentIntent(header, false, true)).toThrow()
  expect(() => responsesAttachmentIntent('invalid', true, true)).toThrow()
  expect(
    responsesAttachmentIntent(JSON.stringify({ ...intent, file_data: 'ignored' }), true, true),
  ).toEqual(intent)
})

test('legacy file parts cannot share a response attachment turn', () => {
  expect(hasLegacyResponsesMedia([{ parts: [{ type: 'text' }] }])).toBeFalse()
  for (const type of ['file', 'data-attachment', 'transfer-upload'])
    expect(hasLegacyResponsesMedia([{ parts: [{ type: 'text' }, { type }] }])).toBeTrue()
})

test('a direct turn forwards one ephemeral receipt, without the ordinary file blocks', async () => {
  const coverage = [
    {
      id: 'attachment',
      status: 'unknown',
      evidence: [],
      submitted: { kind: 'pdf', firstPage: 1, lastPage: 2, pageCount: 2 },
    },
  ]
  const emitted: unknown[] = []

  await Promise.all([
    relayResponsesAttachments(
      intent,
      (report) => emitted.push(report),
      async () => {
        await Promise.resolve()
        expect(
          await runtimeAttachments([{ type: 'transfer-upload', groupId: 'ignored' }], {
            teamId: 'ignored',
            userId: 'ignored',
            sessionId: 'ignored',
          }),
        ).toEqual([])
        expect(() =>
          promptMeta(false, { mcpServers: [], runtime: { provider: 'codex' } }),
        ).toThrow()
        const prompt = attachmentPrompt(
          'session',
          'question',
          [{ type: 'resource_link', uri: 'file://synthetic', name: 'raw' }],
          promptMeta(false, { mcpServers: [], runtime: { provider: 'mexerica-engine' } }),
        )

        expect(prompt.prompt).toEqual([{ type: 'text', text: 'question' }])
        expect(prompt).toMatchObject({
          sessionId: 'session',
          _meta: { [responsesAttachmentMeta]: intent },
        })
        expect(() =>
          promptMeta(false, { mcpServers: [], runtime: { provider: 'mexerica-engine' } }),
        ).toThrow()
        emitResponsesAttachmentCoverage({
          stopReason: 'end_turn',
          _meta: {
            [responsesAttachmentMeta]: {
              version: 1,
              coverage: coverage.map((item) => ({ ...item, file_data: 'never-forward' })),
            },
          },
        })
      },
    ),
    Promise.resolve().then(() => expect(promptMeta(false, undefined)).toEqual({})),
  ])
  expect(emitted).toEqual([coverage])
})

test('video coverage only relays mode and valid timestamps, never paths or bytes', () => {
  const emitted: unknown[] = []
  const video = { mode: 'frames', durationMs: 3000, atMs: [500, 1500, 2500] }
  const report = (atMs: number[]) =>
    relayResponsesAttachments(
      intent,
      (coverage) => emitted.push(coverage),
      () => {
        promptMeta(false, { mcpServers: [], runtime: { provider: 'mexerica-engine' } })
        emitResponsesAttachmentCoverage({
          stopReason: 'end_turn',
          _meta: {
            [responsesAttachmentMeta]: {
              version: 1,
              coverage: [
                {
                  id: intent.turnId,
                  status: 'partial',
                  video: { ...video, atMs, bytes: 'never' },
                  path: 'never',
                },
              ],
            },
          },
        })
      },
    )

  report(video.atMs)
  report([3000])
  report([500, 500])
  expect(emitted).toEqual([[{ id: intent.turnId, status: 'partial', video }]])
})
