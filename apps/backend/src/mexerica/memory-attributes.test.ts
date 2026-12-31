import { expect, test } from 'bun:test'

import { relevantToQuestion } from './automatic-context'
import { preferSpecificFormat } from './memory-attributes'
import { personalQuestion } from './memory-question'

const cases = [
  [
    'Qual a cor das pastas de arquivo?',
    'Arquivos novos. As pastas de arquivo são verdes.',
    'O arquivo organiza pastas. A caixa é verde.',
  ],
  [
    'Qual a cor do casaco de inverno?',
    'O casaco de inverno é violeta.',
    'O casaco de inverno ficou no carro. Peguei uma mala azul.',
  ],
  [
    'Quanto custa a manutenção da estufa?',
    'Faço manutenção da estufa. Custa 90 reais.',
    'A estufa está em manutenção. A mangueira custa 90 reais.',
  ],
  [
    'Que horas começa o curso de desenho?',
    'O curso de desenho começa às nove.',
    'O curso de desenho é aos sábados. A recepção fecha às oito.',
  ],
  [
    'Em que horário fecha a loja da praça?',
    'A loja da praça abre às 9 e fecha às 18.',
    'A loja da praça começa às 9.',
  ],
  [
    'Em que dia da semana tenho pilates?',
    'Tenho pilates às sextas.',
    'Tenho pilates às sete. O mercado abre às sextas.',
  ],
  [
    'Com que frequência ocorre a inspeção?',
    'A inspeção ocorre de dois em dois meses.',
    'A inspeção dura duas horas.',
  ],
  [
    'Quanto tempo dura a revisão?',
    'A revisão dura dez minutos.',
    'A revisão ocorre a cada dez dias.',
  ],
  [
    'Qual o e-mail da oficina Central?',
    'A oficina Central usa suporte@example.test.',
    'Oficina Central na Rua do Mar. A papelaria usa contato@example.test.',
  ],
  [
    'Por qual endereço eletrônico falo com Elisa?',
    'Elisa usa contato@example.test.',
    'Elisa atende na Rua da Feira.',
  ],
  [
    'Qual o telefone da clínica Norte?',
    'Na clínica Norte, telefone 12345678.',
    'A clínica Norte atende de manhã. O telefone da farmácia é 12345678.',
  ],
  [
    'Onde coloco a assinatura nos convites?',
    'Assino os convites no canto inferior.',
    'Assino os convites como Eva Lima. Guardo a caneta na margem do quadro.',
  ],
  [
    'Que formato de arquivo envio para a clínica Ilha?',
    'Na clínica Ilha uso PDF.',
    'Na clínica Ilha entrego o resultado. O recibo do banco vem em PDF.',
  ],
  [
    'Qual a fonte do relatório de estágio?',
    'No relatório de estágio uso a fonte Inter.',
    'O relatório de estágio vai em negrito. Escolhi a fonte Inter para os anúncios.',
  ],
  [
    'Em que ano entrei na associação?',
    'Entrei na associação em 2009.',
    'Entrei na associação em julho. Mudei de endereço em 2009.',
  ],
  [
    'Quem pagou o frete da oficina?',
    'Ana pagou o frete da oficina.',
    'O frete da oficina custou 42 reais. Paguei o aluguel ontem.',
  ],
  [
    'Preciso alterar a compra da Editora. Com quem falo?',
    'Luciana cuida das compras da Editora.',
    'O horário da Editora vai das 9 às 18.',
  ],
  [
    'Que profissão tinha o pai da minha mãe?',
    'Meu avô materno era alfaiate.',
    'Meu avô paterno era bancário.',
  ],
  [
    'Que profissão tinha a mãe do meu pai?',
    'Minha avó paterna era médica.',
    'Minha avó materna era enfermeira.',
  ],
  [
    'Qual era a profissão do meu avô por parte de pai?',
    'O pai do meu pai era escritor.',
    'A mãe do meu pai era chef.',
  ],
  [
    'Qual animal tem o meu sobrinho?',
    'Meu sobrinho cuida de um gato.',
    'Minha irmã tem um papagaio.',
  ],
] as const

for (const [query, answer, distractor] of cases)
  test('find the requested attribute near its topic — ' + query, () => {
    const accepts = relevantToQuestion(query)

    expect(accepts(answer)).toBe(true)
    expect(accepts(distractor)).toBe(false)
  })

test('relationships do not expand literal IDs, paths or explicitly negated questions', () => {
  for (const q of [
    'Quem não conhece o pai do meu pai?',
    'Status AB-90 da mãe da minha mãe?',
    'Qual a pasta de arquivos/recados da mãe do meu pai?',
  ])
    expect(personalQuestion(q).extra).toEqual([])
})

test('format keywords keep the requested document subtype and preserve ties', () => {
  const rows = [
    'Envio atas em PDF.',
    'Nas atas de treinamento, registro a turma.',
    'A ata de treinamento vai em CSV.',
  ]
  const read = (s: string) => s

  expect(preferSpecificFormat('formato das atas de treinamento', rows, read)).toEqual(rows.slice(1))
  expect(preferSpecificFormat('formato das atas', rows, read)).toEqual(rows)
  expect(preferSpecificFormat('atas de treinamento', rows, read)).toEqual(rows)
  expect(preferSpecificFormat('formato boletim mensal', rows, read)).toEqual(rows)
})

test('keep a price in the continuation but never assign an unrelated item price', () => {
  const accepts = relevantToQuestion('Quanto custa a manutenção da estufa?')

  expect(accepts('Faço manutenção da estufa na Verde. O valor mensal é 90 reais.')).toBe(true)
  expect(accepts('Faço manutenção da estufa na Verde. O valor da mangueira é 90 reais.')).toBe(
    false,
  )
})

test('a subtype mention without format cannot veto the format-bearing record', () => {
  const lines = [
    'Meus relatórios de visita técnica são às sextas.',
    'Envio relatórios de visita em PDF.',
  ]

  expect(
    preferSpecificFormat('formato dos relatórios de visita técnica', lines, (s) => s),
  ).toContain(lines[1]!)
})
