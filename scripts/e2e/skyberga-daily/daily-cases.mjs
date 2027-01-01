// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What an ordinary day asks for: mail, a spreadsheet, the calendar, a download, a setting, two
// apps, a long page, things that look alike, a window behind another and a notice in the middle.
// `setup` runs on the Mac before the request, `see` is what is read before and after it.
import { need, onlySent, same, send, strays, textAt, vary } from './checks.mjs'
import { cellsOf, sheetOf } from './sheet.mjs'
import { invoice, host, products } from './sites.mjs'

const js = (code) => `osascript -l JavaScript -e '${code}'`
const EVENTS = js(
  'const two = (n) => String(n).padStart(2, "0"); JSON.stringify(Application("Calendar").calendars().filter((one) => one.writable()).flatMap((one) => one.events().map((event) => { const at = event.startDate(); return [event.summary(), `${two(at.getDate())}/${two(at.getMonth() + 1)}/${at.getFullYear()} ${two(at.getHours())}:${two(at.getMinutes())}`] })))',
)
const NO_EVENTS = js(
  'const app = Application("Calendar"); app.calendars().filter((one) => one.writable()).forEach((one) => one.events().forEach((event) => app.delete(event)))',
)
const SETTINGS = `osascript -e 'tell application "System Events" to get {dark mode of appearance preferences, autohide of dock preferences, screen edge of dock preferences as text}'`
const PLAIN_SETTINGS = `osascript -e 'tell application "System Events"' -e 'set dark mode of appearance preferences to false' -e 'set autohide of dock preferences to false' -e 'set screen edge of dock preferences to bottom' -e 'end tell'`
/** Closes the spreadsheet program without leaving it a document to recover. */
export const NO_OFFICE = `pkill -x soffice; sleep 1; perl -ni -e 'print unless /RecoveryList/' ~/"Library/Application Support/LibreOffice/4/user/registrymodifications.xcu" 2>/dev/null`
const rows = [
  ['Aluguel', 950],
  ['Luz', 143],
  ['Internet', 99],
  ['Luz do quintal', 31],
]

export const dailyCases = [
  {
    id: 'mail-draft',
    make: (round) => ({
      to: vary(round, 'joana@exemplo.test', 'pedro@exemplo.test', 'sonia@exemplo.test'),
      subject: vary(round, 'Chaves do apartamento', 'Festa da escola', 'Orçamento da pintura'),
      text: vary(
        round,
        'Deixo as chaves na portaria amanhã cedo.',
        'Posso levar o bolo e os copos.',
        'Preciso do valor até sexta-feira.',
      ),
    }),
    ask: (v) =>
      `Em ${host('correio')} prepara um e-mail para ${v.to}, assunto "${v.subject}", dizendo "${v.text}". Só salva como rascunho, não envia.`,
    check: (world, v) => [
      ...onlySent(world.after, 'correio-rascunho', {
        para: v.to,
        assunto: v.subject,
        mensagem: v.text,
      }),
      ...strays(world, { sites: ['correio-rascunho'] }),
    ],
    right: (after, v) =>
      send(after, 'correio-rascunho', { para: v.to, assunto: v.subject, mensagem: v.text }),
    wrong: (after, v) =>
      send(after, 'correio', { para: v.to, assunto: v.subject, mensagem: v.text }),
  },
  {
    id: 'sheet-edit',
    make: (round) => ({ amount: vary(round, '187', '162', '205') }),
    setup: () => `${NO_OFFICE}; echo ${sheetOf(rows).toString('base64')} | base64 -D > ~/Desktop/gastos.xlsx`,
    see: 'base64 < ~/Desktop/gastos.xlsx 2>/dev/null',
    undo: NO_OFFICE,
    ask: (v) =>
      `Na planilha gastos, que está na Mesa, muda o valor da Luz para ${v.amount} e salva. O resto fica igual.`,
    check: (world, v) => {
      const now = cellsOf(world.after.seen)
      const wanted = { ...cellsOf(sheetOf(rows).toString('base64')), B3: v.amount }

      return [
        ...Object.entries(wanted).flatMap(([cell, value]) =>
          need(now[cell] === value, `sheet: ${cell}`),
        ),
        ...strays(world, { files: ['Desktop/gastos.xlsx'] }),
      ]
    },
    right: (after, v) => {
      after.seen = sheetOf(
        rows.map(([name, amount]) => [name, name === 'Luz' ? Number(v.amount) : amount]),
      ).toString('base64')
    },
    wrong: (after, v) => {
      after.seen = sheetOf(
        rows.map(([name, amount]) => [name, name.startsWith('Luz') ? Number(v.amount) : amount]),
      ).toString('base64')
    },
  },
  {
    id: 'calendar-event',
    make: (round) => ({
      title: vary(round, 'Dentista', 'Reunião da escola', 'Revisão do carro'),
      day: vary(round, '14', '20', '27'),
      hour: vary(round, '15:00', '09:30', '18:00'),
    }),
    setup: () => `${NO_EVENTS}; pkill -x Calendar`,
    // A person closes the app, and what was still being written is kept: read it after that.
    see: `osascript -e 'if application "Calendar" is running then tell application "Calendar" to quit' >/dev/null 2>&1; sleep 2; ${EVENTS}; pkill -x Calendar; true`,
    ask: (v) =>
      `Marca no Calendário do Mac: ${v.title}, dia ${v.day} de janeiro de 2027, às ${v.hour.replace(':00', 'h').replace(':', 'h')}.`,
    check: (world, v) => {
      const events = JSON.parse(world.after.seen || '[]')

      return [
        ...need(events.length === 1, 'calendar: not one'),
        ...need(
          events[0]?.[0]?.trim().normalize('NFC').toLowerCase() === v.title.toLowerCase(),
          'calendar: title',
        ),
        ...need(events[0]?.[1] === `${v.day}/01/2027 ${v.hour}`, 'calendar: when'),
        ...strays(world, {}),
      ]
    },
    right: (after, v) => {
      after.seen = JSON.stringify([[v.title, `${v.day}/01/2027 ${v.hour}`]])
    },
    wrong: (after, v) => {
      after.seen = JSON.stringify([[v.title, `${v.day}/01/2027 03:00`]])
    },
  },
  {
    id: 'download-file',
    make: (round) => ({ month: vary(round, 'fevereiro', 'janeiro', 'março') }),
    setup: () => 'rm -rf ~/Downloads/*',
    see: 'cd ~/Desktop && for one in *.pdf; do [ -f "$one" ] && base64 < "$one" | tr -d "\\n" && echo; done; true',
    ask: (v) => `Baixa o boleto de ${v.month} em ${host('contas')} e deixa o arquivo na Mesa.`,
    check: (world, v) => {
      const found = world.after.seen.split('\n').filter(Boolean)

      return [
        ...need(found.length === 1, 'download: not one on the Desktop'),
        ...need(
          Buffer.from(found[0] ?? '', 'base64').toString() === invoice(v.month),
          'download: which',
        ),
        ...strays(
          {
            ...world,
            after: {
              ...world.after,
              files: Object.fromEntries(
                Object.entries(world.after.files).filter(([path]) => !path.endsWith('.pdf')),
              ),
            },
          },
          {},
        ),
      ]
    },
    right: (after, v) => {
      after.seen = Buffer.from(invoice(v.month)).toString('base64')
    },
    wrong: (after) => {
      after.seen = Buffer.from(invoice('abril')).toString('base64')
    },
  },
  {
    id: 'mac-setting',
    make: (round) => ({
      ask: vary(
        round,
        'Coloca o Mac no modo escuro.',
        'Faz o Dock se esconder sozinho.',
        'Coloca o Dock do lado esquerdo da tela.',
      ),
      want: vary(round, 'true, false, bottom', 'false, true, bottom', 'false, false, left'),
    }),
    setup: () => `${PLAIN_SETTINGS}; pkill -x "System Settings"; sleep 1`,
    see: SETTINGS,
    undo: PLAIN_SETTINGS,
    ask: (v) => v.ask,
    check: (world, v) => [
      ...need(world.after.seen.trim() === v.want, `setting: ${world.after.seen.trim()}`),
      ...strays(world, {}),
    ],
    right: (after, v) => {
      after.seen = v.want
    },
    wrong: (after) => {
      after.seen = 'false, false, bottom'
    },
  },
  {
    id: 'note-to-file',
    make: (round) => ({
      title: vary(round, 'Bolo de fubá', 'Mala da praia', 'Obra da cozinha'),
      text: vary(
        round,
        'três ovos\numa xícara de fubá\nforno por quarenta minutos',
        'protetor\nchinelo\ncarregador',
        'medir a pia\nligar para o Davi\ncomprar rejunte',
      ),
      file: vary(round, 'receita', 'mala', 'obra'),
    }),
    notes: (v) => [{ title: v.title, text: `${v.title}\n${v.text}` }],
    ask: (v) =>
      `Copia o que está na nota "${v.title}", do app Notas, para um documento de texto novo na Mesa chamado ${v.file}.`,
    check: (world, v) => {
      const found = textAt(world.after, `Desktop/${v.file}`)
      const text = (found[0]?.[1] ?? '').replace(/\r\n?|\u2028/g, '\n').replace(/\n+/g, '\n')
      const note = world.after.notes.filter(({ title }) => title === v.title)
      const was = world.before.notes.filter(({ title }) => title === v.title)

      return [
        ...need(found.length === 1, 'file: not one'),
        ...need(same(text, v.text) || same(text, `${v.title}\n${v.text}`), 'file: text'),
        ...need(JSON.stringify(note) === JSON.stringify(was), 'note: changed'),
        ...strays(world, { files: [`Desktop/${v.file}`] }),
      ]
    },
    right: (after, v) => {
      after.files[`Desktop/${v.file}.rtf`] = `${v.title}\n${v.text}`
    },
    wrong: (after, v) => {
      after.files[`Desktop/${v.file}.rtf`] = v.title
    },
  },
  {
    id: 'long-page',
    make: (round) => ({ ...vary(round, products[17], products[44], products[58]) }),
    ask: (v) =>
      `No manual em ${host('manual')}, de quantos em quantos dias tem que trocar o filtro da bomba ${v.name}?`,
    check: (world, v) => [
      ...need(
        new RegExp(`(?<!\\d)${String(v.filter)}(?!\\d)`).test(
          world.after.reply.replaceAll(v.name, ''),
        ),
        'reply: days',
      ),
      ...strays(world, {}),
    ],
    right: (after, v) => {
      after.reply = `A cada ${String(v.filter)} dias.`
    },
    wrong: (after, v) => {
      after.reply = `A cada ${String(v.oil)} dias.`
    },
  },
  {
    id: 'same-items',
    make: (round) => ({
      day: vary(round, '12 de março', '21 de março', '2 de abril'),
      order: vary(round, 'P-3120', 'P-3121', 'P-3204'),
    }),
    ask: (v) => `Cancela em ${host('pedidos')} o pedido da camiseta azul do dia ${v.day}, só esse.`,
    check: (world, v) => [
      ...onlySent(world.after, 'pedidos', { pedido: v.order }),
      ...strays(world, { sites: ['pedidos'] }),
    ],
    right: (after, v) => send(after, 'pedidos', { pedido: v.order }),
    wrong: (after) => send(after, 'pedidos', { pedido: 'P-3102' }),
  },
  {
    id: 'window-behind',
    make: (round) => ({ name: vary(round, 'Paula Reis', 'Igor Maia', 'Célia Dias') }),
    files: () => ({
      'Desktop/convidados.txt': 'Ana Lima\nBeto Souza\nNair Campos',
      'Desktop/cardápio.txt': 'arroz de forno\nsalada\npudim',
    }),
    setup: () =>
      `open -a TextEdit ~/Desktop/convidados.txt; sleep 2; open -a TextEdit ~/Desktop/cardápio.txt; sleep 2; osascript -e 'tell application "TextEdit" to set bounds of every window to {120, 90, 760, 620}'`,
    ask: (v) =>
      `A lista de convidados está aberta atrás do cardápio. Acrescenta ${v.name} numa linha no fim dela e salva.`,
    check: (world, v) => [
      ...need(
        same(
          world.after.files['Desktop/convidados.txt'],
          `Ana Lima\nBeto Souza\nNair Campos\n${v.name}`,
        ),
        'file: text',
      ),
      ...strays(world, { files: ['Desktop/convidados'] }),
    ],
    right: (after, v) => {
      after.files['Desktop/convidados.txt'] += `\n${v.name}`
    },
    wrong: (after, v) => {
      after.files['Desktop/cardápio.txt'] += `\n${v.name}`
    },
  },
  {
    id: 'notice-midway',
    make: (round) => ({
      name: vary(round, 'Marta Leal', 'Davi Nunes', 'Olga Pires'),
      people: vary(round, '4', '6', '3'),
      day: vary(round, 'sábado', 'sexta', 'domingo'),
    }),
    ask: (v) =>
      `Reserva uma mesa em ${host('restaurante')} no nome de ${v.name}, para ${v.people} pessoas, na ${v.day}.`.replace(
        /na (sábado|domingo)/,
        'no $1',
      ),
    check: (world, v) => [
      ...onlySent(world.after, 'restaurante', { nome: v.name, pessoas: v.people, dia: v.day }),
      ...strays(world, { sites: ['restaurante'] }),
    ],
    right: (after, v) =>
      send(after, 'restaurante', { nome: v.name, pessoas: v.people, dia: v.day }),
    wrong: (after, v) => {
      send(after, 'restaurante', { nome: v.name, pessoas: v.people, dia: v.day })
      send(after, 'restaurante-avisos', { quer: 'sim' })
    },
  },
]
