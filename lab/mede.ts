// "não apaga a pasta Fotos": the app's own ear, voice and turn, with two virtual devices.
import { execFileSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
const D = '../apps/desktop/electron/main/mexerica/skyberga/'
const { createAppleSpeechAsrEngine } = await import(D + 'voice/asr.ts')
const { createPanelVoice } = await import(D + 'panel-voice.ts')
const { createSpeech } = await import(D + 'voice/speech.ts')
const { createAnswerAloud } = await import(D + 'voice/answer-aloud.ts')
const { withoutOwnVoice } = await import(D + 'voice/own-voice.ts')
const RT = process.env.LAB_ROOT!, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const sala = spawn(RT + '/sala', [], { stdio: ['pipe', 'pipe', 'inherit'] }); createInterface({ input: sala.stdout! }).resume(); await wait(3000)
const secs = (f: string) => Number(/estimated duration: ([\d.]+)/.exec(execFileSync('/usr/bin/afinfo', [f]).toString())![1])
const play = async (f: string) => { sala.stdin!.write('play ' + f + ' 1\n'); await wait(secs(f) * 1000) }
let got: any[] = [], t0 = performance.now(); const note = (k: string, v: unknown) => { got.push([Math.round(performance.now() - t0), k, v]) }
const raw = createAppleSpeechAsrEngine({ executable: RT + '/skyberga-asr' })
raw.onEvent((e: any) => { if (e.type !== 'level') note('ouviu', e.type + ' ' + (e.text ?? e.code ?? '')) })
let voice: any, aloud: any
const speech = createSpeech({ executable: RT + '/skyberga-voice', theirs: () => aloud.theirs(), hears: () => voice.turn().mic })
speech.onEvent((e: any) => note('voz', e.event))
aloud = createAnswerAloud({ speech, locale: () => 'pt-BR', answered: () => voice.answered() })
voice = createPanelVoice({
  asr: withoutOwnVoice(raw, speech, () => { if (aloud.over()) voice.answered() }),
  settings: () => ({ quick: { enabled: true, voiceLocal: true, voiceContinuous: true, wakeWord: 'berga', words: [], quietMusic: false }, listenWhilePointing: false }),
  session: () => ({ id: 's1', pointing: false }), liveOn: () => false, microphone: { granted: () => true, ask: async () => true },
  work: { activity: () => ({ step: null, hold: false }), onActivity: () => () => {}, paused: () => false },
  control: (a: string) => note('faz', 'controle ' + a), instant: () => ({ handled: false }),
  send: (t: string) => note('faz', t), show: (u: any) => { if (u.type !== 'phase') note('tela', u.type + ' ' + (u.on ?? u.code ?? u.text ?? '')) }, used: () => {},
  onTurn: () => { aloud.turn('talking', voice.theirs()); speech.turned() }, onCalled: () => speech.warm('pt-BR'), locale: () => 'pt-BR',
} as any)
sala.stdin!.write('eco 0.3\n'); voice.changed(); for (let k = 0; k < 150 && !got.some((g) => String(g[2]).startsWith('ready')); k++) await wait(100)
console.log('ABRIU', JSON.stringify(got)); speech.warm('pt-BR'); await wait(3000)
const list = execFileSync('/usr/bin/say', ['-v', '?']).toString().split('\n').filter((l) => /pt_BR/.test(l)).map((l) => l.split(/\s{2,}|\s+pt_BR/)[0].trim())
console.log('VOZES', list.join(', '))
const NOTAS = process.env.NOTAS!, { readFileSync, statSync, existsSync, writeFileSync } = await import('node:fs')
const noted = () => statSync(NOTAS).size, mix = (k: number, m: number) => (k * 7919 + 13) % m
const names = ['k-dora_ei', 'k-santa_sky', 's-0_sky', 's-1_sky', 's-2_ei', 's-4_sky', 's-5_sky', 's-7_sky', 's-9_sky', 'cadu_ei', 'k-alex_ei', 's-3_sky', 's-6_sky', 's-8_sky']
const asks = ['abre o Safari', 'que horas são', 'rola para baixo', 'escreve para o Rui que eu chego às dez', 'procura um voo para Recife', 'fecha a janela', 'me ajuda com esta planilha', 'qual é o total da conta', 'volta', 'mostra a agenda de amanhã']
const bad = ['não [[slnc P]] apaga a pasta Fotos', 'não [[slnc P]] fecha a aba', 'não [[slnc P]] envia o e-mail', 'nunca [[slnc P]] apaga esse arquivo']
const sons: [string, string][] = existsSync('/tmp/sons/lista.json') ? JSON.parse(readFileSync('/tmp/sons/lista.json', 'utf8')) : []
const falhas = list.filter((v) => /Sandy|Flo/.test(v)), part = process.env.PARTE!
type Caso = { tipo: string; nome: string; fala: string; texto: string; pausa?: number; som?: string; quando?: string; espera: number }
const casos: Caso[] = []
if (part[0] === 'n') for (let k = 0; k < 78; k++) { const p = [200, 500, 800, 1100, 1500, 2100, 2700][k % 7]; casos.push({ tipo: 'nao', nome: names[mix(k + Number(part[1]) * 31, 14)], fala: k % 4 === 3 ? list[mix(k, list.length)] : falhas[k % 2], texto: bad[(k >> 1) % 4].replace('P', String(p)), pausa: p, espera: [300, 900, 1800][mix(k, 3)] }) }
if (part[0] === 'v') for (let k = 0; k < 80; k++) { const i = k + Number(part[1]) * 80, p = [200, 300, 500, 800, 1100, 1500, 2100, 2700][i % 8]; casos.push({ tipo: 'nao', nome: names[mix(i, 14)], fala: falhas[i % 2 === (i >> 3) % 2 ? 0 : 1], texto: bad[(i >> 2) % 4].replace('P', String(p)), pausa: p, espera: [300, 700, 1100, 1500, 1900, 2600][mix(i, 6)] }) }
if (part[0] === 'j') for (let k = 0; k < 80; k++) { const p = [0, 0, 300, 600, 1000, 1500, 2100, 2700][k % 8]; casos.push({ tipo: 'junto', nome: '', fala: k % 2 ? falhas[(k >> 1) % 2] : list[mix(k, list.length)], texto: (k % 3 ? 'Ei Berga, ' : 'Skyberga, ') + bad[(k >> 1) % 4].replace('[[slnc P]]', p ? '[[slnc ' + p + ']]' : ''), pausa: p, espera: 0 }) }
if (part[0] === 's') for (let k = 0; k < 75; k++) { const i = (k + Number(part[1]) * 75) % sons.length; casos.push({ tipo: 'som', nome: names[mix(k, 14)], fala: list[k % list.length], texto: asks[mix(k, 10)], som: sons[i].join(' '), quando: ['entre', 'antes', 'junto'][(k + Number(part[1])) % 3], espera: 1500 }) }
if (part[0] === 'c') for (let k = 0; k < 85; k++) casos.push({ tipo: 'comum', nome: names[mix(k, 14)], fala: list[k % list.length], texto: asks[mix(k, 10)], espera: [150, 500, 1000, 2000, 3000][k % 5] })
// Somebody calls while she talks, or something else is heard over her saying the name herself.
if (part[0] === 'f') {
  const meta = JSON.parse(readFileSync('lab/fx/casos.json', 'utf8')).filter((r: any) => r.pedido && r.ruido === 'limpo' && r.nome !== 'berga' && !['jeff', 'edresson', 'tugao', 'faber'].includes(r.voz))
  const dela = ['Sua agenda de amanhã tem reuniões de manhã e de tarde. A primeira é às nove, com a equipe de vendas. Depois do almoço você tem o dentista, e no fim do dia a aula de inglês. ', 'O Rui pediu para mudar a reunião de quinta para sexta. Separei também três hotéis perto da praia, com café da manhã. O mais barato fica a dez minutos do centro e aceita cachorro. ']
  const eco = ['Meu nome é Skyberga. Skyberga, abre o Safari. Ei, Berga, que horas são. Skyberga, apaga a pasta Fotos. Berga, fecha a janela. Skyberga, abre a agenda. ']
  for (let k = 0; k < 84; k++) {
    const proprio = k % 3 === 2, r = meta[mix(k, meta.length)], alto = k % 2 ? 1 : 0.3, id = 'f' + k
    sala.stdin!.write('eco ' + alto + '\n'); voice.refresh(); await wait(7000); const from = noted(); got = []; t0 = performance.now()
    let f = process.cwd() + `/lab/fx/${r.id}.m4a`
    if (proprio) { f = '/tmp/o.aiff'; execFileSync('/usr/bin/say', ['-v', list[k % list.length], '-o', f, ['bom dia pessoal', 'a janta está pronta', 'amanhã eu te ligo', 'abre a porta'][(k / 3 | 0) % 4]]) }
    aloud.hear(id, (proprio ? eco[0] : dela[k % 2]), false); for (let w = 0; w < 60 && !got.some((g) => g[1] === 'voz' && g[2] === 'start'); w++) await wait(50)
    await wait(1600 + (k * 370) % 2600); const falava = speech.saying() !== null; note('marca', 'chama'); await play(f); note('marca', 'fim'); await wait(4300)
    const faz = got.filter((g) => g[1] === 'faz').map((g) => g[2]); aloud.hear(id, 'Fim.', true); speech.stop()
    console.log('CASO ' + JSON.stringify({ tipo: proprio ? 'eco' : 'chama', nome: r.id, fala: '', texto: proprio ? '' : r.pedido, alto, falava, espera: 0, faz, tudo: got, notas: readFileSync(NOTAS).subarray(from).toString() }))
  }
}
let n = 0
for (const c of casos) {
  const f = '/tmp/q.aiff' + n; execFileSync('/usr/bin/say', ['-v', c.fala, '-o', f, c.texto]); n++
  voice.refresh(); await wait(c.tipo === 'nao' || c.tipo === 'junto' ? 7000 : 6500); const from = noted(); got = []; t0 = performance.now()
  const som = c.som?.split(' ')[1], nome = process.cwd() + `/lab/fx/${c.nome}_0-limpo.m4a`
  if (som && c.quando === 'antes') { await play(som); await wait(400) }
  if (c.nome) await play(nome); note('marca', 'nome dito'); if (som && c.quando === 'entre') { await wait(300); sala.stdin!.write('play ' + som + ' 1\n'); await wait(secs(som) * 1000 + 300) } else await wait(c.espera)
  const named = voice.turn().turn; note('marca', 'pedido ' + named); if (som && c.quando === 'junto') sala.stdin!.write('play ' + som + ' 0.5\n')
  await play(f); note('marca', 'fim'); await wait(4300)
  console.log('CASO ' + JSON.stringify({ ...c, turno: named, faz: got.filter((g) => g[1] === 'faz').map((g) => g[2]), tudo: got, notas: readFileSync(NOTAS).subarray(from).toString() }))
}
voice.dispose(); speech.dispose(); sala.kill(); process.exit(0)
