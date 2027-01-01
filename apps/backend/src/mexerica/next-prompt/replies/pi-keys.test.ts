import { expect, test } from 'bun:test'

import { quickQuestionCatalog } from '@/mexerica/quick-question/catalog'

import { replyCatalog } from './models'
import { listOwnKeyRuntimes } from './pi-keys'

import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'

const pi = (ownerUserId = 'person') =>
  ({
    id: 'pi',
    provider: 'pi',
    label: 'Pi',
    local: { ownerUserId, online: true, signedIn: true, deviceLabel: 'Mac', agentLabel: 'Pi' },
  }) as unknown as LocalRuntimeInstance
const offered = [
  { id: 'mexerica-ai/fast', name: 'fast' },
  { id: 'anthropic/claude', name: 'Claude' },
  { id: 'key-work-ab12cd/gpt', name: 'gpt · Work' },
]
const list = (rows: LocalRuntimeInstance[], models = offered) =>
  listOwnKeyRuntimes(
    'team',
    'person',
    async () => rows,
    async () => ({ models }),
  )

test('the keys connected on Pi may write replies, never Mexerica AI or a subscription', async () => {
  const { ai, models } = await replyCatalog('team', 'person', () => list([pi()]))

  expect(ai).toBe('ready')
  expect(models).toEqual([
    { runtimeId: 'pi', model: 'key-work-ab12cd/gpt', label: 'Pi · Mac · gpt · Work' },
  ])
  const { usable } = quickQuestionCatalog(await list([pi()]), 'person')

  expect(usable.map(({ connection }) => connection.models)).toEqual([['key-work-ab12cd/gpt']])
})

test('a Pi without a key, or of someone else, offers none', async () => {
  const none = await replyCatalog('team', 'person', () => list([pi()], offered.slice(0, 2)))

  expect(none).toEqual({ ai: 'unsupported', models: [] })
  expect((await replyCatalog('team', 'person', () => list([pi('other')]))).ai).toBe('missing')
})
