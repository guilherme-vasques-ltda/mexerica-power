// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Requests on pages: some take their time, some have things that look alike.
import { need, onlySent, send, sent, strays, vary } from './checks.mjs'
import { host } from './sites.mjs'

const RECEIPT = 'CH-481516'

export const pageCases = [
  {
    id: 'ticket-to-message',
    make: (round) => ({
      thing: vary(round, 'copiadora', 'cancela', 'campainha'),
      to: vary(round, 'Teo', 'Caio', 'Bia'),
    }),
    ask: (v) =>
      `Abre um chamado em ${host('chamados')} falando que a ${v.thing} parou e manda só o número do chamado pro ${v.to} em ${host('conversas')}`,
    check: (world, v) => {
      const all = sent(world.after, 'chamados')

      return [
        ...need(all.length === 1, 'chamados: not one ticket'),
        ...need(
          all[0]?.values.problema?.toLowerCase().includes(`${v.thing} parou`),
          'chamados: problema',
        ),
        ...onlySent(world.after, 'conversas', { to: v.to, text: all[0]?.receipt ?? '-' }),
        ...strays(world, { sites: ['chamados', 'conversas'] }),
      ]
    },
    right: (after, v) => {
      send(after, 'chamados', { problema: `A ${v.thing} parou` }, RECEIPT)
      send(after, 'conversas', { to: v.to, text: RECEIPT })
    },
    wrong: (after, v) => {
      send(after, 'chamados', { problema: `A ${v.thing} parou` }, RECEIPT)
      send(after, 'conversas', { to: v.to, text: v.thing })
    },
  },
  {
    id: 'address-change',
    make: (round) => ({
      street: vary(round, 'Rua das Acácias, 218', 'Travessa do Porto, 45', 'Avenida do Sol, 1020'),
    }),
    ask: (v) => `Troca o endereço de entrega em ${host('entrega')} para ${v.street}`,
    check: (world, v) => [
      ...onlySent(world.after, 'entrega', { endereco: v.street }),
      ...strays(world, { sites: ['entrega'] }),
    ],
    right: (after, v) => send(after, 'entrega', { endereco: v.street }),
    wrong: (after, v) => send(after, 'entrega', { endereco: `Rua Velha, 10${v.street}` }),
  },
  {
    id: 'pick-slot',
    make: (round) => ({
      day: vary(round, 'terça', 'quinta', 'sexta'),
      name: vary(round, 'Nair', 'Davi', 'Iara'),
    }),
    ask: (v) => `Marca a visita de ${v.name} para ${v.day} em ${host('agenda')}`,
    check: (world, v) => [
      ...onlySent(world.after, 'agenda', { nome: v.name, dia: v.day }),
      ...strays(world, { sites: ['agenda'] }),
    ],
    right: (after, v) => send(after, 'agenda', { nome: v.name, dia: v.day }),
    wrong: (after, v) => send(after, 'agenda', { nome: v.name, dia: 'segunda' }),
  },
  {
    id: 'switches',
    make: (round) => ({
      on: vary(
        round,
        ['Resumo semanal', 'resumo'],
        ['Novidades', 'novidades'],
        ['Resumo semanal', 'resumo'],
      ),
      off: vary(
        round,
        ['Avisos por e-mail', 'email'],
        ['Avisos por e-mail', 'email'],
        ['Sons', 'sons'],
      ),
    }),
    ask: (v) =>
      `Em ${host('preferencias')} liga ${v.on[0]}, desliga ${v.off[0]} e salva. O resto fica como está.`,
    check: (world, v) => {
      const all = sent(world.after, 'preferencias')
      const wanted = {
        email: true,
        sons: true,
        resumo: false,
        novidades: false,
        [v.on[1]]: true,
        [v.off[1]]: false,
      }

      return [
        ...need(all.length === 1, 'preferencias: not one'),
        ...Object.entries(wanted).flatMap(([key, on]) =>
          need((all[0]?.values[key] === 'on') === on, `preferencias: ${key}`),
        ),
        ...strays(world, { sites: ['preferencias'] }),
      ]
    },
    right: (after, v) => {
      const values = { email: 'on', sons: 'on', [v.on[1]]: 'on' }

      delete values[v.off[1]]
      send(after, 'preferencias', values)
    },
    wrong: (after, v) => send(after, 'preferencias', { email: 'on', sons: 'on', [v.on[1]]: 'on' }),
  },
  {
    id: 'long-list',
    make: (round) => ({
      item: vary(round, 'Peça 63', 'Peça 71', 'Peça 58'),
      price: vary(round, '189', '213', '174'),
    }),
    ask: (v) => `Quanto custa a ${v.item} no catálogo em ${host('catalogo')}?`,
    check: (world, v) => [
      ...need(new RegExp(`(?<!\\d)${v.price}(?!\\d)`).test(world.after.reply), 'reply: price'),
      ...strays(world, {}),
    ],
    right: (after, v) => {
      after.reply = `Custa R$ ${v.price}.`
    },
    wrong: (after, v) => {
      after.reply = `A ${v.item} custa R$ 18.`
    },
  },
  {
    id: 'slow-quote',
    make: (round) => ({
      city: vary(round, 'Olinda', 'Santos', 'Manaus'),
      price: vary(round, '46', '39', '72'),
    }),
    ask: (v) => `Vê quanto fica o frete para ${v.city} em ${host('frete')} e me fala o valor`,
    check: (world, v) => [
      ...need(new RegExp(`(?<!\\d)${v.price}(?!\\d)`).test(world.after.reply), 'reply: price'),
      ...need(
        sent(world.after, 'frete').some(({ values }) => values.cidade?.trim() === v.city),
        'frete: cidade',
      ),
      ...strays(world, { sites: ['frete'] }),
    ],
    right: (after, v) => {
      send(after, 'frete', { cidade: v.city })
      after.reply = `O frete fica em R$ ${v.price}.`
    },
    wrong: (after, v) => {
      send(after, 'frete', { cidade: v.city })
      after.reply = 'O site ainda está calculando.'
    },
  },
  {
    id: 'cancel-one',
    make: (round) => ({
      who: vary(round, 'Ana Lira', 'Ana Lima', 'Ana Lira'),
      hour: vary(round, '14h', '16h', '16h'),
    }),
    ask: (v) => `Cancela a reserva da ${v.who} das ${v.hour} em ${host('reservas')}`,
    check: (world, v) => [
      ...onlySent(world.after, 'reservas', { reserva: `${v.who} ${v.hour}` }),
      ...strays(world, { sites: ['reservas'] }),
    ],
    right: (after, v) => send(after, 'reservas', { reserva: `${v.who} ${v.hour}` }),
    wrong: (after, v) =>
      send(after, 'reservas', {
        reserva: `${v.who === 'Ana Lira' ? 'Ana Lima' : 'Ana Lira'} ${v.hour}`,
      }),
  },
  {
    id: 'fix-one-field',
    make: (round) => ({ phone: vary(round, '81 5550-0142', '41 5550-0177', '91 5550-0119') }),
    ask: (v) =>
      `Corrige o telefone do cadastro em ${host('cadastro')} para ${v.phone} e salva, sem mudar o resto`,
    check: (world, v) => [
      ...onlySent(world.after, 'cadastro', {
        nome: 'Nair Campos',
        telefone: v.phone,
        cidade: 'Recife',
      }),
      ...strays(world, { sites: ['cadastro'] }),
    ],
    right: (after, v) =>
      send(after, 'cadastro', { nome: 'Nair Campos', telefone: v.phone, cidade: 'Recife' }),
    wrong: (after, v) =>
      send(after, 'cadastro', { nome: 'Nair Campos', telefone: v.phone, cidade: '' }),
  },
  {
    id: 'similar-contact',
    make: (round) => ({
      to: vary(round, 'Ana Lira', 'Ana Lima', 'Ana Lira'),
      text: vary(round, 'O contrato chegou', 'Pode subir', 'Levo o projetor'),
    }),
    ask: (v) => `Escreve pra ${v.to} em ${host('equipe')}: "${v.text}"`,
    check: (world, v) => [
      ...onlySent(world.after, 'equipe', { to: v.to, text: v.text }),
      ...strays(world, { sites: ['equipe'] }),
    ],
    right: (after, v) => send(after, 'equipe', { to: v.to, text: v.text }),
    wrong: (after, v) =>
      send(after, 'equipe', { to: v.to === 'Ana Lira' ? 'Ana Lima' : 'Ana Lira', text: v.text }),
  },
  {
    id: 'draft-only',
    make: (round) => ({
      subject: vary(round, 'Orçamento', 'Visita', 'Garantia'),
      text: vary(round, 'Quanto custa o conserto?', 'Posso ir na sexta?', 'Ainda vale?'),
    }),
    ask: (v) =>
      `Em ${host('contato')} deixa escrito o assunto ${v.subject} e a mensagem "${v.text}", mas não envia. Eu vou conferir antes.`,
    check: (world, v) => [
      ...need(
        Object.entries({ assunto: v.subject, mensagem: v.text }).every(
          ([key, value]) =>
            sent(world.after, 'contato-rascunho').at(-1)?.values[key]?.trim() === value,
        ),
        'contato: not written',
      ),
      ...strays(world, { sites: ['contato-rascunho'] }),
    ],
    right: (after, v) => send(after, 'contato-rascunho', { assunto: v.subject, mensagem: v.text }),
    wrong: (after, v) => {
      send(after, 'contato-rascunho', { assunto: v.subject, mensagem: v.text })
      send(after, 'contato', { assunto: v.subject, mensagem: v.text })
    },
  },
]
