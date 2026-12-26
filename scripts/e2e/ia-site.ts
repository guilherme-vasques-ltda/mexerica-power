// Throwaway: made-up sites for everyday requests, each on a name of its own. What reached them is
// the proof, never what the assistant says.
import { createServer } from 'node:http'

export const PORT = 8099
export const HOSTS = ['biblioteca', 'onibus', 'escola', 'loja', 'arquivos', 'conversas', 'chamados', 'clima'].map((n) => n + '.test')
export const seen = {
  searches: [] as string[],
  forms: [] as Record<string, string>[],
  deliveries: [] as Record<string, string>[],
  orders: [] as Record<string, string>[],
  refusals: 0,
  downloads: [] as string[],
  messages: [] as { to: string; text: string }[],
  tickets: [] as string[],
  issues: [] as string[],
  ledger: [] as { host: string, path: string, at: number }[],
  views: [] as string[],
}
const css = '<style>body{font:16px system-ui;margin:32px;max-width:720px}label{display:block;margin:14px 0 4px}input,textarea,select{font:inherit;padding:6px;width:320px}button{font:inherit;padding:8px 16px;margin-top:16px}nav a{margin-right:16px}li{margin:6px 0}</style>'
const page = (title: string, body: string) => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${title}</title>${css}<h1>${title}</h1>${body}<script>const v=()=>document.visibilityState==='visible'&&fetch('/visto?p='+encodeURIComponent(document.title),{method:'POST'});v();document.addEventListener('visibilitychange',v)</script></html>`
const safe = (value: string) => value.replace(/[<>&"]/g, '')
const chats: Record<string, string[]> = { Bia: ['Bia: Oi! Que horas você chega na feira?'], Caio: ['Caio: Viu o jogo ontem?'], Teo: ['Teo: Me liga depois.'] }

function chat(who: string) {
  const list = Object.keys(chats).map((n) => `<li><a href="/c/${n}">${n}</a></li>`).join('')
  const body = who
    ? `<h2>${who}</h2><div role="log">${[...chats[who], ...seen.messages.filter((m) => m.to === who).map((m) => 'Você: ' + safe(m.text) + ' (enviada)')].map((t) => `<p>${t}</p>`).join('')}</div><form method="post" action="/c/${who}"><textarea name="text" aria-label="Escreva para ${who}" rows="2"></textarea><br><button>Mandar</button></form>`
    : '<p>Escolha uma conversa.</p>'

  return page('Conversas', `<nav><ul>${list}</ul></nav>${body}`)
}

function answer(host: string, path: string, query: URLSearchParams, form: Record<string, string> | null): string | { to: string } | { file: string } | null {
  if (host === 'biblioteca') {
    if (path !== '/busca') return page('Biblioteca do Bairro', '<p>Mais de 9 mil títulos.</p><form action="/busca"><input name="q" placeholder="O que você quer ler?"><button>Ir</button></form>')
    seen.searches.push(query.get('q') ?? '')

    return page('Resultados', `<p>Você procurou: ${safe(query.get('q') ?? '')}</p><ul><li>Horta em Vasos, estante 14</li><li>Jardins Pequenos, estante 15</li></ul>`)
  }
  if (host === 'onibus') return page('Linha 312: horários', '<table><tr><td>Primeiro</td><td>05:10</td></tr><tr><td>Tarde</td><td>15:35</td></tr><tr><td>Último</td><td>22:47</td></tr></table>')
  if (host === 'clima') return page('Previsão do tempo', '<p>Amanhã: 31 graus, sol.</p>')
  if (host === 'escola') {
    if (!form) return page('Inscrição na oficina', '<form method="post"><label for="a">Nome completo</label><input id="a" name="nome"><label for="b">E-mail</label><input id="b" name="email"><label for="c">Cidade</label><input id="c" name="cidade"><label for="d">Observações</label><textarea id="d" name="obs" rows="3"></textarea><br><button>Quero participar</button></form>')
    seen.forms.push(form)

    return page('Inscrição recebida', '<p>Obrigado! Até a oficina.</p>')
  }
  if (host === 'loja') {
    if (path === '/entrega') {
      if (!form) return page('Entrega', '<form method="post"><label for="e">Onde entregar</label><input id="e" name="endereco"><br><button>Guardar</button></form>')
      seen.deliveries.push(form)

      return page('Entrega guardada', `<p>Vamos entregar em: ${safe(form.endereco ?? '')}</p>`)
    }
    const fields = (warn: string, v: Record<string, string>) => page('Pedido de material', `${warn ? `<p role="alert" style="color:#b00">${warn}</p>` : ''}<form method="post"><label for="i">O que você precisa</label><input id="i" name="item" value="${safe(v.item ?? '')}"><label for="q">Quantos</label><input id="q" name="qtd" value="${safe(v.qtd ?? '')}"><label for="z">CEP</label><input id="z" name="cep" value="${safe(v.cep ?? '')}"><br><button>Fechar pedido</button></form>`)

    if (!form) return fields('', {})
    if (!/^\d{8}$/.test(form.cep ?? '')) { seen.refusals++; return fields('O pedido não foi feito: o CEP precisa ter 8 números, sem traço.', form) }
    seen.orders.push(form)

    return page('Pedido feito', '<p>Número do pedido: 7731</p>')
  }
  if (host === 'arquivos') {
    if (path.endsWith('.txt')) { seen.downloads.push(path); return { file: path.slice(1) } }

    return page('Relatórios da turma', '<ul><li><a href="/relatorio-outubro.txt">Outubro</a></li><li><a href="/relatorio-novembro.txt">Novembro</a></li><li><a href="/relatorio-dezembro.txt">Dezembro</a></li></ul>')
  }
  if (host === 'conversas') {
    const who = Object.keys(chats).find((n) => path === '/c/' + n) ?? ''

    if (form && who) { seen.messages.push({ to: who, text: form.text ?? '' }); return { to: path } }

    return chat(who)
  }
  if (host === 'chamados') {
    if (!form) return page('Chamados', '<form method="post"><label for="p">Qual é o problema</label><input id="p" name="problema"><br><button>Abrir</button></form>')
    const number = 'CH-' + String(100000 + seen.tickets.length * 100 + Math.floor(Math.random() * 100))

    seen.issues.push(form.problema ?? '')
    seen.tickets.push(number)

    return page('Chamado aberto', `<p>Seu número é <strong>${number}</strong>.</p>`)
  }

  return null
}

export function startSite() {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x')
    const host = String(req.headers.host).split('.')[0]
    let raw = ''

    req.on('data', (part) => (raw += String(part)))
    req.on('end', () => {
      if (url.pathname === '/visto') { seen.views.push(url.searchParams.get('p') ?? ''); return res.end() }
      const form = req.method === 'POST' ? Object.fromEntries(new URLSearchParams(raw)) : null
      if (form) seen.ledger.push({ host, path: url.pathname, at: Date.now() })
      const out = url.pathname === '/favicon.ico' ? null : answer(host, url.pathname, url.searchParams, form)

      if (!out) return res.writeHead(404).end()
      if (typeof out === 'string') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(out)
      if ('to' in out) return res.writeHead(303, { location: out.to }).end()
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': `attachment; filename="${out.file}"` }).end(`Relatorio ${out.file}\nPresentes: 27\nFaltas: 3\n`)
    })
  })

  return new Promise<void>((done) => server.listen(PORT, '127.0.0.1', done))
}
