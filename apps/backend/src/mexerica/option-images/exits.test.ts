import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { serializeConversationDoc } from '@/routes/agent/conversation-doc'
import { createPreviewToolLog } from '@/routes/agent/chat-preview-tool-log'
import { handlePreviewToolUpdate } from '@/routes/agent/chat-preview-tool-update'
import { buildDecisionCardBlocks } from '@/mexerica/slack-decision-blocks'

const image = { groupId: 'group-ref', fileId: 'file-ref', contentType: 'image/png', alt: 'a' }
const optionDetails = [{ option: 'Blue', effect: 'Calmer.', image }]
const request = {
  id: 'q',
  status: 'open' as const,
  category: 'preference' as const,
  question: 'Which cover?',
  options: ['Blue', 'Green'],
  optionDetails,
  questions: [{ question: 'Cover?', options: ['Blue', 'Green'], optionDetails }],
  askedAt: new Date(),
}
const conversation = { _id: new ObjectId(), userId: 'owner', inputRequests: [request] }

describe('where a question with pictures leaves the server', () => {
  test('the owner gets the references', () => {
    const doc = serializeConversationDoc(conversation, undefined, 'owner')

    expect(doc.inputRequests).toMatchObject([{ optionDetails, questions: [{ optionDetails }] }])
  })

  test.each(['teammate', undefined])('the reader %s gets text only', (viewer) => {
    const doc = serializeConversationDoc(conversation, undefined, viewer)
    const text = JSON.stringify(doc.inputRequests)

    expect(text).not.toContain('group-ref')
    expect(text).not.toContain('file-ref')
    expect(text).toContain('Calmer.')
    expect(request.optionDetails[0]!.image).toBe(image)
  })

  test('the stored and streamed call carry no reference', () => {
    const frames: Record<string, unknown>[] = []
    const log = createPreviewToolLog()

    handlePreviewToolUpdate((frame) => frames.push(frame), log, {
      kind: 'tool',
      toolCallId: 't1',
      title: 'mcp__nuphos-tools__request_user_decision',
      rawInput: {
        question: 'Which cover?',
        optionDetails: [{ option: 'Blue', image: { groupId: 'group-ref', alt: 'a' } }],
        arguments: JSON.stringify({ questions: [{ optionDetails }] }),
      },
      status: 'completed',
      rawOutput: { ok: true },
    } as never)

    expect(JSON.stringify([frames, log.list()])).not.toContain('group-ref')
    expect(JSON.stringify(frames)).toContain('Which cover?')
  })

  test('Slack shows the text alone', () => {
    const blocks = JSON.stringify(
      buildDecisionCardBlocks({ sessionId: 'conv-1', request: request as never }),
    )

    expect(blocks).toContain('Which cover?')
    expect(blocks).not.toContain('group-ref')
  })
})
