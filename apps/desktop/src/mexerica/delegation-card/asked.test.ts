import assert from 'node:assert/strict'
import test from 'node:test'

import { askedBefore, requestName } from './asked.ts'

import type { Message } from '../../components/agent/panel/model.ts'
import type { BergaRequest } from '../berga/contract.ts'

const message = (id: string, role: 'user' | 'assistant', text: string) =>
  ({ id, role, parts: [{ type: 'text', text }] }) as Message
const request = (title: string, steps: string[]) =>
  ({ title, steps: steps.map((step) => ({ title: step })) }) as BergaRequest

test('a reply is named after the message it answers, never a later one', () => {
  const messages = [
    message('u1', 'user', 'Oi'),
    message('b1', 'assistant', 'Oi!'),
    message('u2', 'user', 'Organize a\n  mudança do escritório'),
    message('b2', 'assistant', 'Dividi.'),
    message('u3', 'user', 'Obrigada'),
  ]

  assert.equal(askedBefore(messages, 'b2'), 'Organize a mudança do escritório')
  assert.equal(askedBefore(messages, 'b1'), 'Oi')
  assert.equal(askedBefore(messages, 'gone'), undefined)
})

test('a long request keeps its start, cut between words', () => {
  const asked = askedBefore(
    [message('u', 'user', 'palavra '.repeat(30)), message('b', 'assistant', '')],
    'b',
  )

  assert.ok(asked && asked.length <= 81)
  assert.match(asked, /palavra…$/u)
})

test('the name Berga gave wins over what was asked; the one made from the first part does not', () => {
  const steps = ['Comparar empresas', 'Calcular o custo']
  const asked = 'Organize a mudança'

  assert.equal(requestName(request('Mudança do escritório', steps), asked), 'Mudança do escritório')
  assert.equal(requestName(request('Comparar empresas (+1)', steps), asked), asked)
  assert.equal(requestName(request('Comparar empresas', steps.slice(0, 1)), asked), asked)
  assert.equal(
    requestName(request('Comparar empresas (+1)', steps), undefined),
    'Comparar empresas (+1)',
  )
})
