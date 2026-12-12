import assert from 'node:assert/strict'
import { test } from 'node:test'

import { foldForSearch, matchInbox } from './inboxMatch.ts'

import type { InboxQuestion } from '../../views/inbox/inboxItems.ts'

const row = (id: string, question: string, title = 'Conversa', body?: string) =>
  ({
    conversation: { sessionId: `s-${id}`, title },
    request: { id, question, body },
  }) as unknown as InboxQuestion

const rows = [
  row('1', 'Posso enviar a proposta?', 'Aurora'),
  row('2', 'Qual ação devo tomar?', 'Loja', 'Estoque baixo'),
  row('3', 'Confirma o pagamento', 'CAIXA'),
]

test('accents, capitals and the spaces around a query do not matter', () => {
  assert.equal(foldForSearch('  Ação '), 'acao')
  assert.deepEqual(
    matchInbox(rows, ' ACAO ').map((entry) => entry.request.id),
    ['2'],
  )
  assert.deepEqual(
    matchInbox(rows, 'caixa').map((entry) => entry.request.id),
    ['3'],
  )
})

test('the question, its details and the conversation title are searched', () => {
  assert.deepEqual(
    matchInbox(rows, 'proposta').map((entry) => entry.request.id),
    ['1'],
  )
  assert.deepEqual(
    matchInbox(rows, 'estoque').map((entry) => entry.request.id),
    ['2'],
  )
  assert.deepEqual(
    matchInbox(rows, 'aurora').map((entry) => entry.request.id),
    ['1'],
  )
})

test('with no query there is nothing to list, and a miss lists nothing', () => {
  assert.deepEqual(matchInbox(rows, ''), [])
  assert.deepEqual(matchInbox(rows, '   '), [])
  assert.deepEqual(matchInbox(rows, 'zzz'), [])
})
