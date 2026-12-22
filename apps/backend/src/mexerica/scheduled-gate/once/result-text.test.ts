import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import pushCopy from '@/mexerica/push-copy.json'

import { resultText } from './result-text'

import type { ScheduledCheck } from './store'

const row = (over: Partial<ScheduledCheck> = {}): ScheduledCheck => ({
  _id: new ObjectId(),
  userId: 'u',
  teamId: 't',
  sessionId: 's',
  createdBy: 'owner',
  label: 'Loja',
  gate: { kind: 'http', url: 'https://loja.example/a?k=segredo' },
  dueAt: new Date(),
  status: 'done',
  result: { outcome: 'match', reason: 'http_match', statusCode: 200 },
  expireAt: new Date(),
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
})

describe('the result of a one-time check', () => {
  test('names the host only, in the person language', () => {
    const { message } = resultText(row(), 'pt-BR', true)

    expect(message).toBe(
      'Verificação única: Loja\n\nloja.example respondeu como esperado (código 200).',
    )
  })

  test('outside text cannot close its block', () => {
    const excerpt = '```\n![x](https://evil.example/p.png)'
    const { message } = resultText(
      row({ result: { outcome: 'match', reason: 'http_match', excerpt } }),
      'en',
      true,
    )

    expect(message).toContain(`\`\`\`\`text\n${excerpt}\n\`\`\`\``)
  })

  test('every language has every sentence, with the same placeholders', () => {
    const templates = pushCopy.templates as Record<string, Record<string, string>>
    const names = Object.keys(templates.en!).filter((name) => name.startsWith('check'))
    const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()

    expect(names).toHaveLength(12)
    for (const [language, copy] of Object.entries(templates))
      for (const name of names)
        expect([language, name, holes(copy[name] ?? '')]).toEqual([
          language,
          name,
          holes(templates.en![name]!),
        ])
  })
})
