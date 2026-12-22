import { beforeEach, expect, test } from 'bun:test'

import { useBotDeletion } from '@/lib/test/doubles/bot-deletion'
import { useDb } from '@/lib/test/doubles/db'

import { upsertConversationShell } from './conversations'

let answers: boolean[] = []
let steps: string[] = []

useBotDeletion({
  wasDeletedWithBot: async () => {
    steps.push('asked')

    return answers.shift() ?? false
  },
})
useDb({
  db: () => ({
    collection: () => ({
      updateOne: async () => {
        steps.push('written')

        return { upsertedCount: 1, upsertedId: 'row' }
      },
      deleteOne: async () => {
        steps.push('removed')

        return { deletedCount: 1 }
      },
    }),
  }),
})

const open = () =>
  upsertConversationShell({
    sessionId: 'bot',
    userId: 'person',
    teamId: 'team',
    title: '',
    firstMessage: 'oi',
    agentRuntime: 'claude-code',
  })

beforeEach(() => {
  steps = []
})

test('the id of a deleted Bot is refused before anything is written', async () => {
  answers = [true]
  await expect(open()).rejects.toMatchObject({ status: 409, code: 'bot_deleted' })
  expect(steps).toEqual(['asked'])
})

test('a deletion confirmed during the write takes the new conversation back', async () => {
  answers = [false, true]
  await expect(open()).rejects.toMatchObject({ status: 409, code: 'bot_deleted' })
  expect(steps).toEqual(['asked', 'written', 'asked', 'removed'])
})
