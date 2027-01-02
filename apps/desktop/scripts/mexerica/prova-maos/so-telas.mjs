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
const servidor = createServer((q, r) => {
  const u = new URL(q.url, 'http://x')
  if (u.pathname === '/ev') { eventos.push(decodeURIComponent(u.search.slice(1))); return r.end() }
  if (u.pathname === '/boleto.pdf') return r.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename=boleto.pdf' }).end('%PDF-1.4 teste')
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(paginas[u.pathname] ?? '')
})
export async function telas({ core, steps, driver, session, readWorkSteps, trilha, limpa, perguntas }) {
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${servidor.address().port}`
  let n = 0
  const foto = (nome) => { try { execFileSync('/usr/sbin/screencapture', ['-x', `${process.env.LAB_OUT}/tela-${nome}.png`]) } catch {} }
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
  const faz = async (nome, lista) => {
    const grant = await session('act')
    core.purchase.asked('clique ali')
    limpa(); perguntas.length = 0
    const id = 'tela-' + ++n
    const lido = readWorkSteps(lista)
    const comeu = lido && steps.start(grant, id, id, lido)
    const r = comeu && (await steps.wait(id, 60000))
    console.log('FAZ', nome, JSON.stringify(lista).slice(0, 200), '=>', r?.status ?? (lido ? 'não começou' : 'inválido'), (r?.steps ?? []).map((s) => [s.status, s.reason, s.ms].filter(Boolean).join(':')).join(', '), '| perguntas', JSON.stringify(perguntas.map((h) => [h.kind, h.to])), '| página', JSON.stringify(eventos.splice(0)), '|', trilha().slice(-6).join(' ; ').slice(0, 600))
    return r
  }
  const ponto = (...x) => { try { console.log(sh('/tmp/lab/ponto', ...x)) } catch (e) { console.log('PONTO', String(e).slice(0, 200)) } }
  const foco = (nome) => { const s = driver.surface(); console.log('FOCO', nome, JSON.stringify(s && driver.focus(s))) }
  const conta = (r, re) => console.log('NOS', JSON.stringify((r?.nodes ?? []).filter((x) => re.test(x.role) || re.test(x.label ?? x.title ?? '')).slice(0, 90).map((x) => [x.index, x.parent_index, x.depth, x.role, x.label ?? x.title ?? x.description ?? '', x.enabled, x.frame && [x.frame.x, x.frame.y, x.frame.width, x.frame.height].map(Math.round).join(',')])))
  const FINDER = 'com.apple.finder'
  sh('/bin/mkdir', '-p', '/tmp/obra-menu'); for (const a of ['lista.txt', 'velho.txt']) writeFileSync('/tmp/obra-menu/' + a, 'x')
  for (let k = 0; k < 2; k++) {
    sh('/usr/bin/open', '/tmp/obra-menu'); await wait(3000)
    const r0 = await crua('finder-antes-' + k); if (!k) conta(r0, /lista|velho/)
    const alvo = (r0?.nodes ?? []).find((x) => /^lista/.test(x.label ?? x.title ?? ''))
    await faz('botao direito ' + k, [{ action: 'right_click', role: alvo?.role ?? 'AXTextField', label: 'lista.txt' }]); await wait(800)
    foto('menu-' + k); foco('menu'); ponto(FINDER, 'cadeia')
    const r = await crua('finder-menu-' + k); conta(r, /AXMenu|Obter Info|Duplicar|Renomear|Get Info|Duplicate/)
    await faz('item ' + k, [C('AXMenuItem', k ? 'Duplicar' : 'Obter Informações')]); await wait(500)
    await faz('escape ' + k, [K('escape')]); foto('depois-' + k); foco('depois')
    sh('/usr/bin/osascript', '-e', 'tell application "System Events" to key code 53'); await wait(500); foco('esc de fora')
  }
  for (const b of ['com.apple.Notes', 'com.apple.reminders', 'com.apple.iCal', 'com.apple.freeform', 'com.apple.Maps', 'com.apple.Photos', 'com.apple.Home', 'com.apple.journal', 'com.apple.Passwords', 'com.apple.stocks', 'com.apple.VoiceMemos', 'com.apple.news']) {
    try { sh('/usr/bin/open', '-b', b) } catch { console.log('SEM', b); continue }
    await wait(7000); foto('app-' + b)
    console.log('JANELAS', b, sh('/usr/bin/osascript', '-e', `tell application "System Events" to tell (first process whose frontmost is true) to get {name, role of windows, subrole of windows, name of windows}`))
    foco(b); ponto(b, 'cadeia')
    const r = await crua('app-' + b); conta(r, /AXButton|AXSheet|AXWindow|AXHeading|Welcome|Bem-vind|Novidades/i)
    const c = (r?.nodes ?? []).find((x) => x.role === 'AXButton' && /^(Continu|Get Started|Not Now|Agora Não|Começar)/i.test(x.label ?? x.title ?? ''))
    if (!c) { console.log('SEM-AVISO', b); continue }
    for (let k = 0; k < 2; k++) await faz('continuar ' + b + ' ' + k, [C('AXButton', c.label ?? c.title)])
    foto('apos-' + b); await faz('return ' + b, [K('return')]); await crua('apos-' + b)
  }
}
