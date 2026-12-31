import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { serializeConversationDoc } from '@/routes/agent/conversation-doc'

const image = { groupId: 'group-ref', fileId: 'file-ref', contentType: 'image/png', alt: 'a' }
const optionDetails = [{ option: 'Blue', image }]
const questions = [
  { question: 'Cover?', options: ['Blue', 'Green'], optionDetails },
  { question: 'When?', options: ['Now', 'Later'] },
]
const conversation = {
  _id: new ObjectId(),
  userId: 'owner',
  closedInputRequests: [
    { id: 'one', question: 'Which cover?', outcome: 'answered', optionDetails },
    { id: 'two', question: 'Both', outcome: 'answered', questions },
    { id: 'plain', question: 'Ship?', outcome: 'answered' },
  ],
}

describe('pictures of a closed question', () => {
  test('its owner still gets them by request id', () => {
    const doc = serializeConversationDoc(conversation, undefined, 'owner')

    expect(doc.closedOptionDetails).toEqual([
      { requestId: 'one', optionDetails },
      {
        requestId: 'two',
        questions: [{ question: 'Cover?', optionDetails }, { question: 'When?' }],
      },
    ])
    expect(doc).not.toHaveProperty('closedInputRequests')
  })

  test('nobody else gets them', () => {
    const doc = serializeConversationDoc(conversation, undefined, 'teammate')

    expect(doc).not.toHaveProperty('closedOptionDetails')
    expect(JSON.stringify(doc)).not.toContain('group-ref')
  })
})
