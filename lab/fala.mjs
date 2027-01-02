import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
const RT = process.env.LAB_ROOT, wait = (ms) => new Promise((r) => setTimeout(r, ms))
const sala = spawn(RT + '/sala', [], { stdio: ['pipe', 'pipe', 'inherit'] }); let peak = []; createInterface({ input: sala.stdout }).on('line', (l) => { if (l.startsWith('falante')) peak.push(l.split(' ').at(-1).slice(0, 5)); else if (!l.startsWith('tocou')) console.log('SALA', l) })
await wait(3000)
const list = execFileSync('/usr/bin/say', ['-v', '?']).toString().split('\n').filter((l) => /pt_BR/.test(l)).map((l) => l.split(/\s{2,}|\s+pt_BR/)[0].trim()).filter((v) => !v.startsWith('Luciana'))
const words = ['pare', 'para', 'chega', 'obrigado', 'pare de falar']
list.forEach((v, i) => words.forEach((w, j) => execFileSync('/usr/bin/say', ['-v', v, '-o', `/tmp/u${i}${j}.aiff`, w])))
const text = ['Sua agenda de amanhã tem reuniões de manhã e de tarde.', 'A primeira é às nove, com a equipe de vendas.', 'Depois do almoço você tem o dentista, e no fim do dia a aula de inglês.', 'O Rui pediu para mudar a reunião de quinta para sexta.', 'Separei também três hotéis perto da praia, com café da manhã.', 'O mais barato fica a dez minutos do centro e aceita cachorro.']
const long = (n) => Array.from({ length: n }, (_, i) => text[i % text.length])


const dir = process.env.LAB_OUT
for (const [name, eco] of [['baixo', 0.3], ['alto', 1]]) {
  const p = spawn(RT + '/skyberga-voice', [], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, DUMP: `${dir}/${name}.f32` } }); let got = [], n = 0
  createInterface({ input: p.stdout }).on('line', (l) => { const o = JSON.parse(l); got.push([Date.now(), o.type, o.part]) })
  const tell = (o) => p.stdin.write(JSON.stringify(o) + '\n'), say = (k) => { got = []; tell({ op: 'say', speechId: 's' + ++n, locale: 'pt-BR', parts: long(k), listen: true }); return Date.now() }
  const ended = (k) => got.some((g) => g[1] === 'over') || got.filter((g) => g[1] === 'end').length >= k, until = async (f, ms) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await wait(10) }
  sala.stdin.write(`eco ${eco}\n`); tell({ op: 'warm', locale: 'pt-BR' }); await wait(4000); const cpu = () => execFileSync('/bin/bash', ['-c', `ps -o time=,rss= -p ${p.pid}`]).toString().trim()
  const awake = () => execFileSync('/bin/bash', ['-c', "pmset -g assertions | grep -iE 'coreaudio|audio' | head -4; true"]).toString().trim()
  await wait(3000); let c0 = cpu(); await wait(30000); console.log('PARADA', JSON.stringify({ name, quando: 'aquecida', cpu: [c0, cpu()], acordado: awake() }))
  for (let i = 0; i < 6; i++) { const t = say(2); await until(() => ended(2), 20000); console.log('ESPERA', JSON.stringify(got.map(([a, k, q]) => [a - t, k, q]))); if (i === 1) console.log('FALANDO', awake()); await wait(i % 2 ? 12000 : 500) }
  c0 = cpu(); await wait(30000); console.log('PARADA', JSON.stringify({ name, quando: 'depois de falar', cpu: [c0, cpu()], acordado: awake() }))
  for (let i = 0; i < 3; i++) { const t = say(3); await wait(300); console.log('FALANDO', JSON.stringify({ dela: awake() })); await until(() => ended(3), 20000) }
  const begin = Date.now(); while (Date.now() - begin < 60000) { const c = cpu(), t = say(8); await until(() => ended(8), 60000); console.log('SOZINHA', JSON.stringify({ name, em: t, s: (Date.now() - t) / 1000, over: got.find((g) => g[1] === 'over')?.[0] - t || null, cpu: [c, cpu()] })); await wait(600) }
  for (const gain of [1, 0.5]) for (let i = 0; i < 20; i++) {
    say(8); await until(() => got.some((g) => g[1] === 'start'), 5000); await wait(1500 + (i * 370) % 2500); const early = got.some((g) => g[1] === 'over'), t = Date.now(), v = i % list.length, w = i % words.length; sala.stdin.write(`play /tmp/u${v}${w}.aiff ${gain}\n`)
    await until(() => got.some((g) => g[1] === 'over'), 2500); const o = got.find((g) => g[1] === 'over'); console.log('CORTA', JSON.stringify({ eco, gain, em: t, v: list[v].slice(0, 8), w: words[w], cedo: early, ms: o ? o[0] - t : null })); tell({ op: 'stop' }); await wait(700)
  }
  if (name === 'alto') for (let i = 0; i < 3; i++) { const t = say(4); await wait(5000); execFileSync('/opt/homebrew/bin/SwitchAudioSource', ['-t', 'output', '-s', 'BlackHole 2ch']); await wait(4000); execFileSync('/opt/homebrew/bin/SwitchAudioSource', ['-t', 'output', '-s', 'Falante 2ch']); await until(() => ended(4), 40000); console.log('TROCA', JSON.stringify(got.map(([a, k, q]) => [a - t, k, q]))); await wait(1000) }
  p.stdin.end(); await wait(800); p.kill()
}
sala.kill(); process.exit(0)
