import { describe, expect, test } from 'bun:test'

import { sourceOf, toConfirm } from './origem'

const source = sourceOf([
  'Em novembro a gente avaliou 64 peças e recusou 11. Quem estranhou foi a minha irmã, que cuida do caixa. Devolver cliente é ruim.',
  'Remendo em pano fraco dura uma semana. A gente olha o rasgo contra a luz. 2.200',
])
const listed = (post: string) => toConfirm([post], source)

describe('what the person did not say', () => {
  test('lists the invented sentence, word for word', () => {
    const invented = 'Se o pano em volta do rasgo está esgarçado, a costura nova abre do lado.'

    expect(listed(`Remendo em pano fraco dura uma semana. ${invented}`)).toEqual([invented])
  })

  test('leaves what the person told, in another form of the word', () => {
    expect(listed('Quem estranhou foi minha irmã, que cuida do caixa.')).toEqual([])
    expect(listed('Remendos em panos fracos duram semanas.')).toEqual([])
    expect(listed('REMENDO EM PANO FRACO DURA UMA SEMANA #costurasustentavel')).toEqual([])
  })

  test('lists a new number always, and reads thousands the same', () => {
    expect(listed('A gente recusou 13 peças.')).toEqual(['A gente recusou 13 peças.'])
    expect(listed('A gente recusou 2200 peças.')).toEqual([])
    expect(listed('1/4 A gente recusou 11 peças.')).toEqual([])
    expect(listed('Recusou 99?')).toEqual(['Recusou 99?'])
  })

  test('lets a question be, unless it puts words in a mouth', () => {
    expect(listed('Por que enganar fregueses antigos?')).toEqual([])
    expect(listed('Segunda: você enganaria fregueses antigos?')).toEqual([])
    for (const sentence of [
      'Minha irmã perguntou: por que enganar fregueses?',
      'Ela disse "enganar fregueses antigos?"',
    ])
      expect(listed(sentence)).toEqual([sentence])
  })
})

describe('a thread’s place in its post', () => {
  test('stays out of the sentence, which comes back as the post says it', () => {
    const sentence = 'Primeiro, o forro: examine por dentro.'

    for (const place of ['2/4 ', '2/4\n', ' 2/4. '])
      expect(listed(`${place}${sentence}`)).toEqual([sentence])
    expect(listed('2/4 A gente recusou 11 peças.')).toEqual([])
  })
})
