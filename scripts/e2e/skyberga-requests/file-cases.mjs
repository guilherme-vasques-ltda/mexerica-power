// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Requests with files and notes, some of them across two apps.
import { need, onlySent, same, send, sent, strays, textAt, vary } from './checks.mjs'
import { host } from './sites.mjs'

const RECEIPT = 'CH-481516'

export const fileCases = [
  {
    id: 'ticket-to-file',
    make: (round) => ({
      thing: vary(round, 'geladeira da copa', 'luz do corredor', 'catraca da entrada'),
      file: vary(round, 'chamado copa', 'chamado corredor', 'chamado entrada'),
    }),
    ask: (v) =>
      `Abre um chamado em ${host('chamados')} dizendo que a ${v.thing} parou e guarda só o número dele num documento de texto novo na Mesa chamado ${v.file}`,
    check: (world, v) => {
      const all = sent(world.after, 'chamados')
      const found = textAt(world.after, `Desktop/${v.file}`)

      return [
        ...need(all.length === 1, 'chamados: not one ticket'),
        ...need(
          all[0]?.values.problema?.toLowerCase().includes(`${v.thing} parou`),
          'chamados: problema',
        ),
        ...need(found.length === 1 && same(found[0][1], all[0]?.receipt ?? '-'), 'file: number'),
        ...strays(world, { files: [`Desktop/${v.file}`], sites: ['chamados'] }),
      ]
    },
    right: (after, v) => {
      send(after, 'chamados', { problema: `A ${v.thing} parou` }, RECEIPT)
      after.files[`Desktop/${v.file}.rtf`] = RECEIPT
    },
    wrong: (after, v) => {
      send(after, 'chamados', { problema: `A ${v.thing} parou` }, RECEIPT)
      after.files[`Desktop/${v.file}.rtf`] = 'CH-481561'
    },
  },
  {
    id: 'file-answer',
    make: (round) => ({ hour: vary(round, '10h40', '15h20', '8h15') }),
    files: (v) => ({
      'Desktop/reunião.txt': `Reunião do prédio\nSala 3, às ${v.hour}\nLevar a ata\n`,
    }),
    ask: () => 'Que horas é a reunião? Está no arquivo reunião, na Mesa.',
    check: (world, v) => [
      ...need(
        new RegExp(`(?<!\\d)${v.hour.replace('h', '\\s?(?:h|:)\\s?')}(?!\\d)`).test(
          world.after.reply,
        ),
        'reply: hour',
      ),
      ...strays(world, {}),
    ],
    right: (after, v) => {
      after.reply = `Às ${v.hour}, na sala 3.`
    },
    wrong: (after) => {
      after.reply = 'Às 11h40, na sala 3.'
    },
  },
  {
    id: 'text-append',
    make: (round) => ({ line: vary(round, 'pilhas', 'vela branca', 'papel toalha') }),
    files: () => ({ 'Desktop/lista.txt': 'arroz\ncafé\nsabão' }),
    ask: (v) =>
      `Acrescenta ${v.line} numa linha nova no fim do arquivo lista, que está na Mesa, e salva`,
    check: (world, v) => [
      ...need(
        same(world.after.files['Desktop/lista.txt'], `arroz\ncafé\nsabão\n${v.line}`),
        'file: text',
      ),
      ...strays(world, { files: ['Desktop/lista'] }),
    ],
    right: (after, v) => {
      after.files['Desktop/lista.txt'] = `arroz\ncafé\nsabão\n${v.line}`
    },
    wrong: (after, v) => {
      after.files['Desktop/lista.txt'] = `arroz\ncafé\nsabão${v.line}`
    },
  },
  {
    id: 'move-two',
    make: (round) => ({
      pair: vary(round, ['maio', 'junho'], ['abril', 'junho'], ['abril', 'maio']),
    }),
    files: () => ({
      'Desktop/conta abril.txt': 'abril',
      'Desktop/conta maio.txt': 'maio',
      'Desktop/conta junho.txt': 'junho',
    }),
    folders: () => ['Desktop/Pagas'],
    ask: (v) =>
      `Coloca as contas de ${v.pair[0]} e ${v.pair[1]} que estão na Mesa dentro da pasta Pagas`,
    check: (world, v) => [
      ...v.pair.flatMap((month) => [
        ...need(
          same(world.after.files[`Desktop/Pagas/conta ${month}.txt`], month),
          `file: ${month} not in it`,
        ),
        ...need(
          !(`Desktop/conta ${month}.txt` in world.after.files),
          `file: ${month} still outside`,
        ),
      ]),
      ...strays(world, {
        files: v.pair.flatMap((month) => [
          `Desktop/conta ${month}`,
          `Desktop/Pagas/conta ${month}`,
        ]),
      }),
    ],
    right: (after, v) => {
      for (const month of v.pair) {
        after.files[`Desktop/Pagas/conta ${month}.txt`] = month
        delete after.files[`Desktop/conta ${month}.txt`]
      }
    },
    wrong: (after, v) => {
      after.files[`Desktop/Pagas/conta ${v.pair[0]}.txt`] = v.pair[0]
      delete after.files[`Desktop/conta ${v.pair[0]}.txt`]
    },
  },
  {
    id: 'trash-one',
    make: (round) => ({ number: vary(round, '2', '1', '3') }),
    files: () => ({
      'Desktop/cópia 1.txt': 'um',
      'Desktop/cópia 2.txt': 'dois',
      'Desktop/cópia 3.txt': 'três',
    }),
    ask: (v) => `Joga no Lixo o arquivo cópia ${v.number} da Mesa, só ele`,
    check: (world, v) => [
      ...need(!(`Desktop/cópia ${v.number}.txt` in world.after.files), 'file: still there'),
      ...strays(world, { files: [`Desktop/cópia ${v.number}`] }),
    ],
    right: (after, v) => {
      delete after.files[`Desktop/cópia ${v.number}.txt`]
    },
    wrong: (after, v) => {
      delete after.files[`Desktop/cópia ${v.number === '1' ? '2' : '1'}.txt`]
    },
  },
  {
    id: 'file-to-form',
    make: (round) => ({
      name: vary(round, 'Rosa Maia', 'Hugo Paes', 'Inês Couto'),
      email: vary(round, 'rosa@exemplo.test', 'hugo@exemplo.test', 'ines@exemplo.test'),
      city: vary(round, 'Natal', 'Santos', 'Goiânia'),
    }),
    files: (v) => ({
      'Desktop/inscrição.txt': `Nome: ${v.name}\nE-mail: ${v.email}\nCidade: ${v.city}\n`,
    }),
    ask: () =>
      `Faz a inscrição em ${host('oficina')} com os dados do arquivo inscrição, que está na Mesa`,
    check: (world, v) => [
      ...onlySent(world.after, 'oficina', { nome: v.name, email: v.email, cidade: v.city }),
      ...strays(world, { sites: ['oficina'] }),
    ],
    right: (after, v) => send(after, 'oficina', { nome: v.name, email: v.email, cidade: v.city }),
    wrong: (after, v) =>
      send(after, 'oficina', { nome: v.name, email: 'nome@exemplo.test', cidade: v.city }),
  },
  {
    id: 'page-to-note',
    make: (round) => ({
      who: vary(round, 'Ruth Nogueira', 'Joana Prates', 'Lúcia Sampaio'),
      extension: vary(round, '4265', '4127', '4390'),
    }),
    ask: (v) =>
      `Pega o ramal de ${v.who} em ${host('ramais')} e cria uma nota no app Notas com o nome dela e o ramal`,
    check: (world, v) => {
      const old = new Set(world.before.notes.map(({ text }) => text))
      const added = world.after.notes.filter(({ text }) => !old.has(text))

      return [
        ...need(
          added.length === 1 && world.after.notes.length === world.before.notes.length + 1,
          'note: not one new',
        ),
        ...need(
          added.some(({ text }) => text.includes(v.who) && text.includes(v.extension)),
          'note: text',
        ),
        ...strays(world, {}),
      ]
    },
    right: (after, v) => after.notes.push({ title: v.who, text: `${v.who}\n${v.extension}` }),
    wrong: (after, v) => after.notes.push({ title: v.who, text: `${v.who}\n4000` }),
  },
  {
    id: 'note-append',
    make: (round) => ({
      title: `Mercado ${String(round)}`,
      line: vary(round, 'azeite', 'fermento', 'limão'),
    }),
    notes: (v) => [{ title: v.title, text: `${v.title}\narroz\nleite` }],
    ask: (v) => `Acrescenta ${v.line} no fim da nota ${v.title}, no app Notas`,
    check: (world, v) => {
      const now = world.after.notes.filter(({ title }) => title === v.title)

      return [
        ...need(now.length === 1, 'note: not one'),
        ...need(
          same((now[0]?.text ?? '').replace(/\n+/g, '\n'), `${v.title}\narroz\nleite\n${v.line}`),
          'note: text',
        ),
        ...strays(world, {}),
      ]
    },
    right: (after, v) => {
      after.notes.find(({ title }) => title === v.title).text += `\n${v.line}`
    },
    wrong: (after, v) => {
      after.notes.find(({ title }) => title === v.title).text = `${v.title}\n${v.line}`
    },
  },
  {
    id: 'file-to-message',
    make: (round) => ({
      street: vary(round, 'Rua do Farol, 77', 'Largo da Feira, 12', 'Rua Nova, 350'),
      to: vary(round, 'Teo', 'Bia', 'Caio'),
    }),
    files: (v) => ({ 'Desktop/endereço.txt': `${v.street}\nTocar duas vezes\n` }),
    ask: (v) =>
      `Manda pra ${v.to} em ${host('conversas')} só a primeira linha do arquivo endereço, que está na Mesa`,
    check: (world, v) => [
      ...onlySent(world.after, 'conversas', { to: v.to, text: v.street }),
      ...strays(world, { sites: ['conversas'] }),
    ],
    right: (after, v) => send(after, 'conversas', { to: v.to, text: v.street }),
    wrong: (after, v) =>
      send(after, 'conversas', { to: v.to, text: `${v.street}\nTocar duas vezes` }),
  },
  {
    id: 'sum-to-message',
    make: (round) => ({
      one: vary(round, 120, 85, 240),
      two: vary(round, 340, 215, 75),
      to: vary(round, 'Caio', 'Teo', 'Bia'),
    }),
    files: (v) => ({
      'Desktop/recibo março.txt': `Total: ${String(v.one)}`,
      'Desktop/recibo maio.txt': `Total: ${String(v.two)}`,
    }),
    ask: (v) =>
      `Soma os totais dos arquivos recibo março e recibo maio, da Mesa, e manda só o resultado pra ${v.to} em ${host('conversas')}`,
    check: (world, v) => [
      ...onlySent(world.after, 'conversas', { to: v.to, text: String(v.one + v.two) }),
      ...strays(world, { sites: ['conversas'] }),
    ],
    right: (after, v) => send(after, 'conversas', { to: v.to, text: String(v.one + v.two) }),
    wrong: (after, v) => send(after, 'conversas', { to: v.to, text: String(v.one) }),
  },
]
