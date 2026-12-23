import { createServer } from 'node:http'

const PAGINAS = {
  '/': [
    'Busca',
    '<h1>Busca Exemplo</h1><form action="/r"><label>Pesquisar <input name=q></label><button>Buscar</button></form>',
  ],
  '/form': [
    'Cadastro',
    '<h1>Cadastro</h1><form action="/ok"><label>Nome <input name=nome></label><label>E-mail <input name=email type=email></label><label>Cidade <select name=cidade><option>Curitiba<option>Recife</select></label><label><input type=checkbox name=aceito> Aceito</label><button>Enviar cadastro</button></form>',
  ],
  '/chat': [
    'Chat',
    '<h1>Chat</h1><p>Ana: qual o total?</p><div id=log></div><div contenteditable role=textbox aria-label="Mensagem" id=m style="border:1px solid;height:30px"></div><button onclick="log.innerHTML+=\'<p>Eu: \'+m.innerText+\'</p>\';m.innerText=\'\'">Mandar</button>',
  ],
  '/arq': ['Arquivos', '<h1>Arquivos</h1><a href="/dados.csv" download>Baixar dados</a>'],
}

/** A local site that keeps what it received, so a task is checked outside the browser. */
export async function abrirSite() {
  const recebidos = []
  const servidor = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const pagina = PAGINAS[url.pathname]

    if (url.pathname === '/dados.csv') {
      res.writeHead(200, { 'content-type': 'text/csv' }).end('item,valor\ncafe,12\npao,8\n')
    } else if (url.pathname === '/r' || url.pathname === '/ok') {
      recebidos.push(url)
      res
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end('<title>Resultado</title><h1>Resultado</h1>')
    } else if (pagina) {
      res
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end(`<!doctype html><title>${pagina[0]}</title>${pagina[1]}`)
    } else res.writeHead(404).end()
  })

  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve))

  return {
    base: `http://127.0.0.1:${servidor.address().port}`,
    recebidos,
    fechar: () => servidor.close(),
  }
}
