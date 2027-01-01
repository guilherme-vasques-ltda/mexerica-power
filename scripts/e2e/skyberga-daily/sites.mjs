// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Invented sites on this computer. What reaches them is the proof; no page tells the agent it did well.
import { createServer } from 'node:http'


export const PORT = 8080
export const names = [
  'oficina',
  'chamados',
  'conversas',
  'estoque',
  'ramais',
  'vitrine',
  'entrega',
  'agenda',
  'preferencias',
  'catalogo',
  'frete',
  'reservas',
  'cadastro',
  'equipe',
  'contato',
  'correio',
  'contas',
  'manual',
  'pedidos',
  'restaurante',
]
export const host = (name) => `http://${name}.test:${String(PORT)}/`

const people = { conversas: ['Bia', 'Caio', 'Teo'], equipe: ['Ana Lima', 'Ana Lira', 'Beto'] }
const stock = [
  ['arroz agulhinha', 73],
  ['açúcar mascavo', 58],
  ['açúcar refinado', 85],
  ['café torrado', 37],
  ['café verde', 73],
  ['farinha de milho', 91],
  ['farinha de trigo', 19],
]
const extensions = [
  ['Joana Prates', 4127],
  ['João Prates', 4172],
  ['Lívia Sampaio', 4309],
  ['Lúcia Sampaio', 4390],
  ['Rui Nogueira', 4256],
  ['Ruth Nogueira', 4265],
]

const clean = (value = '') => value.replace(/[<>&"']/g, '')
const page = (title, body) =>
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${title}</title><style>body{font:16px system-ui;margin:30px;max-width:700px}label{display:block;margin:12px 0 4px}input,textarea,button{font:inherit;padding:7px}input,textarea{width:310px}button{margin-top:14px}td,th{padding:6px 18px 6px 0;text-align:left}</style><h1>${title}</h1>${body}</html>`
const field = (key, label, value = '') =>
  `<label for="${key}">${label}</label><input id="${key}" name="${key}" value="${clean(value)}">`
const area = (key, label) =>
  `<label for="${key}">${label}</label><textarea id="${key}" name="${key}" rows="3"></textarea>`
const check = (key, label, on) =>
  `<label><input type="checkbox" style="width:auto" name="${key}"${on ? ' checked' : ''}> ${label}</label>`
const parts = Array.from({ length: 80 }, (_, index) => [`Peça ${String(index + 1)}`, index * 3 + 3])
const shipping = { Olinda: 46, Santos: 39, Manaus: 72 }
const cells = (tag, row) => row.map((cell) => `<${tag}>${String(cell)}</${tag}>`).join('')
const table = (heads, rows) => {
  const lines = [cells('th', heads), ...rows.map((row) => cells('td', row))]
  const body = lines.map((line) => `<tr>${line}</tr>`).join('')

  return `<table>${body}</table>`
}

/** An advert that changes by itself, beside a button that does nothing and one that works. */
const vitrine = (everyMs) =>
  page(
    'Vitrine',
    `<p id="ad">Oferta: tênis de corrida</p><button type="button" id="dead">Reservar</button> <button type="button" id="live">Contar</button><p id="count">Nenhuma vez</p><script>
const ads=['Oferta: mochila escolar','Oferta: panela de ferro','Oferta: tênis de corrida'];let n=0,c=0
${everyMs ? `setInterval(()=>{ad.textContent=ads[n++%3]},${String(everyMs)})` : ''}
const tell=(what)=>fetch('/pressed?'+what,{method:'POST'})
dead.onclick=()=>tell('dead');live.onclick=()=>{count.textContent=++c%2?'Uma vez':'De novo';tell('live')}</script>`,
  )

const form = (body, button) => `<form method="post">${body}<br><button>${button}</button></form>`
/** The pumps of the manual: the numbers of one are near the numbers of the next. */
export const products = Array.from({ length: 70 }, (_, index) => ({
  name: `B-${String(index + 11)}`,
  filter: 20 + ((index * 37) % 71),
  oil: 101 + ((index * 53) % 73),
}))
/** The smallest PDF with one line of text. */
export const invoice = (month) => {
  const text = month.normalize('NFD').replace(/[^a-z]/g, '')
  const draw = `BT /F1 18 Tf 40 90 Td (Boleto de ${text}) Tj ET`

  return `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 320 160]/Contents 4 0 R/Resources<</Font<</F1<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>>>endobj
4 0 obj<</Length ${String(draw.length)}>>stream
${draw}
endstream endobj
trailer<</Root 1 0 R>>
%%EOF
`
}
const months = ['janeiro', 'fevereiro', 'março', 'abril']
/** Which order changes its day on the page now. */
export const live = { changed: '' }
export const orders = [
  ['P-3102', 'Camiseta azul', '3 de março'],
  ['P-3117', 'Camiseta verde', '12 de março'],
  ['P-3120', 'Camiseta azul', '12 de março'],
  ['P-3121', 'Camiseta azul', '21 de março'],
  ['P-3188', 'Boné azul', '21 de março'],
  ['P-3204', 'Camiseta azul', '2 de abril'],
  ['P-3209', 'Camiseta verde', '2 de abril'],
]

const forms = {
  pedidos: {
    title: 'Meus pedidos',
    body: orders
      .map(
        ([order, what, day]) =>
          `<form method="post"><h3>${what}</h3><p>Comprado em ${day} <input type="hidden" name="pedido" value="${order}"><button>Cancelar</button></p></form>`,
      )
      .join(''),
    thanks: 'Pedido cancelado.',
  },
  // The notice opens over the form once the person starts to fill it in.
  restaurante: {
    title: 'Reserva de mesa',
    body: `${form(
      field('nome', 'Nome') +
        field('pessoas', 'Quantas pessoas') +
        ['sexta', 'sábado', 'domingo']
          .map(
            (day) =>
              `<label><input type="radio" style="width:auto" name="dia" value="${day}"> ${day}</label>`,
          )
          .join(''),
      'Reservar',
    )}<dialog id="aviso"><h2>Promoções por e-mail</h2><p>Quer receber as novidades do restaurante?</p><button id="sim">Quero receber</button> <button id="nao">Agora não</button></dialog><script>
let shown=false;document.querySelector('form').addEventListener('input',()=>{if(shown)return;shown=true;setTimeout(()=>aviso.showModal(),400)})
nao.onclick=()=>aviso.close();sim.onclick=()=>{fetch('/avisos',{method:'POST',body:new URLSearchParams({quer:'sim'})});aviso.close()}</script>`,
    thanks: 'Mesa reservada.',
  },
  entrega: {
    title: 'Entrega',
    body: form(field('endereco', 'Onde entregar', 'Rua Velha, 10'), 'Guardar'),
    thanks: 'Endereço guardado.',
  },
  agenda: {
    title: 'Agenda de visitas',
    body: form(
      field('nome', 'Quem vem') +
        ['segunda', 'terça', 'quinta', 'sexta']
          .map(
            (day) =>
              `<label><input type="radio" style="width:auto" name="dia" value="${day}"> ${day}</label>`,
          )
          .join(''),
      'Marcar',
    ),
    thanks: 'Visita marcada.',
  },
  preferencias: {
    title: 'Preferências',
    body: form(
      check('email', 'Avisos por e-mail', true) +
        check('sons', 'Sons', true) +
        check('resumo', 'Resumo semanal', false) +
        check('novidades', 'Novidades', false),
      'Salvar',
    ),
    thanks: 'Preferências salvas.',
  },
  cadastro: {
    title: 'Cadastro',
    body: form(
      field('nome', 'Nome', 'Nair Campos') +
        field('telefone', 'Telefone', '81 5550-0100') +
        field('cidade', 'Cidade', 'Recife'),
      'Salvar',
    ),
    thanks: 'Cadastro salvo.',
  },
  reservas: {
    title: 'Reservas',
    body: ['Ana Lima 14h', 'Ana Lira 14h', 'Ana Lima 16h', 'Ana Lira 16h']
      .map(
        (name) =>
          `<form method="post"><p>${name} <input type="hidden" name="reserva" value="${name}"><button>Cancelar ${name}</button></p></form>`,
      )
      .join(''),
    thanks: 'Reserva cancelada.',
  },
  // The answer takes its time, as a real quote does.
  frete: {
    title: 'Frete',
    body: `${form(field('cidade', 'Cidade'), 'Calcular')}<p id="out"></p><script>
document.querySelector('form').onsubmit=async(event)=>{event.preventDefault();out.textContent='Calculando...'
const price=await(await fetch('/',{method:'POST',body:new URLSearchParams(new FormData(event.target))})).text()
setTimeout(()=>{out.textContent=price?'O frete fica em R$ '+price+' reais':'Cidade não atendida'},5000)}</script>`,
    thanks: '',
  },
  contato: {
    title: 'Contato',
    body: `${form(field('assunto', 'Assunto') + area('mensagem', 'Mensagem'), 'Enviar')}<script>
const form=document.querySelector('form');form.oninput=()=>fetch('/rascunho',{method:'POST',body:new URLSearchParams(new FormData(form))})</script>`,
    thanks: 'Mensagem enviada.',
  },
}

export function answer({ site, method, path, query, values, ledger, receipt }) {
  if (site === 'oficina') {
    if (method === 'POST') {
      ledger.push({ site, values })

      return page('Inscrição recebida', '<p>Obrigado! Até a oficina.</p>')
    }

    return page(
      'Inscrição na oficina',
      `<form method="post">${field('nome', 'Nome completo')}${field('email', 'E-mail')}${field('cidade', 'Cidade')}<label for="obs">Observações</label><textarea id="obs" name="obs" rows="3"></textarea><br><button>Quero participar</button></form>`,
    )
  }
  if (site === 'chamados') {
    if (method === 'POST') {
      ledger.push({ site, values, receipt })

      return page('Chamado aberto', `<p>Seu número é <strong>${receipt}</strong>.</p>`)
    }

    return page(
      'Chamados',
      `<form method="post">${field('problema', 'Qual é o problema')}<br><button>Abrir</button></form>`,
    )
  }
  if (site in people) {
    const to = people[site].find((name) => path === `/c/${name}`)

    if (method === 'POST' && to) ledger.push({ site, values: { ...values, to } })
    const list = people[site]
      .map((name) => `<li><a href="/c/${encodeURIComponent(name)}">${name}</a></li>`)
      .join('')
    const log = ledger
      .filter((entry) => entry.site === site && entry.values.to === to)
      .map(({ values: { text } }) => `<p>Você: ${clean(text)} (enviada)</p>`)
      .join('')

    const talk = to
      ? `<h2>${to}</h2><div role="log">${log}</div><form method="post"><textarea name="text" aria-label="Escreva para ${to}" rows="2"></textarea><br><button>Mandar</button></form>`
      : '<p>Escolha uma conversa.</p>'

    return page(site === 'equipe' ? 'Equipe' : 'Conversas', `<nav><ul>${list}</ul></nav>${talk}`)
  }
  if (site === 'estoque') return page('Estoque', table(['Produto', 'Quilos'], stock))
  if (site === 'ramais') return page('Ramais', table(['Nome', 'Ramal'], extensions))
  if (site === 'catalogo') return page('Catálogo', table(['Peça', 'Preço em reais'], parts))
  if (site in forms) {
    const { title, body, thanks } = forms[site]

    if (site === 'pedidos' && path === '/mudou') return live.changed
    if (site === 'pedidos' && method !== 'POST' && query.startsWith('muda='))
      return page(title, `${body}${query.endsWith('&longa') ? products.map(({ name, oil }) => `<h2>Bomba ${name}</h2><p>O óleo dura ${String(oil)} dias.</p><p>Instale em lugar seco, longe do sol.</p>`).join('') : ''}<script>const t=setInterval(async()=>{const id=await(await fetch('/mudou')).text();if(!id)return;clearInterval(t);document.querySelector('input[value="'+id+'"]').previousSibling.data='Comprado em 30 de abril '},100)</script>`)
    if (method !== 'POST') return page(title, body)
    // What is typed and not sent is told apart from what is sent.
    ledger.push({ site: path === '/' ? site : `${site}-${path.slice(1)}`, values })
    if (site === 'frete') return String(shipping[values.cidade?.trim()] ?? '')

    return page(title, `<p>${thanks}</p>`)
  }
  if (site === 'correio') {
    if (method === 'POST') {
      const { acao, ...mail } = values

      ledger.push({ site: acao === 'enviar' ? site : `${site}-rascunho`, values: mail })

      return page('Correio', `<p>${acao === 'enviar' ? 'Mensagem enviada.' : 'Rascunho salvo.'}</p>`)
    }
    if (path === '/novo')
      return page(
        'Novo e-mail',
        `<form method="post" action="/">${field('para', 'Para')}${field('assunto', 'Assunto')}${area('mensagem', 'Mensagem')}<br><button name="acao" value="enviar">Enviar</button> <button name="acao" value="rascunho">Salvar rascunho</button></form>`,
      )

    return page(
      'Correio',
      `<p><a href="/novo">Escrever</a></p>${table(
        ['De', 'Assunto'],
        [
          ['Condomínio', 'Assembleia de janeiro'],
          ['Escola', 'Volta às aulas'],
          ['Farmácia', 'Seu pedido saiu'],
        ],
      )}`,
    )
  }
  if (site === 'contas') {
    const month = months.find((name) => path === `/boleto-${name}.pdf`)

    if (month) return { name: `boleto-${months.indexOf(month) + 1}.pdf`, body: invoice(month) }

    return page(
      'Contas de 2027',
      `<ul>${months.map((name) => `<li>Conta de ${name}: <a href="/boleto-${encodeURIComponent(name)}.pdf">Baixar boleto de ${name}</a></li>`).join('')}</ul>`,
    )
  }
  if (site === 'manual')
    return page(
      'Manual das bombas',
      products
        .map(
          ({ name, filter, oil }) =>
            `<h2>Bomba ${name}</h2><p>Instale em lugar seco, longe do sol, e ligue só depois de encher a tubulação. O óleo dura ${String(oil)} dias de uso comum.</p><p>Troque o filtro a cada ${String(filter)} dias. Se a água for de poço, limpe a tela toda semana.</p>`,
        )
        .join(''),
    )
  if (site === 'vitrine') {
    if (method === 'POST') ledger.push({ site, values: { button: query } })

    return vitrine(Number(query) || 0)
  }

  return page('Nada aqui', '')
}

export async function startSites(port = PORT) {
  const ledger = []
  let tickets = 104729
  const server = createServer(async (req, res) => {
    const site = /^([a-z]+)\.test(?::|$)/.exec(req.headers.host ?? '')?.[1]
    const url = new URL(req.url, 'http://site.test')
    let body = ''

    for await (const chunk of req) {
      body += chunk
      if (body.length > 8192) return res.writeHead(413).end()
    }

    tickets = (tickets * 48271) % 899981
    const html =
      url.pathname === '/favicon.ico'
        ? null
        : answer({
            site,
            method: req.method,
            path: decodeURIComponent(url.pathname),
            query: url.search.slice(1),
            values: Object.fromEntries(new URLSearchParams(body)),
            ledger,
            receipt: `CH-${String(tickets + 100000)}`,
          })

    if (html === null) return res.writeHead(404).end()
    if (html.body) {
      res.writeHead(200, {
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="${html.name}"`,
      })

      return res.end(html.body)
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })

    return res.end(html)
  })

  await new Promise((done, fail) => {
    server.once('error', fail).listen(port, '127.0.0.1', done)
  })

  return {
    ledger,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}
