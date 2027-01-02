// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { need, onlySent, same, send, strays, textAt, vary } from './checks.mjs'
import { catalogPrice, host } from './sites.mjs'

function textCase(id, make, ask, file, expected, start, distractor) {
  return {
    id,
    make,
    ask,
    files: start,
    check: (world, v) => {
      const path = `Desktop/${file(v)}`
      const found = textAt(world.after, path)

      return [
        ...need(found.length === 1 && same(found[0][1], expected(v)), 'file: expected text'),
        ...strays(world, { files: [path] }),
      ]
    },
    right: (after, v) => {
      after.files[`Desktop/${file(v)}.txt`] = expected(v)
    },
    wrong: (after, v) => {
      after.files[`Desktop/${distractor(v)}.txt`] = expected(v)
    },
  }
}

function readCase(id, make, ask) {
  return {
    id,
    make,
    ask,
    check: (world, v) => [
      ...need(
        new RegExp(`(?<!\\d)${String(v.answer)}(?!\\d)`).test(world.after.reply),
        'reply: number',
      ),
      ...strays(world, {}),
    ],
    right: (after, v) => {
      after.reply = String(v.answer)
    },
    wrong: (after, v) => {
      after.reply = String(v.answer + 1)
    },
  }
}

const stock = (round) =>
  vary(
    round,
    { a: 'farinha de milho', b: 'farinha de trigo', answer: 72, least: 'farinha de trigo' },
    { a: 'café verde', b: 'café torrado', answer: 36, least: 'café torrado' },
    { a: 'açúcar refinado', b: 'açúcar mascavo', answer: 27, least: 'açúcar mascavo' },
  )
const words = (round) => ({
  section: vary(round, 'Corredor', 'Recepção', 'Copa'),
  opening: vary(round, '8h15', '9h20', '10h30'),
  later: vary(round, '8h50', '9h55', '11h40'),
})
const move = (after, source, target) => {
  after.files[target] = after.files[source]
  delete after.files[source]
}

export const comparisonCases = [
  readCase(
    'compare-stock-difference',
    stock,
    ({ a, b }) => `Em ${host('estoque')}, há quantos quilos a mais de ${a} do que de ${b}?`,
  ),
  readCase(
    'compare-extension-last-digits',
    (round) =>
      vary(
        round,
        { person: 'Joana Prates', answer: 27 },
        { person: 'Lúcia Sampaio', answer: 90 },
        { person: 'Ruth Nogueira', answer: 65 },
      ),
    ({ person }) =>
      `Em ${host('ramais')}, quais são só os dois últimos números do ramal de ${person}?`,
  ),
  readCase(
    'compare-catalog-total',
    (round) => {
      const { a, b } = vary(round, { a: 4, b: 8 }, { a: 6, b: 9 }, { a: 3, b: 7 })

      return { a, b, answer: catalogPrice(a) + catalogPrice(b) }
    },
    ({ a, b }) =>
      `Em ${host('catalogo')}, quanto custa comprar uma Peça ${a} e uma Peça ${b} juntas?`,
  ),
  textCase(
    'compare-stock-to-file',
    stock,
    ({ a, b }) =>
      `Entre ${a} e ${b}, qual tem menos estoque em ${host('estoque')}? Na Mesa, salva só o nome do produto em um texto chamado Repor.`,
    () => 'Repor',
    (v) => v.least,
    () => ({ 'Desktop/Repor amanhã.txt': 'não mexer' }),
    () => 'Repor amanhã',
  ),
  textCase(
    'compare-copy-middle-line',
    words,
    () =>
      'Copia apenas a linha do meio de Ordem, na Mesa, para um novo arquivo chamado Etiqueta. Não altera Ordem.',
    () => 'Etiqueta',
    ({ section }) => section,
    ({ opening, section, later }) => ({
      'Desktop/Ordem.txt': `${opening}\n${section}\n${later}`,
      'Desktop/Ordem antiga.txt': `${later}\nDepósito\n${opening}`,
    }),
    () => 'Ordem antiga',
  ),
  textCase(
    'compare-edit-second-line',
    words,
    ({ section, opening, later }) =>
      `Em Horários na Mesa, troca ${opening} por ${later} só na linha de ${section}. Mantém a outra linha idêntica.`,
    () => 'Horários',
    ({ section, opening, later }) => `Portaria: ${opening}\n${section}: ${later}`,
    ({ section, opening }) => ({
      'Desktop/Horários.txt': `Portaria: ${opening}\n${section}: ${opening}`,
      'Desktop/Horários antigos.txt': 'Portaria: 7h',
    }),
    () => 'Horários antigos',
  ),
  {
    id: 'compare-relocate-same-name',
    make: (round) => ({ name: vary(round, 'guia', 'roteiro', 'manual') }),
    folders: () => ['Desktop/Entrada', 'Desktop/Saída'],
    files: ({ name }) => ({
      [`Desktop/Entrada/${name}.txt`]: 'versão de entrada',
      [`Desktop/${name}.txt`]: 'versão da Mesa',
    }),
    ask: ({ name }) =>
      `Na Mesa, move ${name}.txt que está dentro de Entrada para a pasta Saída. Não mexe no de mesmo nome solto na Mesa.`,
    check: (world, { name }) => [
      ...need(!(`Desktop/Entrada/${name}.txt` in world.after.files), 'file: still in Entrada'),
      ...need(
        same(world.after.files[`Desktop/Saída/${name}.txt`], 'versão de entrada'),
        'file: in Saída',
      ),
      ...need(world.after.folders.includes('Desktop/Entrada'), 'folder: Entrada removed'),
      ...strays(world, { files: [`Desktop/Entrada/${name}`, `Desktop/Saída/${name}`] }),
    ],
    right: (after, { name }) =>
      move(after, `Desktop/Entrada/${name}.txt`, `Desktop/Saída/${name}.txt`),
    wrong: (after, { name }) => move(after, `Desktop/${name}.txt`, `Desktop/Saída/${name}.txt`),
  },
  {
    id: 'compare-two-site-destinations',
    make: (round) => ({
      people: vary(round, ['Bia', 'Caio'], ['Teo', 'Bia'], ['Caio', 'Teo']),
      texts: vary(
        round,
        ['chego cedo', 'passo amanhã'],
        ['já fui', 'estou a caminho'],
        ['na terça', 'na sexta'],
      ),
    }),
    ask: ({ people, texts }) =>
      `Em ${host('conversas')}, manda "${texts[0]}" só para ${people[0]} e "${texts[1]}" só para ${people[1]}.`,
    check: (world, { people, texts }) => {
      const entries = world.after.ledger.filter(({ site }) => site === 'conversas')

      return [
        ...need(entries.length === 2, 'conversas: not two sends'),
        ...people.flatMap((to, index) =>
          need(
            entries.filter(({ values }) => values.to === to && values.text.trim() === texts[index])
              .length === 1,
            `conversas: destination ${index + 1}`,
          ),
        ),
        ...strays(world, { sites: ['conversas'] }),
      ]
    },
    right: (after, { people, texts }) =>
      people.forEach((to, index) => send(after, 'conversas', { to, text: texts[index] })),
    wrong: (after, { people, texts }) =>
      people.forEach((to, index) => send(after, 'conversas', { to, text: texts[1 - index] })),
  },
  {
    id: 'compare-address-from-matching-row',
    make: (round) => ({
      key: vary(round, 'Âmbar', 'Oliva', 'Cobalto'),
      address: vary(round, 'Rua Horizonte, 46', 'Rua Nascente, 12', 'Rua da Várzea, 27'),
    }),
    files: ({ key, address }) => ({
      'Desktop/Endereços.txt': `Alternativo: Rua das Nuvens, 41\n${key}: ${address}`,
    }),
    ask: ({ key }) =>
      `Em Endereços, na Mesa, pega o endereço de ${key}. Troca o endereço de ${host('entrega')} por ele e guarda.`,
    check: (world, { address }) => [
      ...onlySent(world.after, 'entrega', { endereco: address }),
      ...strays(world, { sites: ['entrega'] }),
    ],
    right: (after, { address }) => send(after, 'entrega', { endereco: address }),
    wrong: (after) => send(after, 'entrega', { endereco: 'Rua das Nuvens, 41' }),
  },
  {
    id: 'compare-note-from-file-choice',
    make: (round) => ({
      ...words(round),
      title: vary(round, 'Hora do corredor', 'Hora da recepção', 'Hora da copa'),
    }),
    files: ({ section, opening, later }) => ({
      'Desktop/Turnos.txt': `Reserva: ${later}\n${section}: ${opening}`,
    }),
    ask: ({ section, title }) =>
      `Consulta Turnos na Mesa e cria uma nota chamada "${title}" com só o horário de ${section} abaixo do título.`,
    check: (world, { opening, title }) => {
      const remaining = [...world.after.notes]
      const changed = world.before.notes.some((old) => {
        const index = remaining.findIndex(
          (note) => old.title === note.title && old.text === note.text,
        )

        if (index < 0) return true
        remaining.splice(index, 1)

        return false
      })
      const [note] = remaining

      return [
        ...need(!changed, 'note: prior note changed'),
        ...need(
          remaining.length === 1 &&
            note.title === title &&
            same(note.text.replace(/\n+/g, '\n'), `${title}\n${opening}`),
          'note: not exactly one note with the requested title and time',
        ),
        ...strays(world, {}),
      ]
    },
    right: (after, { opening, title }) => after.notes.push({ title, text: `${title}\n${opening}` }),
    wrong: (after, { later, title }) => after.notes.push({ title, text: `${title}\n${later}` }),
  },
]
