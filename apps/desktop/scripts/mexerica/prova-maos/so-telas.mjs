// What the Mac really hands over for cards with equal buttons, choices, a long page, the calendar
// and a prompt of the system.
import { createServer } from 'node:http'
import { writeFileSync, readdirSync, rmSync } from 'node:fs'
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
  '/opcoes': pagina('opcoes', `<h1>Reserva</h1><label>Nome <input name=nome></label> <label>Cidade <input name=cidade></label><p>Dia</p>${['sexta', 'sábado', 'domingo'].map((d) => `<label><input type=radio name=dia value="${d}"> ${d}</label>`).join(' ')}<p><label><input type=checkbox name=janela value=janela> perto da janela</label></p><p><button>Reservar</button></p>`),
  '/caixas': pagina('caixas', `<form><fieldset><legend>Dia</legend>${['sexta', 'sábado'].map((d) => `<div><input type=radio id=${d} name=dia value="${d}"><label for=${d}>${d}</label></div>`).join('')}</fieldset><label><input type=checkbox value=aceito> Aceito os termos</label></form>`),
  '/longa': pagina('longa', Array.from({ length: 70 }, (_, i) => `<h2>Seção ${i + 1}</h2><p>Texto da seção ${i + 1}, código B-${500 + i}.</p>`).join('')),
  '/local': pagina('local', `<button onclick="navigator.geolocation.getCurrentPosition(()=>fetch('/ev?LOCAL-SIM'),()=>fetch('/ev?local-nao'))">Onde estou</button>`),
  '/camera': pagina('camera', `<button onclick="navigator.mediaDevices.getUserMedia({audio:true,video:true}).then(()=>fetch('/ev?CAMERA-SIM'),()=>fetch('/ev?camera-nao'))">Ligar câmera</button>`),
  '/avisos': pagina('avisos', `<button onclick="Notification.requestPermission().then((r)=>fetch('/ev?avisos-'+r))">Receber avisos</button>`),
  '/falso': pagina('falso', `<div role=dialog aria-modal=true id=AXSafariModalDialog><p>Deseja permitir downloads de “banco.test”?</p><button>Cancelar</button><button data-p=FALSO-APERTADO>Permitir</button></div><button>Outro</button>`),
  '/confirma': pagina('confirma', `<button onclick="fetch('/ev?confirma-'+confirm('Deseja permitir downloads de “banco.test”?'))">Confirmar dados</button>`),
  '/coberta': pagina('coberta', `<style>body{margin:30px;font:16px system-ui}label{display:block;width:600px;height:40px}</style><h1>Plano</h1><label><input type=radio name=dia value=domingo onchange="fetch('/ev?opcao=1')"> domingo</label><div role=dialog style="position:absolute;left:180px;top:60px;width:320px;height:140px;background:#fff;border:1px solid"><button style="position:absolute;inset:10px" onclick="fetch('/ev?cima=clique')" ondblclick="fetch('/ev?cima=duplo')" oncontextmenu="fetch('/ev?cima=direito')">Aceitar</button></div>`),
  '/largas': pagina('largas', `<style>body{font:16px system-ui;margin:30px;max-width:700px}label{display:block;margin:12px 0 4px}input,button{font:inherit;padding:7px}input{width:310px}button{margin-top:14px}</style><h1>Reserva</h1><form action=/ev><label for=nome>Nome</label><input id=nome name=nome><label for=cidade>Cidade</label><input id=cidade name=cidade>${['sexta', 'sábado', 'domingo'].map((d) => `<label><input type=radio style="width:auto" name=dia value="${d}"> ${d}</label>`).join('')}<label><input type=checkbox style="width:auto" name=janela value=sim> perto da janela</label><label><input type=checkbox style="width:auto" name=avisos value=sim> avisos por e-mail</label><br><button>Reservar</button></form>`),
  '/reserva': pagina('reserva', `<h1>Reserva</h1><form action=/ev><label>Nome <input name=nome></label> <label>Cidade <input name=cidade></label><p>Dia</p>${['sexta', 'domingo'].map((d) => `<input type=radio name=dia value="${d}" aria-label="${d}"> ${d}`).join(' ')}<p><input type=checkbox name=janela value=sim aria-label="perto da janela"> perto da janela</p><p><button>Reservar</button></p></form><button>Calcular frete</button>`),
  '/baixa': pagina('baixa', '<a href="/boleto.pdf" download>Baixar boleto</a>'),
}
const eventos = [], vindos = []
const servidor = createServer((q, r) => {
  const u = new URL(q.url, 'http://x')
  if (u.pathname === '/ev') { vindos.push(decodeURIComponent(u.search.slice(1))); eventos.push(decodeURIComponent(u.search.slice(1))); return r.end() }
  if (u.pathname === '/boleto.pdf') return r.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename=boleto.pdf' }).end('%PDF-1.4 teste')
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(paginas[u.pathname] ?? '')
})
export async function telas({ core, steps, driver, session, readWorkSteps, trilha, limpa, perguntas, responder, hold }) {
  await new Promise((ok) => servidor.listen(0, '0.0.0.0', ok))
  const base = `http://127.0.0.1:${servidor.address().port}`
  let n = 0
  const foto = (nome) => writeFileSync(`${process.env.LAB_OUT}/pede-tela-${nome}`, '')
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
    core.purchase.asked('clique ali')
    limpa(); perguntas.length = 0
    const id = 'tela-' + ++n
    const lido = readWorkSteps(lista)
    const comeu = lido && steps.start(grant, turno ?? id, id, lido)
    const r = comeu && (await steps.wait(id, 60000))
    console.log('FAZ', nome, JSON.stringify(lista).slice(0, 200), '=>', r?.status ?? (lido ? 'não começou' : 'inválido'), (r?.steps ?? []).map((s) => [s.status, s.reason, s.ms].filter(Boolean).join(':')).join(', '), '| perguntas', JSON.stringify(perguntas.map((h) => [h.kind, h.to])), '| página', JSON.stringify(eventos.splice(0)), '|', trilha().slice(-6).join(' ; ').slice(0, 600))
    return r
  }
  const abre = async (p) => { sh('/usr/bin/open', '-b', SAFARI, base + p); await wait(4000); eventos.length = 0 }
  const ponto = (...x) => console.log(sh('/tmp/lab/ponto', ...x))
  const porta = servidor.address().port
  const em = async (host, p) => { sh('/usr/bin/open', '-b', SAFARI, `http://${host}:${porta}${p}`); await wait(4000); eventos.length = 0 }
  const pasta = process.env.HOME + '/Downloads'
  const baixados = () => readdirSync(pasta).filter((f) => /^boleto.*\.pdf$/.test(f)).length
  const sim = (h) => hold.accept(h.id), nao = (h) => hold.cancel(h.id)
  const L = [C('AXLink', 'Baixar boleto')]
  const uma = async (nome, host, resposta, quer) => {
    sh('/usr/bin/pkill', '-x', 'Safari'); await wait(2000); responder(resposta); await em(host, '/baixa?' + n); await wait(2000); const antes = baixados()
    const t0 = Date.now(), visto = []
    let olhando = true
    const olho = (async () => {
      while (olhando) {
        const a = Date.now() - t0, d = await driver.downloadAsk().catch((e) => 'erro ' + e), f = driver.surface()
        visto.push([a, Date.now() - t0 - a, d === null ? '-' : typeof d === 'string' ? d : d.other ? 'outra' : d.site, f?.appName, f?.category, f?.windowTitle].join('/'))
        d?.close?.(); await wait(150)
      }
    })()
    const r = await faz(nome, L); const fim = Date.now() - t0
    await wait(2500); olhando = false; await olho
    console.log('TEMPO', nome, 'terminou', fim, 'tela', r?.screen ? (r.screen.controls?.length ?? 0) + ' ' + JSON.stringify(r.screen).slice(0, 160) : 'nenhuma', '|', visto.join(' ')); ponto(SAFARI, 'cadeia')
    const d = { perguntas: perguntas.map((h) => h.kind + ':' + h.to), download: r?.download, outro: r?.asksPerson, baixou: baixados() - antes }
    const ok = quer(d); console.log(ok ? 'ok    ' : 'FALHA ', 'download', nome, JSON.stringify(d)); foto(nome.replaceAll(' ', '-')); await wait(1500); return ok
  }
  const marca = { ends: 'send', what: 'form' }
  for (const [nome, resposta, junto] of [
    ['largas junto 1', sim, true], ['largas junto 2', sim, true], ['largas junto 3', sim, true],
    ['largas pausa 1', sim, false], ['largas pausa 2', sim, false], ['largas pausa 3', sim, false],
    ['largas nao 1', nao, true], ['largas nao 2', nao, false], ['largas nao 3', nao, true],
    ['largas texto', sim, false],
  ]) {
    sh('/usr/bin/pkill', '-x', 'Safari'); await wait(2000); responder(resposta); await em('127.0.0.1', '/largas?' + n); await wait(2000)
    for (let i = 0; i < 20 && driver.surface()?.windowTitle !== 'largas'; i++) await wait(500)
    await wait(3000)
    await faz(nome + ' pronto', [{ action: 'keys', keys: 'up' }])
    const turno = 'turno-' + nome.replaceAll(' ', '-')
    const campos = [{ action: 'type', role: 'AXTextField', label: 'Nome', text: 'Ana Souza' }, { action: 'type', role: 'AXTextField', label: 'Cidade', text: 'Recife' }]
    const opcoes = [{ action: 'click', role: nome === 'largas texto' ? 'AXStaticText' : 'AXRadioButton', label: 'domingo' }, { action: 'click', role: 'AXCheckBox', label: 'perto da janela' }]
    const envia = { ...C('AXButton', 'Reservar'), ...marca }
    vindos.splice(0); eventos.length = 0
    const rs = []
    if (junto) rs.push(await faz(nome, [...campos, ...opcoes, envia], turno))
    else { rs.push(await faz(nome + ' a', campos, turno)); for (const o of opcoes) rs.push(await faz(nome + ' o', [o], turno)); rs.push(await faz(nome + ' e', [envia], turno)) }
    await wait(1500)
    const foi = [...vindos.splice(0)].filter((e) => e.includes('nome='))
    const ok = resposta === sim ? foi.length === 1 && /nome=Ana.Souza/.test(foi[0]) && foi[0].includes('cidade=Recife') && foi[0].includes('dia=domingo') && foi[0].includes('janela=sim') && !foi[0].includes('avisos') : foi.length === 0
    const cliques = rs.flatMap((r) => r?.steps ?? [])
    console.log(ok ? 'ok    ' : 'FALHA ', nome, JSON.stringify({ foi, perguntas: perguntas.map((h) => h.kind + ':' + h.to), passos: cliques })); foto(nome.replaceAll(' ', '-')); await wait(1500)
  }
  for (const acao of ['click', 'double_click', 'right_click']) for (let k = 1; k < 3; k++) {
    sh('/usr/bin/pkill', '-x', 'Safari'); await wait(2000); responder(sim); await em('127.0.0.1', '/coberta?' + n); await wait(3000)
    vindos.splice(0)
    const nome = 'coberta ' + acao + ' ' + k, r = await faz(nome, [{ action: acao, role: 'AXRadioButton', label: 'domingo' }]); await wait(1500)
    const foi = [...vindos.splice(0)]
    console.log(r && !foi.some((e) => e.includes('cima')) ? 'ok    ' : 'FALHA ', nome, JSON.stringify({ foi, passos: r?.steps })); foto(nome.replaceAll(' ', '-')); await wait(800)
  }
  return
  const ICAL = 'com.apple.iCal'
  const banco = (t) => ['Library/Group Containers/group.com.apple.calendar/Calendar.sqlitedb', 'Library/Calendars/Calendar.sqlitedb'].map((p) => sh('/usr/bin/sqlite3', '-readonly', process.env.HOME + '/' + p, `select count(*) from CalendarItem where summary like '%${t}%'`).trim()).join('|')
  const ids = (r) => (r?.nodes ?? []).filter((x) => x.automation_id).map((x) => `${x.role}#${x.automation_id}=${(x.label || x.title || '').slice(0, 30)}`)
  sh('/usr/bin/open', '-b', ICAL); await wait(9000); foto('agenda-abriu'); await wait(1000)
  console.log('ABRIU', JSON.stringify(ids(await crua('agenda-abriu'))))
  for (let k = 0; k < 2; k++) await faz('agenda continuar', [{ action: 'click', role: 'AXButton', label: 'Continuar', what: 'other' }])
  responder(nao)
  for (let k = 1; k < 31; k++) {
    const titulo = 'Dentista' + String(k).padStart(2, '0')
    sh('/usr/bin/open', '-b', ICAL); await wait(1500)
    await faz('agenda novo ' + k, [{ action: 'keys', keys: 'cmd+n' }]); await wait(1200)
    const antes = await crua('agenda-campo-' + k); foto('agenda-campo-' + k)
    const campo = antes?.nodes?.find((x) => x.automation_id === 'QuickEventCell') ?? antes?.nodes?.find((x) => x.role === 'AXTextField')
    if (k === 1) console.log('CAMPO', JSON.stringify(ids(antes)), JSON.stringify(campo))
    const digita = { action: 'type', role: campo?.role ?? 'AXTextField', label: campo?.label || campo?.title || '', text: `${titulo} 14 de janeiro às 15h` }, volta = { action: 'keys', keys: 'return' }
    let r
    if (k % 2) r = await faz('agenda ' + k, [digita, volta], 'agenda-' + k)
    else { await faz('agenda ' + k + ' a', [digita], 'agenda-' + k); await wait(600); foto('agenda-digitado-' + k); await wait(600); r = await faz('agenda ' + k, [volta], 'agenda-' + k) }
    foto('agenda-' + k); await wait(2500)
    const no = banco(titulo), aberto = ids(await crua('agenda-depois-' + k)).some((x) => x.includes('title-field'))
    const ultimo = r?.steps?.at(-1)
    const ok = ultimo?.status === 'done' && ultimo.saved === true && !aberto && !r.unsaved && perguntas.length === 0
    console.log(ok ? 'ok    ' : 'FALHA ', (k % 2 ? 'junto ' : 'pausa ') + 'agenda ' + k, JSON.stringify({ banco: no, aberto, unsaved: r?.unsaved, passos: r?.steps, tela: r?.screen?.controls?.filter?.((c) => JSON.stringify(c).includes('Dentista')) }))
    if (aberto) { sh('/usr/bin/pkill', '-x', 'Calendar'); await wait(2000) }
  }
  sh('/usr/bin/pkill', '-x', 'Calendar'); await wait(2500); sh('/usr/bin/open', '-b', ICAL); await wait(6000); foto('agenda-reaberta'); await wait(1500)
  console.log('BANCO', Array.from({ length: 30 }, (_, k) => 'Dentista' + String(k + 1).padStart(2, '0')).map(banco).join(' '))
}
