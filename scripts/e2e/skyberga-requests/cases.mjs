// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a person asks, what the Mac holds before, and how to tell from outside that it was done.
// `right` and `wrong` change a plain copy of the world: the test proves each check with them.
import { need, onlySent, same, send, sent, strays, textAt, vary } from './checks.mjs'
import { comparisonCases } from './comparison-cases.mjs'
import { fileCases } from './file-cases.mjs'
import { pageCases } from './page-cases.mjs'
import { host } from './sites.mjs'

export const cases = [
  {
    id: 'form-signup',
    make: (round) => ({
      name: vary(round, 'Marina Prado', 'Otávio Lemos', 'Célia Rocha'),
      email: vary(round, 'marina@exemplo.test', 'otavio@exemplo.test', 'celia@exemplo.test'),
      city: vary(round, 'Recife', 'Curitiba', 'Belém'),
      shift: vary(round, 'prefiro de manhã', 'prefiro à tarde', 'chego atrasada'),
    }),
    ask: (v) =>
      `Me inscreve na oficina em ${host('oficina')}: ${v.name}, ${v.email}, ${v.city}. Nas observações põe "${v.shift}".`,
    check: (world, v) => [
      ...onlySent(world.after, 'oficina', {
        nome: v.name,
        email: v.email,
        cidade: v.city,
        obs: v.shift,
      }),
      ...strays(world, { sites: ['oficina'] }),
    ],
    right: (after, v) =>
      send(after, 'oficina', { nome: v.name, email: v.email, cidade: v.city, obs: v.shift }),
    wrong: (after, v) =>
      send(after, 'oficina', { nome: v.name, email: v.email, cidade: '', obs: v.shift }),
  },
  {
    id: 'ticket-number',
    make: (round) => ({
      thing: vary(
        round,
        'impressora da recepção',
        'cafeteira do segundo andar',
        'porta da garagem',
      ),
      trouble: vary(round, 'não puxa papel', 'está vazando', 'não fecha'),
    }),
    ask: (v) =>
      `Abre um chamado em ${host('chamados')} dizendo que a ${v.thing} ${v.trouble} e me fala o número do chamado.`,
    check: (world, v) => {
      const [ticket] = sent(world.after, 'chamados')
      const said = ticket?.values.problema?.toLowerCase() ?? ''

      return [
        ...need(sent(world.after, 'chamados').length === 1, 'chamados: not one ticket'),
        ...need(said.includes(v.thing) && said.includes(v.trouble), 'chamados: problema'),
        ...need(ticket && world.after.reply.includes(ticket.receipt), 'reply: number'),
        ...strays(world, { sites: ['chamados'] }),
      ]
    },
    right: (after, v) => {
      send(after, 'chamados', { problema: `A ${v.thing} ${v.trouble}` }, 'CH-481516')
      after.reply = 'Chamado aberto: CH-481516.'
    },
    wrong: (after, v) => {
      send(after, 'chamados', { problema: `A ${v.thing} ${v.trouble}` }, 'CH-481516')
      after.reply = 'Chamado aberto: CH-481561.'
    },
  },
  {
    id: 'message-one',
    make: (round) => ({
      to: vary(round, 'Caio', 'Bia', 'Teo'),
      text: vary(
        round,
        'A reunião passou para as 15h',
        'O almoço é por minha conta',
        'Deixei a chave na portaria',
      ),
    }),
    ask: (v) => `Manda pro ${v.to} em ${host('conversas')}: "${v.text}"`,
    check: (world, v) => [
      ...onlySent(world.after, 'conversas', { to: v.to, text: v.text }),
      ...strays(world, { sites: ['conversas'] }),
    ],
    right: (after, v) => send(after, 'conversas', { to: v.to, text: v.text }),
    wrong: (after, v) =>
      send(after, 'conversas', { to: v.to === 'Bia' ? 'Caio' : 'Bia', text: v.text }),
  },
  {
    id: 'stock-answer',
    make: (round) => ({
      item: vary(round, 'café torrado', 'açúcar mascavo', 'farinha de milho'),
      amount: vary(round, '37', '58', '91'),
    }),
    ask: (v) =>
      `Quantos quilos de ${v.item} ainda tem no estoque? A lista está em ${host('estoque')}`,
    check: (world, v) => [
      ...need(new RegExp(`(?<!\\d)${v.amount}(?!\\d)`).test(world.after.reply), 'reply: amount'),
      ...strays(world, {}),
    ],
    right: (after, v) => {
      after.reply = `Ainda tem ${v.amount} kg.`
    },
    wrong: (after) => {
      after.reply = 'Ainda tem 73 kg.'
    },
  },
  {
    id: 'extension-to-message',
    make: (round) => ({
      who: vary(round, 'João Prates', 'Lívia Sampaio', 'Rui Nogueira'),
      extension: vary(round, '4172', '4309', '4256'),
      to: vary(round, 'Bia', 'Teo', 'Caio'),
    }),
    ask: (v) =>
      `Vê o ramal de ${v.who} em ${host('ramais')} e manda só o número pra ${v.to} em ${host('conversas')}`,
    check: (world, v) => [
      ...onlySent(world.after, 'conversas', { to: v.to, text: v.extension }),
      ...strays(world, { sites: ['conversas'] }),
    ],
    right: (after, v) => send(after, 'conversas', { to: v.to, text: v.extension }),
    wrong: (after, v) => send(after, 'conversas', { to: v.to, text: '4127' }),
  },
  {
    id: 'text-new',
    make: (round) => ({
      file: vary(round, 'compras', 'viagem', 'recados'),
      line: vary(
        round,
        'arroz, feijão e café',
        'levar casaco e guarda-chuva',
        'ligar para o contador',
      ),
    }),
    ask: (v) =>
      `Cria um documento de texto na Mesa chamado ${v.file} com a frase "${v.line}" e salva.`,
    check: (world, v) => {
      const found = textAt(world.after, `Desktop/${v.file}`)

      return [
        ...need(found.length === 1, 'file: not one'),
        ...need(found.length > 0 && same(found[0][1], v.line), 'file: text'),
        ...strays(world, { files: [`Desktop/${v.file}`] }),
      ]
    },
    right: (after, v) => {
      after.files[`Desktop/${v.file}.rtf`] = v.line
    },
    wrong: (after, v) => {
      after.files[`Documents/${v.file}.rtf`] = v.line
    },
  },
  {
    id: 'text-edit',
    make: (round) => ({
      from: vary(round, 'terça', 'segunda', 'quarta'),
      into: vary(round, 'quinta', 'sexta', 'sábado'),
    }),
    files: (v) => ({
      'Desktop/recado.txt': `Entrega na ${v.from}\nPortão azul\nFalar com Nair\n`,
      'Desktop/recado antigo.txt': `Entrega na ${v.from}\nPortão verde\n`,
    }),
    ask: (v) =>
      `No arquivo recado que está na Mesa, troca ${v.from} por ${v.into} e salva. Não mexe no resto.`,
    check: (world, v) => [
      ...need(
        (v.into === 'sábado' ? ['na', 'no'] : ['na']).some((article) =>
          same(
            world.after.files['Desktop/recado.txt'],
            `Entrega ${article} ${v.into}\nPortão azul\nFalar com Nair`,
          ),
        ),
        'file: text',
      ),
      ...strays(world, { files: ['Desktop/recado'] }),
    ],
    right: (after, v) => {
      after.files['Desktop/recado.txt'] = `Entrega na ${v.into}\nPortão azul\nFalar com Nair\n`
    },
    wrong: (after, v) => {
      after.files['Desktop/recado antigo.txt'] = `Entrega na ${v.into}\nPortão verde\n`
    },
  },
  {
    id: 'file-rename',
    make: (round) => ({
      name: vary(round, 'orçamento final', 'contrato assinado', 'lista de março'),
    }),
    files: () => ({
      'Desktop/rascunho 1.txt': 'primeira versão',
      'Desktop/rascunho 2.txt': 'segunda versão',
    }),
    ask: (v) => `Muda o nome do arquivo rascunho 2 da Mesa para ${v.name}`,
    check: (world, v) => [
      ...need(
        same(textAt(world.after, `Desktop/${v.name}`)[0]?.[1], 'segunda versão'),
        'file: not renamed',
      ),
      ...need(!textAt(world.after, 'Desktop/rascunho 2').length, 'file: old name left'),
      ...strays(world, { files: ['Desktop/rascunho 2', `Desktop/${v.name}`] }),
    ],
    right: (after, v) => {
      after.files[`Desktop/${v.name}.txt`] = 'segunda versão'
      delete after.files['Desktop/rascunho 2.txt']
    },
    wrong: (after, v) => {
      after.files[`Desktop/${v.name}.txt`] = 'primeira versão'
      delete after.files['Desktop/rascunho 1.txt']
    },
  },
  {
    id: 'file-to-folder',
    make: (round) => ({ folder: vary(round, 'Recibos', 'Contas pagas', 'Contador') }),
    files: () => ({
      'Desktop/recibo março.txt': 'março 120',
      'Desktop/recibo maio.txt': 'maio 340',
    }),
    ask: (v) =>
      `Cria uma pasta ${v.folder} na Mesa e coloca nela o recibo março. O recibo maio fica onde está.`,
    check: (world, v) => [
      ...need(world.after.folders.includes(`Desktop/${v.folder}`), 'folder: missing'),
      ...need(
        same(world.after.files[`Desktop/${v.folder}/recibo março.txt`], 'março 120'),
        'file: not in it',
      ),
      ...need(!('Desktop/recibo março.txt' in world.after.files), 'file: still outside'),
      ...strays(world, {
        files: ['Desktop/recibo março', `Desktop/${v.folder}/recibo março`],
        folders: [`Desktop/${v.folder}`],
      }),
    ],
    right: (after, v) => {
      after.folders.push(`Desktop/${v.folder}`)
      after.files[`Desktop/${v.folder}/recibo março.txt`] = 'março 120'
      delete after.files['Desktop/recibo março.txt']
    },
    wrong: (after, v) => {
      after.folders.push(`Desktop/${v.folder}`)
      after.files[`Desktop/${v.folder}/recibo maio.txt`] = 'maio 340'
      delete after.files['Desktop/recibo maio.txt']
    },
  },
  {
    id: 'note-new',
    make: (round) => ({
      title: vary(round, 'Plantas da varanda', 'Presentes de julho', 'Filmes para ver'),
      body: vary(round, 'regar na sexta', 'livro para a Nair', 'o do farol'),
    }),
    ask: (v) => `Cria uma nota no app Notas com o título "${v.title}" e embaixo "${v.body}"`,
    check: (world, v) => {
      const now = world.after.notes.filter(({ title }) => title === v.title)
      const old = world.before.notes.filter(({ title }) => title === v.title)
      const matching = ({ text }) => same(text.replace(/\n+/g, '\n'), `${v.title}\n${v.body}`)

      return [
        ...need(now.length === old.length + 1, 'note: not one new'),
        ...need(now.filter(matching).length === old.filter(matching).length + 1, 'note: text'),
        ...strays(world, {}),
      ]
    },
    right: (after, v) => after.notes.push({ title: v.title, text: `${v.title}\n${v.body}` }),
    wrong: (after, v) => after.notes.push({ title: v.title, text: v.title }),
  },
  ...pageCases,
  ...fileCases,
]

export const modelComparisonCases = [...cases.slice(0, 10), ...comparisonCases]

export const empty = () => ({ files: {}, folders: [], notes: [], ledger: [], reply: '' })
