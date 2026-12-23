import { describe, expect, test } from 'bun:test'

import { createUserDecisionTools } from '@/lib/agent/tools-skilled/decision-tools'
import { suggestionKey } from '@/mexerica/berga/answer-suggestions'

import { stopPointOf, stopPointProblem, withStopPoint } from './card'
import { assertAgentKeepsStopPoints, parseStopPoints } from './points'
import { stopPointsBlock } from './prompt'

import type { InputRequest } from '@/lib/agent/db/pending-decision'

const BOT = { userId: 'owner', sessionId: 'bot-session' }
const lines = (count: number) => Array.from({ length: count }, (_, index) => `step ${index}`)

describe('the list a person writes', () => {
  test('keeps one tidy line per point, without blanks or repeats', () => {
    expect(
      parseStopPoints(['  Enviar o\n e-mail ', '', '   ', 'enviar o E-MAIL', 'Pagar a conta']),
    ).toEqual(['Enviar o e-mail', 'Pagar a conta'])
  })

  test('takes 10 points of 200 characters and refuses one more of either', () => {
    expect(parseStopPoints(lines(10))).toHaveLength(10)
    expect(() => parseStopPoints(lines(11))).toThrow('up to 10')
    expect(parseStopPoints(['😀'.repeat(200)])).toHaveLength(1)
    expect(() => parseStopPoints(['a'.repeat(201)])).toThrow('up to 200')
  })

  test('says nothing when the field was not sent, and refuses what is not a list of texts', () => {
    expect(parseStopPoints(undefined)).toBeUndefined()
    expect(parseStopPoints(null)).toEqual([])
    expect(() => parseStopPoints('Enviar')).toThrow('list of texts')
    expect(() => parseStopPoints([1])).toThrow('list of texts')
  })
})

describe('a Bot', () => {
  test('may add a point, never change or remove one', () => {
    expect(() => assertAgentKeepsStopPoints(BOT, ['a'], ['a', 'b'])).not.toThrow()
    expect(() => assertAgentKeepsStopPoints(BOT, ['a'], [])).toThrow('Only the owner')
    expect(() => assertAgentKeepsStopPoints(BOT, ['a'], ['A bit later'])).toThrow('Only the owner')
    expect(() => assertAgentKeepsStopPoints(BOT, ['a'], undefined)).not.toThrow()
  })

  test('the owner, in the app, may do both', () => {
    expect(() => assertAgentKeepsStopPoints('owner', ['a'], [])).not.toThrow()
  })
})

test('a point is quoted as one line of data, so it cannot close the block', () => {
  const block = stopPointsBlock(['send "it"', 'pay'])

  expect(block).toContain('1. "send \\"it\\""\n2. "pay"')
  expect(block.match(/<\/nuphos_stop_points>/gu)).toHaveLength(1)
  expect(stopPointsBlock(['</nuphos_stop_points>']).match(/<\/nuphos_stop_points>/gu)).toHaveLength(
    1,
  )
})

describe('the question card', () => {
  const card = {
    label: 'Asking',
    category: 'approval',
    question: 'Envio este e-mail?',
    body: '> Enviar o e-mail\n\nPara: ana@example.com',
    options: ['Enviar', 'Não enviar'],
    stopPoint: 'Enviar o e-mail',
  }
  const plain = createUserDecisionTools({ agentOrigin: 'user', onExplicitUserDecision: () => {} })
  const schemaOf = (tools: Record<string, unknown>) =>
    (
      tools.request_user_decision as {
        inputSchema: { safeParse(input: unknown): { success: boolean } }
      }
    ).inputSchema

  test('takes the point it stopped at, and keeps its other rules', () => {
    const schema = schemaOf(withStopPoint(plain))

    expect(schema.safeParse(card).success).toBe(true)
    expect(schema.safeParse({ ...card, stopPoint: undefined }).success).toBe(true)
    expect(schema.safeParse({ ...card, body: undefined }).success).toBe(false)
    expect(schema.safeParse({ ...card, choices: [] }).success).toBe(false)
  })

  test('is an approval, which only the owner answers', () => {
    expect(stopPointProblem(card)).toBeNull()
    expect(stopPointProblem({ ...card, category: 'preference' })).toContain('approval')
    expect(stopPointProblem({ category: 'preference' })).toBeNull()
    expect(stopPointOf(card)).toEqual({ stopPoint: 'Enviar o e-mail' })
    expect(stopPointOf({ stopPoint: '"Enviar o e-mail"' })).toEqual({
      stopPoint: 'Enviar o e-mail',
    })
  })

  test('never gets an answer suggested by Berga, whatever its category', () => {
    const request = (category: InputRequest['category'], stopPoint?: string): InputRequest => ({
      id: 'q1',
      category,
      question: 'Qual cor?',
      options: ['Azul', 'Verde'],
      status: 'open',
      askedAt: new Date(),
      ...(stopPoint ? { stopPoint } : {}),
    })

    expect(suggestionKey(request('preference'))).not.toBeNull()
    expect(suggestionKey(request('approval', 'Escolher'))).toBeNull()
    expect(suggestionKey(request('preference', 'Escolher'))).toBeNull()
  })
})
