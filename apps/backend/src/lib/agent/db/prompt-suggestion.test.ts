import { expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { nextPromptRuntimeEnv, setNextPromptGeneration } from '@/mexerica/next-prompt/store'
import { storeSessionReport } from '@/lib/claude-code-preview/session-report'

import { setConversationPreviewContext } from './conversations'
import {
  openConversationPromptSuggestion,
  setConversationPromptSuggestion,
} from './conversations-runtime'

type Doc = Record<string, unknown>
let doc: Doc = {}

const read = (path: string) =>
  path.split('.').reduce<unknown>((value, key) => (value as Doc | undefined)?.[key], doc)

const fixture = () => ({ sessionId: 's', teamId: 't', agentRuntime: 'claude-code' })

// Equality filters and $set on dotted paths: all these writes use.
useDb({
  db: () =>
    ({
      collection: () => ({
        findOne: async () => doc,
        updateOne: async (filter: Doc, update: { $set?: Doc; $unset?: Doc }) => {
          if (
            !Object.entries(filter).every(([path, value]) => {
              if (value && typeof value === 'object') {
                if ('$exists' in value) return (read(path) !== undefined) === value.$exists
                if ('$ne' in value) return read(path) !== value.$ne
              }

              return read(path) === value
            })
          )
            return { matchedCount: 0 }
          for (const [path, value] of Object.entries(update.$set ?? {})) {
            const [head, leaf] = path.split('.') as [string, string?]

            if (leaf === undefined) doc[head] = value
            else doc[head] = { ...(doc[head] as Doc | undefined), [leaf]: value }
          }
          for (const path of Object.keys(update.$unset ?? {})) {
            const [head, leaf] = path.split('.') as [string, string?]

            if (leaf === undefined) delete doc[head]
            else delete (doc[head] as Doc | undefined)?.[leaf]
          }

          return { matchedCount: 1 }
        },
      }),
    }) as unknown as ReturnType<typeof import('@/lib/db').db>,
})

const suggestion = () => read('claudeCodePreviewContext.promptSuggestion')

test('a guess lands on the turn that just ended', async () => {
  doc = fixture()
  await setConversationPreviewContext('s', 't', { activeTurnKey: 'turn-1' })
  await openConversationPromptSuggestion('s', 't', 'turn-1')
  await setConversationPromptSuggestion('s', 't', 'turn-1', 'run the tests')

  expect(suggestion()).toBe('run the tests')
})

test('a guess that arrives after the next turn started is dropped', async () => {
  doc = fixture()
  await setConversationPreviewContext('s', 't', { activeTurnKey: 'turn-1' })
  await openConversationPromptSuggestion('s', 't', 'turn-1')
  await setConversationPreviewContext('s', 't', { activeTurnKey: 'turn-2' })
  await openConversationPromptSuggestion('s', 't', 'turn-2')
  await setConversationPromptSuggestion('s', 't', 'turn-1', 'stale guess for turn 1')

  expect(suggestion()).toBe('')
})

test('only the first guess fills the slot', async () => {
  doc = fixture()
  await setConversationPreviewContext('s', 't', { activeTurnKey: 'turn-1' })
  await openConversationPromptSuggestion('s', 't', 'turn-1')
  await setConversationPromptSuggestion('s', 't', 'turn-1', 'first')
  await setConversationPromptSuggestion('s', 't', 'turn-1', 'second')

  expect(suggestion()).toBe('first')
})

test('invalid and disabled suggestions never fill a slot', async () => {
  doc = fixture()
  await setConversationPreviewContext('s', 't', { activeTurnKey: 'turn-1' })
  await openConversationPromptSuggestion('s', 't', 'turn-1')
  await setConversationPromptSuggestion('s', 't', 'turn-1', ' \n ')
  await setConversationPromptSuggestion('s', 't', 'turn-1', 'x'.repeat(2001))
  expect(suggestion()).toBe('')
  doc.mexericaNextPromptDisabled = true
  await setConversationPromptSuggestion('s', 't', 'turn-1', 'still running')
  expect(suggestion()).toBe('')
})

test('the owner setting uses the existing Bot generation flag and does not revive a dismissed slot', async () => {
  doc = { ...fixture(), userId: 'owner' }
  await setConversationPreviewContext('s', 't', { activeTurnKey: 'turn-1' })
  await openConversationPromptSuggestion('s', 't', 'turn-1')
  await setConversationPromptSuggestion('s', 't', 'turn-1', 'one')
  expect(await setNextPromptGeneration('s', 't', 'guest', false)).toBe(false)
  expect(await setNextPromptGeneration('s', 't', 'owner', false)).toBe(true)
  expect(await nextPromptRuntimeEnv('s', 't', { agentRuntime: 'claude-code' })).toEqual(
    await nextPromptRuntimeEnv('s', 't', { bot: true }),
  )
  expect(await nextPromptRuntimeEnv('s', 't', { agentRuntime: 'codex' })).toEqual({})
  expect(await setNextPromptGeneration('s', 't', 'owner', true)).toBe(true)
  await setConversationPromptSuggestion('s', 't', 'turn-1', 'late')
  expect(suggestion()).toBeUndefined()
  expect(await nextPromptRuntimeEnv('s', 't', { agentRuntime: 'claude-code' })).toEqual({})
})

test('the report belongs to the attached session and the server-generated execution', async () => {
  doc = { ...fixture(), claudeCodePreview: { openabSessionId: 'current' } }
  await setConversationPreviewContext('s', 't', { activeTurnKey: 'execution' })
  await openConversationPromptSuggestion('s', 't', 'execution')
  const session = {
    conversationId: 's',
    teamId: 't',
    openabSessionId: 'current',
    nextPromptExecutionId: 'execution',
  }
  const report = { kind: 'prompt-suggestion' as const, suggestion: 'Check the answer' }

  await storeSessionReport({ ...session, openabSessionId: 'detached' }, report)
  await storeSessionReport({ ...session, nextPromptExecutionId: 'request-id' }, report)
  expect(suggestion()).toBe('')
  await storeSessionReport(session, report)
  expect(suggestion()).toBe('Check the answer')
})
