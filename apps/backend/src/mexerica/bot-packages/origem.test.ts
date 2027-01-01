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

describe('only what claims something is listed', () => {
  test('keeps a number, a cause, a condition, a result, a deadline or a promise', () => {
    for (const sentence of [
      'Forro puído não segura ponto, e o rasgo volta no primeiro uso.',
      'A costura nova abre do lado.',
      'Se o forro passa luz, costura nenhuma segura.',
      'Vender remendo assim vai abrir na primeira lavagem.',
      'Rasgo pequeno em forro fraco é o mais enganoso.',
      'Em casa, examine: caso o forro esteja ralo, desista.',
      'Estique o forro e o rasgo aumenta.',
      'Escolha linha grossa: o forro fino arrebenta.',
      'Traga o casaco, entregamos amanhã.',
      'Leo, vou examinar seu casaco.',
      'Me chama no privado que a gente resolve.',
    ])
      expect(listed(sentence)).toEqual([sentence])
  })

  test('lists a result the person did not promise, even in their own words', () => {
    for (const sentence of [
      'Olhar o rasgo contra a luz evita remendo em pano fraco.',
      'A gente garante o remendo por uma semana.',
    ])
      expect(listed(sentence)).toEqual([sentence])
  })

  test('lists an explanation of the AI built mostly with the words of the person', () => {
    const source = sourceOf([
      'Em novembro avaliei 64 peças e recusei 11, sete pelo tecido. Em agosto foram 9 refeitos, em novembro 2. A regra é avisar antes.',
    ])
    const added =
      'O total de peças de agosto não entrou na conta, então os 2 refeitos não provam sozinhos que a queda vem da regra.'

    expect(toConfirm([added], source)).toEqual([added])
    expect(toConfirm(['Recusei sete pelo tecido, então avisar antes é a regra.'], source)).toEqual(
      [],
    )
  })

  test('leaves out headings, announcements, bare instructions, invitations and greetings', () => {
    for (const text of [
      'No vídeo, você aprende:',
      'Novembro na oficina\nA gente recusou 11 peças.',
      'Primeiro, o exame do forro.',
      'Segura o casaco contra a lâmpada.',
      'Aperta e puxa o avesso.',
      'Terceiro, vira o casaco do avesso e procura o forro.',
      'Vira o casaco e procura outro defeito: o bolso, a gola do outro lado.',
      'Segundo, o forro: olhe por dentro.',
      'Me chama no privado.',
      'Desculpa a demora.',
    ])
      expect(listed(text)).toEqual([])
  })
})
