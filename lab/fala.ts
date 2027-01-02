import { spawn, execFileSync } from 'node:child_process'
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const p = spawn(process.env.LAB_ROOT + '/skyberga-asr', [], { stdio: ['pipe', 'pipe', 'inherit'] }); let out = ''
p.stdout.on('data', (d) => { out += d })
const ps = () => execFileSync('/bin/bash', ['-c', `ps -axo pid,rss,time,comm | grep -iE 'skyberga-asr|speech|localspeech|assistantd|coreaudiod' | grep -v grep`]).toString().trim().split('\n').map((l) => l.trim().split(/\s+/))
const sec = (t: string) => t.split(':').reduce((a, b) => a * 60 + Number(b), 0)
console.log('ANTES', JSON.stringify(ps()))
p.stdin.write(JSON.stringify({ op: 'start', locale: 'pt-BR', continuous: true, ask: false, hints: ['Skyberga', 'Berga', 'Ei Berga', 'Hey Berga'] }) + '\n')
for (let k = 0; k < 200 && !out.includes('ready'); k++) await wait(100); await wait(20000)
async function span(name: string, ms: number, talk?: () => void) { const a = ps(), t = Date.now(); const k = talk && setInterval(talk, 15000); talk?.(); await wait(ms); clearInterval(k); const b = ps(), s = (Date.now() - t) / 1000
  console.log(name, JSON.stringify(b.map(([pid, rss, time, comm]) => { const x = a.find((y) => y[0] === pid); return [comm.split('/').pop(), Math.round(Number(rss) / 1024) + ' MB', x ? ((sec(time) - sec(x[2])) / s * 100).toFixed(1) + '% de 1 nucleo' : 'novo'] }))) }
await span('SILENCIO', 300000)
await span('CONVERSA', 240000, () => spawn('/usr/bin/say', ['-v', 'Luciana', 'Ontem eu fui ao mercado comprar frutas e encontrei um amigo que não via há muitos anos. Ele contou que mudou de cidade e agora trabalha em casa.']))
console.log('SAIDA', out.split('\n').length); p.kill(); process.exit(0)
