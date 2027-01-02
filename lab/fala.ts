import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { createInterface } from 'node:readline'
const D = '../apps/desktop/electron/main/mexerica/skyberga/', RT = process.env.LAB_ROOT!
const { createAppleSpeechAsrEngine } = await import(D + 'voice/asr.ts')
const { createPanelVoice } = await import(D + 'panel-voice.ts')
const { createSpeech, partsOf } = await import(D + 'voice/speech.ts')
const { withoutOwnVoice } = await import(D + 'voice/own-voice.ts')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const run = (c: string, a: string[]) => new Promise<void>((r) => spawn(c, a, { stdio: 'inherit' }).once('exit', () => r()))
const sounds: [string, number][] = []
const onda = spawn(RT + '/onda', [], { stdio: ['ignore', 'pipe', 'inherit'] })
createInterface({ input: onda.stdout }).on('line', (l) => { const [k, t] = l.split(' '); sounds.push([k, Number(t)]) })
let got: any[] = []
const speech = createSpeech({ executable: RT + '/skyberga-voice' })
speech.onEvent((e: any) => got.push([Date.now(), 'voz', e.event, e.part]))
const over = () => new Promise<void>((r) => { const k = setInterval(() => { if (speech.saying() === null) { clearInterval(k); r() } }, 20) })
const quick = { enabled: true, voiceLocal: true, voiceContinuous: true, wakeWord: 'berga', words: [], quietMusic: false }
async function open(guarded: boolean) {
  const raw = createAppleSpeechAsrEngine({ executable: RT + '/skyberga-asr' })
  raw.onEvent((e: any) => { if (e.type !== 'level') got.push([Date.now(), 'cru ' + e.type, e.text ?? e.code ?? '']) })
  const asr = guarded ? withoutOwnVoice(raw, speech, () => {}) : raw
  const voice = createPanelVoice({
    asr, settings: () => ({ quick, listenWhilePointing: false }), session: () => ({ id: 's1', pointing: false }), liveOn: () => false,
    microphone: { granted: () => true, ask: async () => true }, work: { activity: () => ({ step: null, hold: false }), onActivity: () => () => {}, paused: () => false },
    control: (a: string) => got.push([Date.now(), 'faz', a]), instant: () => ({ handled: false }), send: (t: string) => got.push([Date.now(), 'faz', t]),
    show: (u: any) => { if (u.type === 'heard' || u.type === 'notice') got.push([Date.now(), u.type, u.code ?? '']) }, used: () => {}, locale: () => 'pt-BR',
  } as any)
  got = []; voice.changed(); for (let k = 0; k < 150 && !got.some((g) => g[1] === 'cru ready'); k++) await wait(100)
  console.log('ABRIU', guarded, JSON.stringify(got)); return voice
}
console.log('ONDA'); await wait(1500)
for (let i = 0; i < 6; i++) {
  got = []; sounds.length = 0; const t = Date.now()
  speech.say(['Primeiro, abra o menu.', 'Segundo, escolha a conta.', 'Terceiro, confirme o pedido.'], 'pt-BR'); await over(); await wait(500)
  console.log('TEMPO', JSON.stringify({ voz: got.map(([a, , e, p]) => [a - t, e, p]), som: sounds.map(([k, a]) => [k, a - t]) }))
}
const texts = ['Ei Berga, abre a agenda de amanhã. Depois eu aviso você.', 'Você tem três reuniões hoje. Skyberga, que horas são? Foi isso que você pediu.', 'Berga, procura um voo para Recife. Encontrei quatro opções para você.', 'Para continuar, diga Ei Berga e o que você quer. Posso abrir o Safari.', 'Hey Berga, rola para baixo. Cheguei ao fim da página.', 'Sua mensagem está pronta. Ei Berga, envia para a Ana.']
for (const guarded of [false, true]) {
  const voice = await open(guarded); await wait(1000)
  for (let round = 0; round < (guarded ? 4 : 1); round++) for (const t of texts) {
    got = []; speech.say(partsOf(t, 'pt-BR'), 'pt-BR'); await over(); await wait(4500)
    console.log('PROPRIA', JSON.stringify({ guarded, t, atos: got.filter((g) => g[1] === 'faz' || g[1] === 'heard').map((g) => g.slice(1)), cru: got.filter((g) => g[1] === 'cru partial' || g[1] === 'cru final').length }))
  }
  if (guarded) {
    const calls = readdirSync('lab/fx').filter((f) => /abre|_[1-7]-/.test(f))
    for (const pause of [400, 1000]) for (const f of calls) {
      got = []; speech.say(['Pronto, a agenda está aberta.', 'Você tem três reuniões hoje.'], 'pt-BR'); await over(); await wait(pause)
      await run('/usr/bin/afplay', ['lab/fx/' + f]); await wait(3500)
      console.log('DEPOIS', JSON.stringify({ pause, f, atos: got.filter((g) => g[1] === 'faz').map((g) => g[2]), cru: got.filter((g) => g[1] === 'cru final').map((g) => g[2]) }))
    }
    for (const w of ['pare', 'obrigado', 'chega', 'pare']) for (const v of ['Luciana']) {
      got = []; speech.say(Array(8).fill('Sua agenda de amanhã tem reuniões de manhã e de tarde.'), 'pt-BR'); await wait(3500)
      const t = Date.now(); await run('/usr/bin/say', ['-v', v, '[[volm 1.0]] ' + w]); const end = Date.now(); for (let k = 0; k < 40 && speech.saying() !== null; k++) await wait(100)
      const cut = speech.saying() === null; speech.stop(); await wait(3000)
      console.log('CORTA', JSON.stringify({ w, cut, depois: got.filter((g) => g[2] === 'cancelled')[0]?.[0] - t, falou: end - t, atos: got.filter((g) => g[1] === 'faz').map((g) => g[2]), cru: got.filter((g) => g[1] === 'cru partial').map((g) => g[2]).slice(-3) }))
    }
  }
  voice.dispose(); await wait(1000)
}
speech.dispose(); onda.kill(); process.exit(0)
