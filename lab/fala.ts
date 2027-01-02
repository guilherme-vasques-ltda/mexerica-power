import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
const D = '../apps/desktop/electron/main/mexerica/skyberga/', RT = process.env.LAB_ROOT as string
const { createAppleSpeechAsrEngine } = await import(D + 'voice/asr.ts')
const { createPanelVoice } = await import(D + 'panel-voice.ts')
const { createSpeech, partsOf } = await import(D + 'voice/speech.ts')
const { withoutOwnVoice } = await import(D + 'voice/own-voice.ts')
const { voiceNow } = await import(D + 'voice/now.ts')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const run = (c: string, a: string[]) => new Promise<void>((r) => spawn(c, a, { stdio: 'inherit' }).once('exit', () => r()))
const say = (t: string) => run('/usr/bin/say', ['-v', 'Luciana', t])
const sounds: [string, number][] = []
const onda = spawn(RT + '/onda', [], { stdio: ['ignore', 'pipe', 'inherit'] })
createInterface({ input: onda.stdout }).on('line', (l) => { const [k, t] = l.split(' '); sounds.push([k, Number(t)]) })
await wait(1500)
for (let i = 0; i < 5; i++) {
  const s = createSpeech({ executable: RT + '/skyberga-voice' }), ev: any[] = []; const t = Date.now(); sounds.length = 0
  s.onEvent((e: any) => ev.push([Date.now() - t, e.event, e.part])); s.say(['Primeiro, abra o menu.', 'Segundo, escolha a conta.'], 'pt-BR')
  while (s.saying() !== null) await wait(20); await wait(500)
  console.log('FRIO', JSON.stringify({ ev, som: sounds.map(([k, a]) => [k, a - t]) })); s.dispose(); await wait(i > 2 ? 15000 : 1000)
}
const speech = createSpeech({ executable: RT + '/skyberga-voice' })
const quick = { enabled: true, voiceLocal: true, voiceContinuous: true, wakeWord: 'skyberga', words: [], quietMusic: false }
let reply: any = null, acts: string[] = [], levels: number[] = [], states: any[] = [], micOpen = false, voice: any, last = ''
const own = () => ({ ...voice.turn(), callable: true })
function look() {
  if (!voice) return
  const s = voiceNow({ hold: { current: () => null }, work: { activity: () => ({ step: null, needs: null, hold: false, missed: false, job: null }), paused: () => false }, chat: { current: () => reply }, speech }, null, own())
  const k = s.state + s.mic; if (k !== last) { last = k; states.push([Date.now(), s.state, s.mic, micOpen]) }
}
const raw = createAppleSpeechAsrEngine({ executable: RT + '/skyberga-asr' })
raw.onEvent((e: any) => { if (e.type === 'ready') micOpen = true; if (e.type === 'error') micOpen = false; if (e.type === 'level') levels.push(e.rms) })
const asr = withoutOwnVoice(raw, speech, () => voice.answered())
speech.onEvent(look)
voice = createPanelVoice({
  asr, settings: () => ({ quick, listenWhilePointing: false }), session: () => ({ id: 's1', pointing: false }), liveOn: () => false,
  microphone: { granted: () => true, ask: async () => true }, work: { activity: () => ({ step: null, hold: false }), onActivity: () => () => {}, paused: () => false },
  control: (a: string) => acts.push('!' + a), instant: () => ({ handled: false }), onTurn: look,
  send: (t: string) => { acts.push(t); reply = { id: 'r', status: 'working', text: '', waiting: 0 }; look(); setTimeout(() => { reply = { ...reply, status: 'done', text: 'São três horas da tarde.' }; look(); speech.say(partsOf(reply.text, 'pt-BR'), 'pt-BR') }, 700) },
  show: () => {}, used: () => {}, locale: () => 'pt-BR',
})
voice.changed(); for (let k = 0; k < 150 && !micOpen; k++) await wait(100); await wait(500); look()
const take = (name: string) => { console.log(name, JSON.stringify({ acts, states: states.map(([a, ...r]) => [a - states[0]?.[0], ...r]), niveis: levels.length, max: Math.max(0, ...levels) })); acts = []; states = []; levels = [] }
take('ABRIU'); await wait(5000); take('PARADA')
const call = ['lab/fx/s-0_ei_3-limpo.m4a', 'lab/fx/s-4_ei_3-limpo.m4a', 'lab/fx/k-alex_ei_3-limpo.m4a', 'lab/fx/s-0_ei_1-limpo.m4a']
const answered = async () => { for (let k = 0; k < 80 && !speech.saying(); k++) await wait(100); while (speech.saying() !== null) await wait(50) }
for (let i = 0; i < 10; i++) {
  await run('/usr/bin/afplay', [call[i % 4]]); await answered(); await wait(1200)
  if (i % 3 === 0) { await say('e qual é a previsão do tempo para amanhã'); await answered(); await wait(11500); take('SEGUE') }
  else if (i % 3 === 1) { await say('obrigado'); await wait(3500); await say('vamos almoçar naquele lugar'); await wait(6000); take('OBRIGADO') }
  else { await wait(9000); await say('vamos almoçar naquele lugar'); await wait(4500); take('SILENCIO') }
}
await run('/usr/bin/afplay', ['lab/fx/s-0_ei_0-limpo.m4a']); await wait(1500); take('SO_NOME'); await say('abre a agenda de amanhã'); await answered(); await wait(11000); take('DEPOIS_DO_NOME')
voice.dispose(); speech.dispose(); onda.kill(); process.exit(0)
