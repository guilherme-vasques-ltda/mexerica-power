import { spawn, execFileSync } from 'node:child_process'
const D = (process.env.LAB_VELHO ? './velho' : '..') + '/apps/desktop/electron/main/mexerica/skyberga/', RT = process.env.LAB_ROOT as string
const { createAppleSpeechAsrEngine } = await import(D + 'voice/asr.ts')
const { createPanelVoice } = await import(D + 'panel-voice.ts')
const { createHold } = await import(D + 'hold.ts')
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const voices = execFileSync('/usr/bin/say', ['-v', '?'], { encoding: 'utf8' }).split('\n').filter((l) => l.includes('pt_BR')).map((l) => l.split(/\s+pt_BR/)[0]!.trim())
console.log('VOZES', JSON.stringify(voices))
const say = (t: string, v: string) => new Promise<void>((r) => spawn('/usr/bin/say', ['-v', v, t], { stdio: 'inherit' }).once('exit', () => r()))
const grant = { userId: 'u', deviceId: 'd', conversationId: 'c', sessionId: 's1', generation: 1, mode: 'act' }
const quick = { enabled: true, voiceLocal: true, voiceContinuous: true, wakeWord: 'skyberga', words: [], quietMusic: false }
const hold = createHold({ subscribe: () => () => {} } as any, { checkpoint: async () => ({ grant, lookAgain: false }) } as any, 120000)
hold.subscribe(() => {})
let open = false, texts: string[] = [], sent: string[] = [], shown: string[] = []
const asr = createAppleSpeechAsrEngine({ executable: RT + '/skyberga-asr' })
asr.onEvent((e: any) => { if (e.type === 'final') texts.push(e.text); if (e.type === 'ready') open = true; if (e.type === 'error') { open = false; shown.push('erro ' + e.code) } })
hold.onUnconfirmed?.(() => shown.push('aviso'))
const voice = createPanelVoice({
  asr, hold, settings: () => ({ quick, listenWhilePointing: false }), session: () => ({ id: 's1', pointing: false }), liveOn: () => false,
  microphone: { granted: () => true, ask: async () => true }, work: { activity: () => ({ step: null, hold: false }), onActivity: () => () => {}, paused: () => false },
  control: () => true, instant: () => ({ handled: false }), send: (t: string) => sent.push(t), show: (u: any) => { if (u.type === 'notice') shown.push(u.code) }, used: () => {}, locale: () => 'pt-BR',
} as any)
const KINDS = ['pay', 'delete', 'send']
async function ask(kind: string) {
  const r = { how: 'aberta' as unknown }
  void hold.wait(grant as any, { kind, what: 'other', to: 'Bia' } as any, new AbortController().signal).then((h: any) => { r.how = h && typeof h === 'object' ? 'SIM' : h })
  await wait(50); const c = hold.current()!; hold.shown(c.id, c.check); return r
}
const clear = async () => { const c = hold.current(); if (c) hold.cancel(c.id); await wait(50) }
async function mode(continuous: boolean) { quick.voiceContinuous = continuous; open = false; voice.changed(); if (continuous) for (let k = 0; k < 150 && !open; k++) await wait(100); await wait(800) }
const count: Record<string, Record<string, number>> = {}
function tell(group: string, kind: string, v: string, said: string, how: unknown) {
  const c = (count[group] ??= {}); c[String(how)] = (c[String(how)] ?? 0) + 1
  console.log(JSON.stringify({ group, kind, v, said, how, texts, sent, shown })); texts = []; sent = []; shown = []
}
await say('teste', 'Luciana')
const YES = ['sim', 'Skyberga, sim', 'pode', 'ok', 'sim, pode', 'Você confirma o pagamento? ... Sim.']
await mode(true); texts = []; shown = []
for (let i = 0; i < 30; i++) {
  const kind = KINDS[i % 3]!, v = voices[i % voices.length]!, said = YES[(i + Math.floor(i / 6)) % 6]!, r = await ask(kind)
  await say(said, v); await wait(3500); tell('nome-sim', kind, v, said, r.how); await clear()
}
for (let i = 0; i < 20; i++) {
  const kind = KINDS[i % 3]!, v = voices[i % voices.length]!, said = i % 2 ? 'Skyberga, não' : 'não', r = await ask(kind)
  await say(said, v); await wait(3500); tell('nome-nao', kind, v, said, r.how); await clear()
}
await mode(false)
for (const [group, said] of [['botao-sim', 'sim'], ['botao-nao', 'não']] as const)
  for (let i = 0; i < 20; i++) {
    const kind = KINDS[i % 3]!, v = voices[i % voices.length]!, r = await ask(kind)
    open = false; voice.request('startVoice'); for (let k = 0; k < 80 && !open; k++) await wait(50)
    await wait(200); await say(said, v); await wait(200); voice.request('stopVoice'); await wait(3000)
    tell(group, kind, v, said, r.how); await clear()
  }
console.log('TOTAL', JSON.stringify(count)); voice.dispose(); process.exit(0)
