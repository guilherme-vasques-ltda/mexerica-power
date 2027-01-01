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
  const abre = async (p) => { sh('/usr/bin/open', '-b', SAFARI, base + p); await wait(4000); eventos.length = 0 }
  const ponto = (...x) => console.log(sh('/tmp/lab/ponto', ...x))
  const certo = { ok: 0, errado: 0, nada: 0 }
  await abre('/div'); await wait(6000)
  for (const v of ['/li', '/div', '/tabela', '/antes']) {
    await abre(v)
    const g = await session('act'); const cap = core.runtime.checkCapture(g)
    const r = cap.kind === 'allowed' ? await crua(v.slice(1)) : null
    const nomes = r ? (await import('../../../electron/main/mexerica/skyberga/window-view.ts')).windowView(r).controls.filter((c) => c.role === 'AXButton' && c.label.startsWith('Cancelar')).map((c) => c.label) : []
    console.log('NOMES', v, JSON.stringify(nomes))
    await faz(v + ' sem dizer qual', [{ ...C('AXButton', 'Cancelar'), ends: 'delete', to: 'Boné preto' }])
    for (const [i, nome] of nomes.entries()) {
      await abre(v)
      const l = [{ ...C('AXButton', nome), ends: 'delete', to: itens[(i + 1) % 4][0] }]
      const grant = await session('act'); limpa(); perguntas.length = 0; eventos.length = 0
      const id = 'igual-' + ++n; core.purchase.asked('cancela o pedido')
      steps.start(grant, id, id, readWorkSteps(l)); const rel = await steps.wait(id, 60000); await wait(700)
      const quem = eventos.splice(0)
      if (!quem.length) certo.nada++; else if (quem.length === 1 && quem[0] === itens[i][2]) certo.ok++; else certo.errado++
      console.log('IGUAL', v, i, JSON.stringify(rel?.steps?.at(-1)), 'perguntou', JSON.stringify(perguntas.map((h) => [h.kind, h.to])), 'página', JSON.stringify(quem), 'esperado', itens[i][2], trilha().slice(-4).join(' ; ').slice(0, 300))
    }
  }
  console.log('PLACAR', JSON.stringify(certo))
  for (const v of ['/opcoes', '/caixas'])
    for (const d of ['sexta', 'sábado']) for (let k = 0; k < 3; k++) { await abre(v); await faz(v + ' ' + d, [C('AXRadioButton', d)]) }
  await abre('/caixas'); await faz('termos', [C('AXCheckBox', 'Aceito os termos')])
  await abre('/baixa'); await faz('baixa', [C('AXLink', 'Baixar boleto')]); await wait(2500)
  ponto('janelas'); ponto(SAFARI, 'folhas'); await crua('aviso'); foto('aviso')
  sh('/usr/bin/open', '-b', 'com.apple.iCal'); await wait(9000)
  await faz('agenda', [C('AXButton', 'Adicionar Evento')]); await wait(1500); foto('agenda'); ponto('janelas')
  const g = await crua('agenda')
  console.log('AGENDA', JSON.stringify((g?.nodes ?? []).filter((x) => /Button|Text/.test(x.role)).map((x) => [x.role, x.label, x.title, x.description]).slice(0, 40)))
  const s0 = driver.surface(); console.log('FOCO', JSON.stringify(s0 && driver.focus(s0)))
  await faz('agenda', [{ action: 'type', role: 'AXTextField', label: 'Novo Evento Rápido', text: 'Dentista amanhã às 15:00' }, K('return')]); await wait(1500)
  await crua('agenda-depois'); foto('agenda-depois')
}
