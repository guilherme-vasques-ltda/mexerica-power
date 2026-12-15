import { expect, mock, test } from 'bun:test'

import { toolResult } from '@/lib/mcp/protocol'
import { useDb } from '@/lib/test/doubles/db'

import { mergeToolHandlers } from '../preview-tool-context'

let active = true
const matched: unknown[] = []

useDb({
  db: () => ({
    collection: () => ({
      findOne: async (filter: unknown) => {
        matched.push(filter)

        return active ? {} : null
      },
    }),
  }),
})

test('dispatch denies unreviewed operations and rejects stale turn credentials', async () => {
  const mutate = mock(async () => toolResult({ mutated: true }))
  const read = mock(async () => toolResult({ resources: [] }))
  const tools = mergeToolHandlers(
    [{ definitions: [], handlers: () => ({ update_task: mutate, list_session_resources: read }) }],
    {
      userId: 'owner',
      teamId: 'team',
      sessionId: 'task',
      turnKey: 'active',
      turnReadOnly: true,
      locale: 'en',
    },
  )

  expect(await tools.update_task?.({})).toMatchObject({ isError: true })
  expect(mutate).not.toHaveBeenCalled()
  expect(await tools.list_session_resources?.({})).not.toHaveProperty('isError')
  expect(read).toHaveBeenCalledTimes(1)
  expect(matched).toMatchObject([
    {
      sessionId: 'task',
      teamId: 'team',
      userId: 'owner',
      'claudeCodePreviewContext.activeTurnKey': 'active',
      'claudeCodePreviewContext.activeTurnReadOnly': true,
    },
  ])
  active = false
  expect(await tools.list_session_resources?.({})).toMatchObject({ isError: true })
  expect(read).toHaveBeenCalledTimes(1)
})
