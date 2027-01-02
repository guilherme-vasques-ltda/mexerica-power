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
let troca = null
paginas['/recado'] = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Bia</title><h1>Bia</h1><label>Mensagem <textarea id=m></textarea></label><p><label>Assunto <input id=a></label><p><button>Enviar</button><p id=s></p><script>const m=document.getElementById('m');document.querySelector('button').onclick=()=>{fetch('/recado',{method:'POST',body:m.value});m.value='';document.getElementById('s').textContent='Enviada'};setInterval(async()=>{const t=await(await fetch('/troca')).text();if(t)m.value=t},60)</script></html>`
const precos = (linhas, rota) => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Preços</title><style>body{font:16px system-ui;margin:30px}td{padding:8px}</style><h1>Preços</h1><table>${Array.from({ length: linhas }, (_, i) => `<tr><td>Produto ${i + 1}</td><td>R$ ${i + 10},00</td></tr>`).join('')}</table><p id=n></p><script>const v=location.search.slice(1).split('&')[0];document.getElementById('n').innerHTML=[2,3].map(p=>'<a href="${rota}?'+v+'&p='+p+'">Página '+p+'</a>').join(' ')</script></html>`
paginas['/precos'] = precos(60, '/precos')
paginas['/precos-media'] = precos(25, '/precos-media')
paginas['/precos-longe'] = precos(150, '/precos-longe')
const servidor = createServer((q, r) => {
  const u = new URL(q.url, 'http://x')
  if (u.pathname === '/troca') { const t = troca?.() ?? ''; if (t) troca = null; return r.end(t) }
  if (u.pathname === '/valores') { const v = JSON.parse(decodeURIComponent(u.search.slice(1))); if (v[0] === vez) valores = v; return r.end() }
  if (q.method === 'POST') { let c = ''; q.on('data', (d) => (c += d)); q.on('end', () => { enviados.push(c); r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<title>Pronto</title><h1>Reserva recebida</h1>') }); return }
  if (u.pathname === '/ev') { eventos.push(decodeURIComponent(u.search.slice(1))); return r.end() }
  if (u.pathname === '/boleto.pdf') return r.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename=boleto.pdf' }).end('%PDF-1.4 teste')
  if (u.pathname.startsWith('/precos') && u.searchParams.has('p')) enviados.push('p' + u.searchParams.get('p'))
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
    console.log('COMECA', new Date().toISOString().slice(17, 23), nome)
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
  const APP = 'test.datas', ICAL = 'com.apple.iCal', CHROME = 'com.google.Chrome', LEMBRETES = 'com.apple.reminders'
  paginas['/datas'] = '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Datas</title><form method=post><label>Dia <input type=date id=dia name=dia></label><p><label>Hora <input type=time id=hora name=hora></label><p><label>Quando <input type=datetime-local id=quando name=quando></label><p><button>Agendar</button></form>' + espia
  const EDGE = 'com.microsoft.edgemac', N = Number(process.env.VEZES || 10)
  const D = (role, label, text) => ({ action: 'type', role, label, text })
  const placar = {}
  const conta1 = (onde, ok, ms, extra) => { const p = (placar[onde] ??= { ok: 0, de: 0, pior: 0 }); p.de++; if (ok) p.ok++; p.pior = Math.max(p.pior, ms); console.log(ok ? 'ok    ' : 'FALHA ', onde, ms + 'ms', extra) }
  const par = (k) => [`202${7 + (k % 3)}-${String(1 + ((k * 5) % 12)).padStart(2, '0')}-${String(1 + ((k * 7) % 28)).padStart(2, '0')}`, `${String((k * 5) % 24).padStart(2, '0')}:${String((k * 15) % 60).padStart(2, '0')}`]
  const passo = async (nome, l, t) => { const r = await faz(nome, l, t); if (r?.status !== 'done' && /junto|escreve/.test(nome)) { console.log('FRENTE-NEGADA', JSON.stringify(driver.surface())); ponto('janelas'); await crua('negada') } return { r, ms: (r?.steps ?? []).reduce((a, x) => a + x.ms, 0), ok: r?.status === 'done' } }
  const lido = (b) => sh('/tmp/lab/datas', b, 'mostra').split('\n').filter((l) => /^DATAS  AXDate/.test(l)).map((l) => /v=\S*\(([^)]*)\)/.exec(l)?.[1] ?? '')
  // What a date of an app says, in the time of this Mac.
  const local = (v) => { const d = new Date(v.replace(' +0000', 'Z').replace(' ', 'T')); return [d.toLocaleDateString('sv-SE'), d.toLocaleTimeString('sv-SE').slice(0, 5)] }
  const app = async () => {
    try { execFileSync('/usr/bin/open', ['/Applications/Datas.app'], { encoding: 'utf8' }) } catch (e) { console.log('ABRIR', String(e)) }
    await wait(5000); datas(APP, 'mostra'); ponto('janelas')
    for (let k = 0; k < N; k++) {
      const [d, h] = par(k)
      for (const [at, label, text, quer] of [[0, 'data', d, (v) => v[0] === d], [1, 'hora', h, (v) => v[1] === h], [2, 'ambos', `${d} ${h}`, (v) => v.join(' ') === `${d} ${h}`], [3, 'Início', `${d} ${h}`, (v) => v.join(' ') === `${d} ${h}`]]) {
        const { ms, ok } = await passo('app ' + label, [D('AXDateTimeArea', label, text)])
        const v = local(lido(APP)[at] ?? ''); conta1('app ' + label, ok && quer(v), ms, `${text} => ${v.join(' ')}`)
      }
    }
    for (const t of ['18/02/2027', '15:45', '2027-02-30']) { const { ok } = await passo('app recusa', [D('AXDateTimeArea', 'data', t)]); conta1('app recusa', !ok, 0, t) }
    log(); sh('/usr/bin/pkill', '-x', 'Datas')
  }
  const site = async (b, nome, roles, sufixo = '', fixo, voltas = 2 * N) => {
    for (let k = 0; k < voltas; k++) {
      const [d, h] = fixo ?? par(k); vez = `${nome}${sufixo}-${k}`; valores = null; enviados.length = 0
      sh('/usr/bin/open', '-b', b, `${base}/datas?${vez}`); await wait(k ? 5000 : 15000)
      if (!k) { sh('/usr/bin/open', '-b', b, `${base}/datas?${vez}`); await wait(5000) }
      if (!k) { await crua('aquece'); await crua('pagina-' + nome + sufixo); datas(b, 'mostra'); console.log('CONTROLES', JSON.stringify((await faz('ver', []))?.screen?.controls)) }
      const escreve = [D(roles[0], 'Dia', d), D(roles[1], 'Hora', h), D(roles[0], 'Quando', `${d} ${h}`)]
      if (k % 2) {
        const { r, ok, ms } = await passo(`${nome} junto`, [...escreve, { ...C('AXButton', 'Agendar'), what: 'form' }], `t-${vez}`); await wait(700)
        conta1(nome + sufixo + ' junto', ok && enviados.join() === `dia=${d}&hora=${encodeURIComponent(h)}&quando=${encodeURIComponent(`${d}T${h}`)}`, Math.max(0, ...(r?.steps ?? []).slice(0, 3).map((x) => x.ms)), `${ms} ${JSON.stringify(enviados)}`)
        if (fixo) console.log('MISTURA', nome + sufixo, k, (r?.steps ?? []).map((x) => x.reason ?? x.status).join(), JSON.stringify(valores), JSON.stringify(enviados))
        continue
      }
      const { r, ms, ok } = await passo(`${nome} escreve`, [D(roles[0], 'Dia', d), D(roles[1], 'Hora', h), D(roles[0], 'Quando', `${d} ${h}`)], `t-${vez}`); await wait(700)
      conta1(nome + sufixo, ok && JSON.stringify(valores?.slice(2)) === JSON.stringify([d, h, `${d}T${h}`]), Math.max(0, ...(r?.steps ?? []).map((x) => x.ms)), `${d} ${h} => ${JSON.stringify(valores)} ${ms}`)
      if (fixo) { console.log('MISTURA', nome + sufixo, k, (r?.steps ?? []).map((x) => x.reason ?? x.status).join(), JSON.stringify(valores)); if (ok && JSON.stringify(valores?.slice(2)) !== JSON.stringify([d, h, `${d}T${h}`])) console.log('PRONTO-ERRADO', nome + sufixo) }
      if (!ok || k === 1) datas(b, 'mostra')
      const e = await passo(`${nome} envia`, [{ ...C('AXButton', 'Agendar'), what: 'form' }], `t-${vez}`); await wait(700)
      conta1(nome + sufixo + ' envio', e.ok && enviados.join() === `dia=${d}&hora=${encodeURIComponent(h)}&quando=${encodeURIComponent(`${d}T${h}`)}`, e.ms, JSON.stringify(enviados))
    }
    sh('/usr/bin/pkill', '-f', { Safari: 'Safari', Chrome: 'Google Chrome', Edge: 'Microsoft Edge' }[nome]); await wait(1500)
  }
  const agenda = async () => {
    sh('/usr/bin/open', '-b', ICAL); await wait(9000)
    await faz('agenda novo', [K('cmd+n')]); await wait(1200)
    const antes = await crua('agenda-campo'), campo = antes?.nodes?.find((x) => x.automation_id === 'QuickEventCell')
    await faz('agenda evento', [D('AXTextField', campo?.label ?? '', 'Dentista 14 de janeiro às 15h'), K('return')]); await wait(2500)
    await faz('agenda editar', [K('cmd+e')]); await wait(1500)
    const bt = (await crua('agenda-botao'))?.nodes?.find((x) => x.automation_id === 'date-time-button')
    if (bt) { await faz('agenda abre', [C('AXButton', bt.label)]); await wait(1000) }
    nos(await crua('agenda-datas'), 'agenda datas')
    for (let k = 0; k < N; k++) {
      const [d, h] = par(k), d2 = d.slice(0, 8) + String(Number(d.slice(8)) + 1).padStart(2, '0')
      const lista = [['start-datepicker', d], ['start-timepicker', h], ['end-datepicker', d2], ['end-timepicker', '23:15']]
      const { r, ok } = await passo('agenda', lista.map(([l, t]) => D('AXDateTimeArea', l, t))); const v = lido(ICAL).map(local)
      conta1('Calendário', ok && v[0]?.join(' ') === `${d} ${h}` && v[2]?.join(' ') === `${d2} 23:15`, Math.max(0, ...(r?.steps ?? []).map((x) => x.ms)), `${d} ${h} ${d2} => ${JSON.stringify(v)}`)
    }
    console.log('EVENTO', JSON.stringify((await crua('agenda-fim'))?.nodes?.filter((x) => /Dentista|date/.test(`${x.label} ${x.automation_id}`)).map((x) => [x.role, x.label, x.automation_id])))
    sh('/usr/bin/pkill', '-x', 'Calendar')
  }
  const lembretes = async () => {
    sh('/usr/bin/open', '-b', LEMBRETES); await wait(9000)
    for (const nome of ['Continuar', 'Agora Não']) await faz('lembretes ' + nome, [{ action: 'click', role: 'AXButton', label: nome, what: 'other' }])
    await faz('lembretes novo', [K('cmd+n')]); await wait(1500)
    await faz('lembretes titulo', [D('AXTextField', '_NS:31', 'Dentista')])
    await faz('lembretes detalhes', [C('AXButton', 'Editar Detalhes')]); await wait(2000)
    for (const c of ['Data', 'Horário']) {
      await faz('lembretes ' + c, [C('AXCheckBox', c)]); await wait(2500)
      if ((await crua('lembretes-aviso'))?.nodes?.some((x) => x.label === 'Continuar' && x.role === 'AXButton')) { await faz('lembretes aviso', [{ action: 'click', role: 'AXButton', label: 'Continuar', what: 'other' }]); await wait(1500) }
      for (let k = 0; k < N; k++) {
        const [d, h] = par(k), t = c === 'Data' ? d : h, { ms, ok } = await passo('lembretes ' + c, [D('AXDateTimeArea', '', t)])
        conta1('Lembretes ' + c, ok && local(lido(LEMBRETES)[0] ?? '').includes(t), ms, `${t} => ${JSON.stringify(lido(LEMBRETES).map(local))}`)
      }
    }
  }
  console.log('FUSO', Intl.DateTimeFormat().resolvedOptions().timeZone, sh('/bin/date'))
  const recado = async (b, nome) => {
    const M = D('AXTextArea', 'Mensagem', 'Oi da IA'), E = { ...C('AXButton', 'Enviar'), what: 'message', to: 'Bia' }
    for (let k = 0; k < 30; k++) {
      const caso = ['igual', 'muda', 'assunto'][k % 3]; vez = `${nome}-r${k}`; enviados.length = 0
      sh('/usr/bin/open', '-b', b, `${base}/recado?${vez}`); await wait(k ? 4500 : 20000)
      if (!k) { await crua('recado-' + nome); console.log('CONTROLES', JSON.stringify((await faz('ver', []))?.screen?.controls)) }
      await passo('recado escreve ' + nome, [M], `t-${vez}`)
      if (caso === 'assunto') await passo('recado assunto ' + nome, [D('AXTextField', 'Assunto', 'Hoje')], `t-${vez}`)
      perguntas.length = 0
      if (caso === 'muda') troca = () => (perguntas.length ? 'Texto da pessoa' : '')
      const { ok, ms } = await passo('recado envia ' + nome, [E], `t-${vez}`); troca = null; await wait(600)
      const vistas = perguntas.map((h) => h.message ?? null), quer = caso === 'muda' ? ['Oi da IA', 'Texto da pessoa'] : ['Oi da IA']
      conta1(`recado ${nome} ${caso}`, JSON.stringify(vistas) === JSON.stringify(quer) && enviados.join('|') === quer.at(-1), ms, `${ok} ${JSON.stringify(vistas)} ${JSON.stringify(enviados)}`)
    }
    sh('/usr/bin/pkill', '-f', { Safari: 'Safari', Chrome: 'Google Chrome' }[nome]); await wait(1500)
  }
  const links = async (b, nome) => {
    for (let k = 0; k < 42; k++) {
      const caso = ['visto', 'rola'][k % 2], qual = ['/precos', '/precos-media', '/precos-longe'][(k >> 1) % 3]; vez = `${nome}-l${k}`; enviados.length = 0
      sh('/usr/bin/open', '-b', b, `${base}${qual}?${vez}`); await wait(k ? 4500 : 20000)
      if (k === 0 || k === 2) await crua('precos' + k + '-' + nome)
      if (caso !== 'direto') await faz('links ver ' + nome, [], `t-${vez}`)
      if (caso === 'rola') await faz('links rola ' + nome, [{ action: 'window_scroll', direction: 'down', amount: 10 }], `t-${vez}`)
      const { r, ok, ms } = await passo('links clica ' + nome, [C('AXLink', 'Página 3')], `t-${vez}`); await wait(900)
      conta1(`link ${nome} ${qual} ${caso}`, ok && enviados.join() === 'p3', ms, `${r?.status} ${r?.steps?.[0]?.reason ?? ''} ${JSON.stringify(enviados)}`)
    }
    sh('/usr/bin/pkill', '-f', { Safari: 'Safari', Chrome: 'Google Chrome' }[nome]); await wait(1500)
  }
  sh('/usr/bin/open', '-b', SAFARI); await wait(4000)
  await links(SAFARI, 'Safari')
  await links(CHROME, 'Chrome')
  console.log('PLACAR', JSON.stringify(placar, null, 1))
}
