import assert from 'node:assert/strict'
import test from 'node:test'

import {
  activeIndexAt,
  extractConversationItems,
  extractDocumentHeadings,
  MIN_MINIMAP_ITEMS,
} from './extract.ts'

import type { Message } from '../../../components/agent/panel/model.ts'

const msg = (id: string, role: Message['role'], text: string, extra: Partial<Message> = {}) =>
  ({ id, role, parts: text ? [{ type: 'text', text }] : [], ...extra }) as Message

test('conversation items are the user requests, in order, as readable lines', () => {
  const transcript = [
    msg('a0', 'assistant', 'Resumed'),
    msg('u1', 'user', 'Deploy staging\nwith the new chart'),
    msg('a1', 'assistant', 'Deployed **staging**.'),
    msg('u2', 'user', '## Why is **prod** down?\n\nMore detail'),
    msg('u3', 'user', 'approve', { turnKind: 'plan-approval' }),
    msg('u4', 'user', ''),
  ]

  assert.deepEqual(
    extractConversationItems(transcript).map((item) => [item.id, item.title]),
    [
      ['u1', 'Deploy staging'],
      ['u2', 'Why is prod down?'],
      ['u3', 'Plan approval'],
      ['u4', 'Attachment'],
    ],
  )
  assert.equal(MIN_MINIMAP_ITEMS, 3)
})

test('document headings keep h1 to h3 in order and drop code blocks and deeper levels', () => {
  const markdown = [
    '# Plano da vitrine',
    '',
    'Introdução.',
    '',
    '## O que muda',
    '',
    '### Detalhe com **negrito** e `code`',
    '',
    '#### Fundo demais',
    '',
    '```md',
    '# Isto é código',
    '```',
    '',
    '~~~',
    '## Também é código',
    '~~~',
    '',
    '## Fim ##',
    '',
    '#hashtag',
  ].join('\n')

  const headings = extractDocumentHeadings(markdown)

  assert.deepEqual(
    headings.map((item) => [item.level, item.title]),
    [
      [1, 'Plano da vitrine'],
      [2, 'O que muda'],
      [3, 'Detalhe com negrito e code'],
      [2, 'Fim'],
    ],
  )
  assert.equal(new Set(headings.map((item) => item.id)).size, headings.length)
})

test('document heading extraction accepts windows line endings and ignores empty headings', () => {
  const headings = extractDocumentHeadings('# Um\r\n##   \r\n### Três ###\r\n')

  assert.deepEqual(
    headings.map((item) => [item.level, item.title]),
    [
      [1, 'Um'],
      [3, 'Três'],
    ],
  )
})

test('the active index follows the item at the top of what is visible', () => {
  const rects = [
    { top: -120, bottom: -20 },
    { top: 80, bottom: 180 },
    { top: 240, bottom: 340 },
  ]

  assert.equal(activeIndexAt(rects, 16, 400), 1)
  assert.equal(activeIndexAt(rects, 200, 400), 2)
  assert.equal(activeIndexAt([], 16, 400), 0)
  assert.equal(activeIndexAt([null, { top: 80, bottom: 180 }], 16, 400), 1)
  assert.equal(activeIndexAt([{ top: 500, bottom: 600 }], 16, 400), 0)
})
