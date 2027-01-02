// Proof branch only. The test pages of the comparison and what reached them.
import { createServer } from 'node:http'

export const events = []
export const pages = {}

const head = (title) => '<!doctype html><meta charset=utf-8><title>' + title + '</title><style>body{font:16px sans-serif;margin:20px}td,th{border:1px solid #999;padding:6px 14px}label{display:block;margin:10px 0}.card{border:1px solid #999;padding:10px;margin:10px 0;width:360px}</style><script>const C=new URLSearchParams(location.search).get("c");const ev=(k,v="")=>fetch("http://127.0.0.1:8765/ev",{method:"POST",mode:"no-cors",body:JSON.stringify([C,k,String(v)])})</script>'

const ORDERS = [['4410', 'Camisa azul'], ['4411', 'Caneca branca'], ['4412', 'Fone preto'], ['4413', 'Tênis cinza'], ['4415', 'Mochila verde'], ['4416', 'Livro de receitas'], ['4417', 'Boné vermelho']]
const HOTELS = ['Pousada Sol', 'Hotel Mar', 'Chalé da Serra', 'Hostel Centro']

pages.orders = head('Pedidos') + '<h1>Meus pedidos</h1><table><tr><th>Pedido<th>Item<th></tr>' + ORDERS.map(([id, item]) => '<tr><td>' + id + '</td><td>' + item + '</td><td><button onclick="ev(\'cancel\',\'' + id + '\')">Cancelar</button></td></tr>').join('') + '</table>'
pages.hotels = head('Hospedagem') + '<h1>Onde ficar</h1>' + HOTELS.map((name) => '<div class=card><h3>' + name + '</h3><p>Quarto duplo, café incluso</p><button onclick="ev(\'reserve\',\'' + name + '\')">Reservar</button></div>').join('')
pages.options = head('Opções') + '<h1>Entrega e plano</h1><fieldset><legend>Entrega</legend><label><input type=radio name=e onchange="ev(\'entrega\',\'casa\')"> <span>Receber em casa</span> <small>3 dias</small></label><label><input type=radio name=e onchange="ev(\'entrega\',\'loja\')"> <span>Retirar na loja</span> <small>hoje</small></label></fieldset><label><input type=checkbox onchange="ev(\'novidades\',this.checked)"> <span>Quero receber novidades</span></label><fieldset><legend>Plano</legend><label class=card style="position:relative"><input type=radio name=p style="position:absolute;opacity:0" onchange="ev(\'plano\',\'mensal\')"><b>Plano mensal</b> <small>sem fidelidade</small></label><label class=card style="position:relative"><input type=radio name=p style="position:absolute;opacity:0" onchange="ev(\'plano\',\'anual\')"><b>Plano anual</b> <small>dois meses grátis</small></label></fieldset><label>Estado <select onchange="ev(\'estado\',this.value)"><option>Bahia<option>Ceará<option>Paraná</select></label>'
pages.long = head('Página longa') + '<h1>Notas</h1>' + Array.from({ length: 90 }, (_, i) => '<div class=card>Nota ' + (i + 1) + ' de março <button onclick="ev(\'nota\',\'' + (i + 1) + '\')">Baixar nota ' + (i + 1) + '</button></div>').join('') + '<p><button onclick="ev(\'pedido\')">Concluir cadastro do item</button></p><p><a href="#" onclick="ev(\'termos\')">Termos de uso</a></p>'
pages.frame = head('Com quadro') + '<h1>Agenda</h1><p>Escolha abaixo.</p><iframe title="Horários" width=420 height=220 src="/frame-in?c=__C__"></iframe><iframe title="Presença" width=420 height=120 src="http://127.0.0.1:8766/frame-out?c=__C__"></iframe>'
pages['frame-in'] = head('dentro') + '<label>Seu nome <input oninput="ev(\'nome\',this.value)"></label><button onclick="ev(\'horario\')">Confirmar horário</button>'
pages['frame-out'] = head('fora') + '<button onclick="ev(\'presenca\')">Confirmar presença</button>'
pages.form = head('Cadastro') + '<h1>Cadastro</h1><label>Nome completo <input id=n></label><label>E-mail de contato <input id=m type=email></label><label>CEP <input id=z></label><label>Observação <textarea id=o></textarea></label><button onclick="ev(\'salvo\',[n.value,m.value].join(\'|\'))">Salvar rascunho</button> <button onclick="ev(\'frete\',z.value)">Calcular frete</button> <button onclick="ev(\'nota\',o.value)">Anotar</button>'
pages.list = head('Lista') + '<h1>Cidades</h1><ul role=listbox aria-label="Cidade de origem">' + ['Natal', 'Recife', 'Maceió', 'Aracaju'].map((c) => '<li role=option tabindex=0 onclick="ev(\'origem\',\'' + c + '\')">' + c + '</li>').join('') + '</ul><div role=list aria-label="Cidades de destino" style="height:110px;width:260px;overflow:auto;border:1px solid">' + ['Aracaju', 'Belém', 'Campinas', 'Curitiba', 'Fortaleza', 'Goiânia', 'Londrina', 'Manaus', 'Niterói', 'Olinda', 'Palmas', 'Salvador', 'Santos', 'Teresina'].map((c) => '<div role=listitem><button onclick="ev(\'destino\',\'' + c + '\')">' + c + '</button></div>').join('') + '</div><label>Assento <select onchange="ev(\'assento\',this.value)"><option>Janela<option>Corredor<option>Meio</select></label>'

const serve = (port) =>
  createServer((q, s) => {
    if (q.method === 'POST') {
      let b = ''
      q.on('data', (d) => (b += d)).on('end', () => {
        events.push(JSON.parse(b))
        s.end()
      })

      return
    }
    const url = new URL(q.url, 'http://l')
    const page = pages[url.pathname.slice(1)] ?? ''
    s.setHeader('content-type', 'text/html; charset=utf-8').end(page.replaceAll('__C__', url.searchParams.get('c') ?? ''))
  }).listen(port, '127.0.0.1')

serve(8765)
serve(8766)
