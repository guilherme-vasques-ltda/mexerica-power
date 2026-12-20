import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CAPY_GROUP_KEY, groupAgentChats } from './agentGroups.ts'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'

const chat = (id: string) => ({ key: `agent-session:${id}`, label: id, enabled: true })
const link = (providerId: BridgeLink['providerId'], channel: string): BridgeLink => ({
  id: `${channel}-link`,
  name: channel,
  account: 'x',
  provider: 'x',
  activation: 'manual',
  providerId,
  conversations: [{ channel, kind: 'direct' }],
})

test('Captain chats go under one Capy row where the first of them was; others stay', () => {
  const items = [chat('grok'), chat('cap-a'), chat('own'), chat('cap-b')]
  const folded: string[] = []
  const grouped = groupAgentChats(
    items,
    [link('grok', 'grok'), link('capy', 'cap-a'), link('capy', 'cap-b'), link('devin', 'own')],
    (section) => folded.push(section.title ?? ''),
  )!

  assert.deepEqual(
    grouped.map((item) => [item.key, item.parentKey]),
    [
      ['agent-session:grok', undefined],
      [CAPY_GROUP_KEY, undefined],
      ['agent-session:cap-a', CAPY_GROUP_KEY],
      ['agent-session:own', undefined],
      ['agent-session:cap-b', CAPY_GROUP_KEY],
    ],
  )
  const group = grouped[1]!

  assert.equal(group.label, 'Capy')
  assert.equal(group.preview, '2 Captains')
  group.onActivate?.(false)
  assert.deepEqual(folded, [`bots:${CAPY_GROUP_KEY}`])
})

test('with no Captain chat, the list is the same list', () => {
  const items = [chat('a')]

  assert.equal(
    groupAgentChats(items, [link('grok', 'a')], () => undefined),
    items,
  )
  assert.equal(
    groupAgentChats(undefined, [], () => undefined),
    undefined,
  )
})
