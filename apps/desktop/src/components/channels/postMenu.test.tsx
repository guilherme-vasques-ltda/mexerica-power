// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'

import { postMenuItems } from './postMenu'

import type { AgentMessageReply } from '../../api'

const reply: AgentMessageReply = { id: 'm1', authorName: 'Ana', text: 'Look' }
const ignore = () => null
const keys = (items: ReturnType<typeof postMenuItems>) => items.map((item) => item.key)
const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

afterEach(() => {
  if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard)
  else Reflect.deleteProperty(navigator, 'clipboard')
})

/** What choosing the menu's Copy item put on the clipboard, or the image marker it copied. */
function copiedBy(items: ReturnType<typeof postMenuItems>, copied: string[]) {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: (text: string) => void copied.push(text) },
  })
  const [first] = items

  assert.ok(first && 'onSelect' in first && first.key === 'copy')
  first.onSelect()

  return copied
}

test('a right-click on an image offers one Copy that copies the image, then Reply', () => {
  const copied: string[] = []
  const items = postMenuItems(
    { selection: 'part', text: 'whole', reply, copyImage: () => copied.push('image') },
    ignore,
  )

  assert.deepEqual(keys(items), ['copy', 'sep', 'reply'])
  assert.equal(items[0] && 'label' in items[0] ? items[0].label : '', 'Copy')
  assert.deepEqual(copiedBy(items, copied), ['image'])
})

test('with text selected in the post, the one Copy copies the selection', () => {
  const items = postMenuItems({ selection: 'part', text: 'whole', reply }, ignore)

  assert.deepEqual(keys(items), ['copy', 'sep', 'reply'])
  assert.deepEqual(copiedBy(items, []), ['part'])
})

test('with nothing selected, the one Copy copies the whole post', () => {
  const items = postMenuItems({ selection: '', text: 'whole', reply }, ignore)

  assert.deepEqual(keys(items), ['copy', 'sep', 'reply'])
  assert.deepEqual(copiedBy(items, []), ['whole'])
})

test('Copy appears only when there is something to copy, and Reply only when it can reply', () => {
  assert.deepEqual(keys(postMenuItems({ selection: '', text: '', reply }, ignore)), ['reply'])
  assert.deepEqual(keys(postMenuItems({ selection: '', text: 'whole', reply })), ['copy'])
  assert.deepEqual(keys(postMenuItems({ selection: '', text: '', copyImage: ignore })), ['copy'])
})

test('one eligible Bot: a single Take to my notebook item saves straight into it', () => {
  const taken: string[] = []
  const bot = { sessionId: 'b1', title: 'Berga' }
  const items = postMenuItems(
    {
      selection: '',
      text: 'whole',
      reply,
      takeHome: { bots: [bot], onTake: (picked) => taken.push(picked.sessionId) },
    },
    ignore,
  )

  assert.deepEqual(keys(items), ['copy', 'sep', 'reply', 'sep-take-home', 'take-home'])
  const take = items.at(-1)

  assert.ok(take && 'onSelect' in take)
  assert.equal(take.label, 'Take to my notebook')
  void take.onSelect()
  assert.deepEqual(taken, ['b1'])
})

test('several eligible Bots: a heading, then one explicit item per Bot', () => {
  const taken: string[] = []
  const items = postMenuItems({
    selection: '',
    text: 'whole',
    takeHome: {
      bots: [
        { sessionId: 'b1', title: 'Berga' },
        { sessionId: 'b2', title: 'Pesquisa' },
      ],
      onTake: (picked) => taken.push(picked.sessionId),
    },
  })

  assert.deepEqual(keys(items), [
    'copy',
    'sep-take-home',
    'take-home',
    'take-home:b1',
    'take-home:b2',
  ])
  assert.ok(items[2] && 'header' in items[2])
  const second = items[4]

  assert.ok(second && 'onSelect' in second)
  assert.equal(second.label, 'Pesquisa')
  void second.onSelect()
  assert.deepEqual(taken, ['b2'])
})

test('no eligible Bot or no support on the server: the menu stays as it was', () => {
  const none = { bots: [], onTake: ignore }

  assert.deepEqual(
    keys(postMenuItems({ selection: '', text: 'whole', reply, takeHome: none }, ignore)),
    ['copy', 'sep', 'reply'],
  )
})

test('Mark as unread from here comes after Reply, before the notebook', () => {
  const marking = [{ key: 'mark-unread', label: 'Mark as unread from here', onSelect: ignore }]
  const takeHome = { bots: [{ sessionId: 'b1', title: 'Berga' }], onTake: ignore }

  assert.deepEqual(
    keys(postMenuItems({ selection: '', text: 'whole', reply, takeHome, marking }, ignore)),
    ['copy', 'sep', 'reply', 'mark-unread', 'sep-take-home', 'take-home'],
  )
})
