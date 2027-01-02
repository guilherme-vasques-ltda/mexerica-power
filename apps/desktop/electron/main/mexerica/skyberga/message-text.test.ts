// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { isShownMessage } from '../../../../../../packages/skyberga/src/bar.ts'
import { messageShown, readShown } from './message-text.ts'

import type { MessageFrom } from './execution-adapter.ts'

const shown = (raw: string | null) => messageShown(raw).message

test('the message shows whole, without the marks nobody sees', () => {
  const long = 'Bom dia, equipe! '.repeat(600).trim()

  assert.equal(shown('Bom dia, equipe!'), 'Bom dia, equipe!')
  assert.equal(shown('  Oi\r\nAna\tBia 👩‍👧\n'), 'Oi\nAna Bia 👩‍👧')
  assert.equal(shown('Pague \u202eanA\u202c\u200b'), 'Pague anA')
  assert.equal(shown(long), long)
  for (const raw of ['Oi\u0000', 'a\u2028b', long]) assert.ok(isShownMessage(shown(raw)))
})

test('a password or a code is never shown, also far into a long text', () => {
  const far = 'Bom dia, equipe! '.repeat(400)

  for (const raw of [
    'a senha é girassol',
    'seu código: 482913',
    '482913',
    `${far}a senha é girassol`,
    `${'a '.repeat(990)}seu código: 482913 ${far}`,
  ])
    assert.equal(shown(raw), null, raw.slice(-40))
})

test('what was not read, is empty or is too long says nothing, and any change has another mark', () => {
  for (const raw of [null, '', ' \n', 'a'.repeat(20_001)]) assert.equal(shown(raw), undefined)
  assert.equal(messageShown(null).mark, null)
  assert.equal(messageShown('Oi').mark, messageShown('Oi').mark)
  assert.notEqual(messageShown('Oi').mark, messageShown('Oi ').mark)
  assert.notEqual(messageShown('Oi').mark, messageShown('Oi\u200b').mark)
})

test('the Windows card never shows an excerpt or silently removes characters', () => {
  assert.equal(messageShown(' Oi\r\nBia \n', true).message, ' Oi\nBia \n')
  for (const body of ['abc\u202edef', 'Olá\tBia', 'Veja \ufffc', 'o'.repeat(20_001)])
    assert.equal(messageShown(body, true).message, undefined)
  assert.equal(messageShown('Seu código: 482913', true).message, null)
})

test('the box with the cursor is read only when the text is surely the one that goes', async () => {
  const window = { appPid: 1, windowId: 2 } as never
  const read = async (from: MessageFrom) =>
    readShown(
      {
        checkCapture: () => ({ kind: 'allowed', surface: window }) as never,
        readMessage: async () => 'Oi, Bia',
      },
      {} as never,
      window,
      from,
      new AbortController().signal,
    )

  assert.equal((await read({ byCursor: true })).message, 'Oi, Bia')
  assert.equal((await read({ byCursor: false, draft: {} as never })).message, 'Oi, Bia')
  assert.deepEqual(await read({ byCursor: false }), { mark: null })
})
