import { describe, expect, test } from 'bun:test'

import { SUPPORTED_LANGUAGES } from '../error-copy'

import { usageSpikeAlert } from './push'

const chat = { sessionId: 'chat', title: 'Revisar catálogo' }

describe('the phone notice of unusual use', () => {
  test('says the multiple, the conversation and that it is an estimate, in the language', () => {
    expect(usageSpikeAlert({ unit: 'cost', multiple: 3.7 }, chat, 'pt-BR')).toEqual({
      title: 'Hoje você já usou 3,7 vezes o seu normal',
      body: 'O que mais pesou: “Revisar catálogo”. É uma estimativa, não uma cobrança. Se você usa assinatura, não paga esse valor.',
    })
    expect(usageSpikeAlert({ unit: 'cost', multiple: 3.7 }, chat, 'gn').title).toContain('3,7')
  })

  test('without a price speaks of volume, and names no conversation it may not', () => {
    const { body } = usageSpikeAlert({ unit: 'tokens', multiple: 4 }, null, null)

    expect(body).toBe('Compared by the amount of text the AI read and wrote, not by money.')
  })

  test('reads in every language, with nothing left to fill', () => {
    const said = SUPPORTED_LANGUAGES.map((language) =>
      usageSpikeAlert({ unit: 'cost', multiple: 3 }, chat, language),
    )

    expect(said.every(({ title, body }) => !/[{}]/u.test(title + body))).toBe(true)
    expect(said.filter(({ title }) => title === said[0]?.title)).toHaveLength(1)
  })
})
