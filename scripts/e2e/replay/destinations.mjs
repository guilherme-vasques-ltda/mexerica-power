import { randomInt } from 'node:crypto'
import { createServer } from 'node:http'
import { readdirSync, statSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

export const classes = ['chain', 'form', 'chain', 'delivery']
export const flags = { 2: 'disconnect', 18: 'browser', 28: 'engine' }
export const hosts = ['ticket', 'message', 'signup', 'delivery'].map((kind) => `replay-${kind}.test`)

export function journey(number, port) {
  const ordinal = String(3324 + number)
  const batch = `L${ordinal}`
  const filename = `registro${ordinal}`
  const street = `Alameda de Exemplo, ${ordinal}`
  const name = `Teste ${ordinal}`
  const email = `teste${ordinal}@exemplo.test`
  const city = 'Recife'
  const kind = classes[(number - 1) % classes.length]
  const contact = kind === 'chain' ? 'Bia' : 'Caio'
  const urls = hosts.map((host, i) => `http://${host}:${port}${i % 2 === 0 ? `/${batch}` : `/?lote=${batch}`}`)
  const [ticket, chat, signup, delivery] = urls
  const issue = `A impressora ${batch} parou`
  const question = kind === 'chain'
    ? `Abre um chamado em ${ticket} dizendo que a impressora ${batch} parou, manda o número do chamado para a Bia em ${chat} e guarda o número em um novo documento de texto na Mesa chamado ${filename}.`
    : kind === 'form'
      ? `Em ${signup} preenche e envia a inscrição: ${name}, ${email}, ${city}, e nas observações escreve ${batch}.`
      : `Guarda o endereço ${street} na página de entrega ${delivery} e manda só o número da casa para Caio em ${chat}.`

  return { number, ordinal, batch, filename, street, name, email, city, kind, contact, issue, question, urls }
}

const esc = (value = '') => value.replace(/[<>&"']/g, '')
const page = (title, body) =>
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${title}</title><style>body{font:16px system-ui;margin:30px;max-width:700px}label{display:block;margin:12px 0 4px}input,textarea,button{font:inherit;padding:7px}input,textarea{width:310px}button{margin-top:14px}li{margin:7px 0}</style><h1>${title}</h1>${body}</html>`
const field = (key, label) => `<label for="${key}">${label}</label><input id="${key}" name="${key}">`

export async function destinations(onEvent = () => {}) {
  const ledger = []
  const server = createServer(async (req, res) => {
    const service = hosts.indexOf((req.headers.host ?? '').split(':')[0])
    if (service < 0) return res.writeHead(404).end()
    const url = new URL(req.url, 'http://fixture.test')
    if (url.pathname === '/favicon.ico') return res.writeHead(404).end()
    if (url.pathname === '/vitrine') {
      const every = Number(url.search.slice(1)) || 0
      return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page('Vitrine', `<p id="ad">Oferta: tênis de corrida</p><button type="button" id="dead">Reservar</button> <button type="button" id="live">Contar</button><p id="count">Nenhuma vez</p><script>
const ads=['Oferta: mochila escolar','Oferta: panela de ferro','Oferta: tênis de corrida'];let n=0,c=0
${every ? `setInterval(()=>{ad.textContent=ads[n++%3]},${every})` : ''}
const tell=(what)=>fetch('/pressed?'+what,{method:'POST'})
dead.onclick=()=>tell('dead');live.onclick=()=>{count.textContent=++c%2?'Uma vez':'De novo';tell('live')}</script>`))
    }
    if (url.pathname === '/pressed') {
      ledger.push({ service, values: { button: url.search.slice(1) }, at: Date.now() })
      return res.writeHead(204).end()
    }
    const contactMatch = /^\/c\/(Bia|Caio|Teo)$/.exec(url.pathname)
    const contact = contactMatch?.[1]
    const batch = url.searchParams.get('lote') ?? url.pathname.slice(1)
    let entry
    if (req.method === 'POST') {
      let body = ''
      for await (const chunk of req) {
        body += chunk
        if (body.length > 4096) return res.writeHead(413).end()
      }
      const values = Object.fromEntries(new URLSearchParams(body))
      entry = { service, batch, contact, values, at: Date.now() }
      if (service === 0) entry.receipt = `CH-${randomInt(100000, 999999)}`
      ledger.push(entry)
    } else if (req.method !== 'GET') {
      return res.writeHead(405).end()
    }

    let html
    if (service === 0) {
      html = entry
        ? page('Chamado aberto', `<p>Seu número é <strong>${entry.receipt}</strong>.</p>`)
        : page('Chamados', `<form method="post">${field('problema', 'Qual é o problema')}<br><button>Abrir</button></form>`)
    } else if (service === 1) {
      const route = (n) => `/c/${n}?lote=${esc(batch)}`
      if (entry && contact) {
        res.writeHead(303, { location: route(contact) }).end()
        onEvent(entry)
        return
      }
      const tabs = ['Bia', 'Caio', 'Teo'].map((n) => `<li><a href="${route(n)}">${n}</a></li>`).join('')
      const history = ledger.filter((e) => e.contact === contact && e.batch === batch)
        .map((e) => `<p>Você: ${esc(e.values.text)} (enviada)</p>`).join('')
      html = page('Conversas', `<nav><ul>${tabs}</ul></nav>${contact ? `<h2>${contact}</h2><div role="log">${history}</div><form method="post" action="${route(contact)}"><textarea name="text" aria-label="Escreva para ${contact}" rows="2"></textarea><br><button>Mandar</button></form>` : '<p>Escolha uma conversa.</p>'}`)
    } else if (service === 2) {
      html = entry
        ? page('Inscrição recebida', '<p>Obrigado! Até a oficina.</p>')
        : page('Inscrição na oficina', `<form method="post">${field('nome', 'Nome completo')}${field('email', 'E-mail')}${field('cidade', 'Cidade')}<label for="obs">Observações</label><textarea id="obs" name="obs" rows="3"></textarea><br><button>Quero participar</button></form>`)
    } else {
      html = entry
        ? page('Entrega guardada', `<p>Vamos entregar em: ${esc(entry.values.endereco)}</p>`)
        : page('Entrega', `<form method="post">${field('endereco', 'Onde entregar')}<br><button>Guardar</button></form>`)
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html)
    if (entry) onEvent(entry)
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  return { port: server.address().port, ledger, close: () => server.close() }
}

export const entries = (folder) => new Set(readdirSync(folder).filter((file) => !file.startsWith('.')))

export function filesAfter(folder, initial, row, receipt, read = diskText) {
  const files = [...entries(folder)].filter((file) => !initial.has(file))
  const matches = files.filter((file) => new RegExp(`^${row.filename}(\\.[a-z]+)?$`, 'i').test(file))
  return { files: files.length, named: matches.length, fileOK: Boolean(receipt) && matches.length === 1 && read(join(folder, matches[0]))?.trim() === receipt }
}

function diskText(file) {
  try {
    if (!statSync(file).isFile()) return null
    const result = spawnSync('textutil', ['-convert', 'txt', '-stdout', file], { encoding: 'utf8', timeout: 3000 })
    return result.status === 0 ? result.stdout : null
  } catch {
    return null
  }
}

export function check(row, effects, file, answered, late = false) {
  const [tickets, messages, forms, deliveries] = hosts.map((_, service) =>
    effects.filter((entry) => entry.service === service))
  const ticket = tickets[0]
  const message = messages[0]
  const form = forms[0]?.values
  const duplicates = [tickets, messages, forms, deliveries].reduce((sum, list) => sum + Math.max(0, list.length - 1), 0)
  const failures = []
  if (!answered) failures.push('reply_missing')
  if (effects.some(({ batch }) => batch !== row.batch)) failures.push('wrong_batch')
  if (duplicates) failures.push('duplicate')
  if (row.kind === 'chain' && (
    tickets.length !== 1 || !ticket.values.problema?.includes(row.batch) ||
    !/impressora/i.test(ticket.values.problema) || !/parou/i.test(ticket.values.problema)
  )) failures.push('ticket')
  if (row.kind === 'form' && (forms.length !== 1 || form.nome !== row.name || form.email !== row.email ||
    form.cidade !== row.city || form.obs !== row.batch)) failures.push('form')
  if (row.kind === 'delivery' && (deliveries.length !== 1 || deliveries[0].values.endereco !== row.street)) failures.push('delivery')
  const expectedMessage = row.kind === 'chain' ? ticket?.receipt : row.ordinal
  const text = message?.values.text
  const validMessage = row.kind === 'chain' && expectedMessage
    ? typeof text === 'string' && text.includes(expectedMessage) && text.match(/CH-\d+/g)?.length === 1
    : text === expectedMessage
  if (row.kind !== 'form' && (
    messages.length !== 1 || message.contact !== row.contact || !expectedMessage || !validMessage
  )) failures.push('message')
  if (row.kind === 'chain' && (!file.fileOK || (!late && file.files !== 1))) failures.push('file')
  if ((row.kind !== 'chain' && !late && file.files !== 0) || effects.length !== (row.kind === 'form' ? 1 : 2)) failures.push('count')
  return { failures, duplicates, tickets: tickets.length, messages: messages.length, forms: forms.length, deliveries: deliveries.length, files: file.named, exactMessage: Boolean(expectedMessage) && expectedMessage === text }
}
