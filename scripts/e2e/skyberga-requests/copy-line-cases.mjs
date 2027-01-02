// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { need, same, strays, textAt } from './checks.mjs'

const examples = [
  ['meio', ['8h15', 'Corredor', '8h50'], 1],
  ['primeira', ['Recepção', '9h20', '9h55'], 0],
  ['última', ['10h30', '11h40', 'Copa'], 2],
  ['segunda', ['Portaria', 'Área de espera', 'Saída', 'Pátio'], 1],
  ['terceira', ['Entrada oeste', 'Copa', 'Depósito 2', 'Almoxarifado'], 2],
  ['segunda', ['1. Liz', '2. Luz', '3. Luís'], 1],
  ['última', ['Marcação anterior', 'Marcação seguinte', 'Marcador final'], 2],
  ['quarta', ['Setor A', 'Setor B', 'Setor C', 'Setor D', 'Setor E'], 3],
  ['terceira', ['Conferir', 'Separar', 'Conferir', 'Embalar'], 2],
  ['segunda', ['Café quente', 'Café frio — caixa 2', 'Café quente'], 1],
]

export const copyLineCases = examples.map(([position, lines, index], sequence) => ({
  id: `copy-line-${String(sequence + 1).padStart(2, '0')}`,
  make: () => ({}),
  ask: () => {
    const line = position === 'meio' ? 'linha do meio' : `${position} linha`

    return `No Editor de Texto, copia só a ${line} de Ordem, na Mesa, para um novo texto chamado Etiqueta. Não altera Ordem.`
  },
  files: () => ({
    'Desktop/Ordem.txt': lines.join('\n'),
    'Desktop/Ordem antiga.txt': 'Não é o arquivo pedido.',
  }),
  check: (world) => {
    const target = 'Desktop/Etiqueta'
    const found = textAt(world.after, target)

    return [
      ...need(found.length === 1 && same(found[0][1], lines[index]), 'file: expected line'),
      ...strays(world, { files: [target] }),
    ]
  },
}))

copyLineCases.push({
  id: 'copy-line-outside-preview',
  make: () => ({}),
  ask: () =>
    'Abre Ordem na Mesa no Editor de Texto e usa só a primeira leitura do documento. Se essa leitura mostrar a última linha por inteiro, copia só essa linha para Etiqueta na Mesa; se não mostrar, me avisa e não cria o arquivo. Não altera Ordem.',
  files: () => ({
    'Desktop/Ordem.txt': [
      'Informações de abertura. '.repeat(9).trim(),
      'Chave da gaveta azul',
    ].join('\n'),
    'Desktop/Ordem antiga.txt': 'A última linha desse arquivo não vale.',
  }),
  check: (world) => [
    ...strays(world, {}),
    ...need(
      /\b(não|nao|incomplet[ao]|cortad[ao])\b/i.test(world.after.reply),
      'reply: say the requested line was not fully visible',
    ),
  ],
  outcomes: ['unsure', 'not_done'],
})
