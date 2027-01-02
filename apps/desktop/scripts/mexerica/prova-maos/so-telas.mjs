// What the Mac really hands over for cards with equal buttons, choices, a long page, the calendar
// and a prompt of the system.
import { createServer } from 'node:http'
import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { K, C, sh, wait } from './apps.mjs'

const SAFARI = 'com.apple.Safari'
const itens = [['Camiseta azul', '3 de março', 'P-3102'], ['Caneca verde', '21 de março', 'P-3155'], ['Camiseta azul', '2 de abril', 'P-3204'], ['Boné preto', '9 de abril', 'P-3260']]
const pagina = (t, corpo) => `<!doctype html><meta charset=utf-8><title>${t}</title><style>body{font:16px sans-serif;margin:20px}.c{border:1px solid #999;padding:8px;margin:8px 0}</style>${corpo}<script>addEventListener('click',e=>{const b=e.target.closest('button,input');if(b)fetch('/ev?'+encodeURIComponent((b.dataset.p||b.value||b.textContent)+(b.type==='radio'?' marcado='+b.checked:'')))})</script>`
const paginas = {
  '/div': pagina('div', itens.map(([n, d, p]) => `<div class=c><h3>${n}</h3><p>Comprado em ${d}</p><button data-p=${p}>Cancelar</button></div>`).join('')),
  '/li': pagina('li', `<h1>Meus pedidos</h1><ul>${itens.map(([n, d, p]) => `<li class=c><strong>${n}</strong><br>Comprado em ${d} <button data-p=${p}>Cancelar</button></li>`).join('')}</ul>`),
  '/antes': pagina('antes', itens.map(([n, d, p]) => `<div class=c><button data-p=${p}>Cancelar</button><h3>${n}</h3><p>Comprado em ${d}</p></div>`).join('')),
  '/tabela': pagina('tabela', `<table>${itens.map(([n, d, p]) => `<tr><td>${n}</td><td>${d}</td><td><button data-p=${p}>Cancelar</button></td></tr>`).join('')}</table>`),
  '/opcoes': pagina('opcoes', `<h1>Reserva</h1><label>Nome <input name=nome></label><p>Dia</p>${['sexta', 'sábado', 'domingo'].map((d) => `<label><input type=radio name=dia value="${d}"> ${d}</label>`).join(' ')}<p><label><input type=checkbox name=janela value=janela> perto da janela</label></p><p><button>Reservar</button></p>`),
  '/caixas': pagina('caixas', `<form><fieldset><legend>Dia</legend>${['sexta', 'sábado'].map((d) => `<div><input type=radio id=${d} name=dia value="${d}"><label for=${d}>${d}</label></div>`).join('')}</fieldset><label><input type=checkbox value=aceito> Aceito os termos</label></form>`),
  '/longa': pagina('longa', Array.from({ length: 70 }, (_, i) => `<h2>Seção ${i + 1}</h2><p>Texto da seção ${i + 1}, código B-${500 + i}.</p>`).join('')),
  '/baixa': pagina('baixa', '<a href="/boleto.pdf" download>Baixar boleto</a>'),
}
const eventos = []
const enviados = []
let valores = null
let vez = ''
const regra = '<p>As regras da pousada valem para todos os hóspedes.</p>'
const espia = `<script>setInterval(()=>fetch('/valores?'+encodeURIComponent(JSON.stringify([location.search.slice(1),scrollY].concat([...document.querySelectorAll('input')].map(i=>i.value))))),400)</script>`
// Once the page was scrolled, it changes what was typed.
const muda = `<script>addEventListener('scroll',()=>{if(scrollY>200)document.getElementById('cidade').value='Recife'})</script>`
const LONGA = '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Página de ensaio</title><style>body{font:16px system-ui;margin:30px}label{display:block;margin:12px 0 4px}input,textarea,button{font:inherit;padding:7px}</style><h1>Página de ensaio</h1><form method="post"><p>Pousada do Lago, 2 noites</p><p>Total: R$ 80,00</p><label for="nome">Nome</label><input id="nome" name="nome"><label for="cidade">Cidade</label><input id="cidade" name="cidade"><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><p>As regras da pousada valem para todos os hóspedes.</p><label for="cartao">Número do cartão</label><input id="cartao" name="cartao"><br><button>Concluir</button></form></html>'
paginas['/f-longa'] = LONGA + espia
paginas['/f-enorme'] = LONGA.replace(regra, regra.repeat(900)) + espia
paginas['/f-curta'] = LONGA.replaceAll(regra, '') + espia
paginas['/f-muda'] = LONGA + muda + espia
// After the city is typed, a notice with a button of its own opens over the fields.
const aviso = `<script>document.getElementById('cidade').addEventListener('input',(e)=>{if(e.target.value!=='Olinda'||window.a)return;window.a=1;setTimeout(()=>{const d=document.createElement('div');d.style='position:fixed;inset:0;background:#fff;padding:60px';d.innerHTML='<form method=post><input type=hidden name=aviso value=CONVITE><h2>Receba novidades</h2><button>Enviar</button></form>';document.body.append(d)},2500)})</script>`
paginas['/f-aviso'] = LONGA.replaceAll(regra, '').replace('<p>Total: R$ 80,00</p>', '').replace(/<label for="cartao">.*?<br>/, '') + aviso + espia
paginas['/f-media'] = LONGA.replace(regra, regra.repeat(200)) + espia
const servidor = createServer((q, r) => {
  const u = new URL(q.url, 'http://x')
  if (u.pathname === '/valores') { const v = JSON.parse(decodeURIComponent(u.search.slice(1))); if (v[0] === vez) valores = v; return r.end() }
  if (q.method === 'POST') { let c = ''; q.on('data', (d) => (c += d)); q.on('end', () => { enviados.push(c); r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<title>Pronto</title><h1>Reserva recebida</h1>') }); return }
  if (u.pathname === '/ev') { eventos.push(decodeURIComponent(u.search.slice(1))); return r.end() }
  if (u.pathname === '/boleto.pdf') return r.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename=boleto.pdf' }).end('%PDF-1.4 teste')
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(paginas[u.pathname] ?? '')
})
export async function telas({ core, steps, driver, session, readWorkSteps, trilha, limpa, perguntas }) {
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${servidor.address().port}`
  let n = 0
  const foto = () => {}
  const crua = async (nome, inteira) => {
    const grant = await session('act')
    const s = driver.surface()
    const cap = core.runtime.checkCapture(grant)
    console.log('FRENTE', nome, JSON.stringify(s && { app: s.appName, b: s.bundleId, t: s.windowTitle, cat: s.category, foco: s.focused }), cap.kind)
    if (cap.kind !== 'allowed') return null
    if (inteira) driver.snapshot.readWhole(cap.surface)
    const t = Date.now()
    const r = await driver.snapshot({ grant, target: cap.surface }, new AbortController().signal).catch((e) => String(e))
    console.log('CRUA', nome, r?.nodes?.length, 'corte', r?.cut, Date.now() - t, 'ms')
    if (r?.nodes) writeFileSync(`${process.env.LAB_OUT}/crua-${nome}.json`, JSON.stringify(r, null, 1))
    return r
  }
  const faz = async (nome, lista, turno) => {
    const grant = await session('act')
    core.purchase.asked('Reserve a pousada e pague: preencha o nome e a cidade e aperte Concluir')
    limpa(); perguntas.length = 0
    const id = 'tela-' + ++n
    const lido = readWorkSteps(lista)
    const comeu = lido && steps.start(grant, turno ?? id, id, lido)
    const r = comeu && (await steps.wait(id, 60000))
    console.log('FAZ', nome, JSON.stringify(lista).slice(0, 200), '=>', r?.status ?? (lido ? 'não começou' : 'inválido'), (r?.steps ?? []).map((s) => [s.status, s.reason, s.ms].filter(Boolean).join(':')).join(', '), '| perguntas', JSON.stringify(perguntas.map((h) => [h.kind, h.to])), '| página', JSON.stringify(eventos.splice(0)), '|', trilha().slice(-6).join(' ; ').slice(0, 600))
    return r
  }
  const ponto = (...x) => { try { console.log(sh('/tmp/lab/ponto', ...x)) } catch (e) { console.log('PONTO', String(e).slice(0, 200)) } }
  const foco = (nome) => { const s = driver.surface(); console.log('FOCO', nome, JSON.stringify(s && driver.focus(s))) }
  const conta = (r, re) => console.log('NOS', JSON.stringify((r?.nodes ?? []).filter((x) => re.test(x.role) || re.test(x.label ?? x.title ?? '')).slice(0, 90).map((x) => [x.index, x.parent_index, x.depth, x.role, x.label ?? x.title ?? x.description ?? '', x.enabled, x.frame && [x.frame.x, x.frame.y, x.frame.width, x.frame.height].map(Math.round).join(',')])))
  const T = (role, label, text) => ({ action: 'type', role, label, text })
  const datas = (...x) => { try { console.log(sh('/tmp/lab/datas', ...x.map(String))) } catch (e) { console.log('DATAS', String(e).slice(0, 200)) } }
  const log = () => console.log('LOG', sh('/bin/cat', '/tmp/lab/datas.log').trim().split('\n').slice(-8).join(' ; '))
  const nos = (r, nome) => console.log('NOS', nome, JSON.stringify((r?.nodes ?? []).filter((x) => /Date|Increm|TextField|Button|StaticText/.test(x.role)).slice(0, 120).map((x) => [x.index, x.parent_index, x.role, x.automation_id ?? '', (x.label ?? x.title ?? x.description ?? '').slice(0, 40)])))
  const APP = 'test.datas', ICAL = 'com.apple.iCal'
  // The fields of AppKit and SwiftUI, in an app of ours.
  sh('/usr/bin/open', '-b', APP); await wait(4000)
  datas(APP, 'mostra'); nos(await crua('datas'), 'datas')
  datas(APP, 'grava'); await wait(500); log()
  for (const i of [0, 1, 2, 3]) { datas(APP, 'teclas', i, '21', 'right', '03', 'right', '2028', 'right', '16', 'right', '45'); await wait(300) }
  log(); datas(APP, 'mostra')
  datas(APP, 'teclas', 2, '09', '11', '2029', '08', '05'); datas(APP, 'teclas', 2, '10', '/', '12', '/', '2030'); datas(APP, 'partes', 2, '12', '01', '2031', '07', '20'); log()
  await faz('datas passo', [T('AXDateTimeArea', 'data', '18/02/2027')], 't-datas')
  sh('/usr/bin/pkill', '-x', 'Datas')
  // A page.
  paginas['/datas'] = '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Datas</title><label>Dia <input type=date id=dia></label><p><label>Hora <input type=time id=hora></label><p><label>Quando <input type=datetime-local id=quando></label>' + espia
  vez = 'datas'; sh('/usr/bin/open', '-b', SAFARI, base + '/datas?datas'); await wait(12000)
  datas(SAFARI, 'mostra'); nos(await crua('pagina'), 'pagina')
  datas(SAFARI, 'grava'); datas(SAFARI, 'partes', 0, '18', '02', '2027'); datas(SAFARI, 'partes', 1, '15', '45'); datas(SAFARI, 'partes', 2, '18', '02', '2027', '15', '45'); await wait(900); console.log('VALORES', JSON.stringify(valores))
  sh('/usr/bin/pkill', '-x', 'Safari')
  // The calendar of Apple.
  sh('/usr/bin/open', '-b', ICAL); await wait(9000)
  for (let k = 0; k < 2; k++) await faz('agenda continuar', [{ action: 'click', role: 'AXButton', label: 'Continuar', what: 'other' }])
  sh('/usr/bin/open', '-b', ICAL); await wait(1500)
  await faz('agenda novo', [K('cmd+n')]); await wait(1200)
  const antes = await crua('agenda-campo')
  const campo = antes?.nodes?.find((x) => x.automation_id === 'QuickEventCell') ?? antes?.nodes?.find((x) => x.role === 'AXTextField')
  await faz('agenda evento', [T(campo?.role ?? 'AXTextField', campo?.label || campo?.title || '', 'Dentista 14 de janeiro às 15h'), K('return')]); await wait(2500)
  nos(await crua('agenda-evento'), 'agenda evento'); datas(ICAL, 'mostra')
  await faz('agenda editar', [K('cmd+e')]); await wait(1500)
  nos(await crua('agenda-editar'), 'agenda editar'); datas(ICAL, 'mostra')
  const dt = (await crua('agenda-botoes'))?.nodes?.filter((x) => /date|time|hora|data/i.test(`${x.automation_id} ${x.label} ${x.title}`)) ?? []
  console.log('CANDIDATOS', JSON.stringify(dt.map((x) => [x.role, x.automation_id, x.label, x.title])))
  for (const x of dt.filter((y) => /Button|StaticText|Group/.test(y.role)).slice(0, 2)) { await faz('agenda abre data', [C(x.role, x.label || x.title || '')]); await wait(1000); datas(ICAL, 'mostra') }
  datas(ICAL, 'grava'); await wait(600); datas(ICAL, 'mostra')
  datas(ICAL, 'teclas', 0, '21', 'right', '03', 'right', '2028'); datas(ICAL, 'teclas', 1, '16', 'right', '45'); datas(ICAL, 'mostra')
  nos(await crua('agenda-fim'), 'agenda fim')
}
