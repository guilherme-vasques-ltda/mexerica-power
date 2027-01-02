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
  const mic = () => execFileSync(RT + '/mic', [String(p.pid)]).toString().trim(), play = (i) => sala.stdin.write(`play /tmp/u${i % list.length}${i % words.length}.aiff 1\n`)
  console.log('MIC', JSON.stringify({ name, parada: mic() }))
  for (let i = 0; i < 10; i++) {
    const t = say(3); await until(() => got.some((g) => g[1] === 'start'), 5000); await wait(1200); const antes = mic(); tell({ op: 'deaf' }); await wait(300); const depois = mic(); play(i); await wait(1500)
    tell({ op: 'more', speechId: 's' + n, from: 3, parts: ['Mais uma frase no fim.'] }); await wait(2500); play(i + 1); const noFim = mic(); await until(() => ended(4), 40000)
    console.log('SURDA', JSON.stringify({ name, antes, depois, noFim, fim: mic(), parou: got.some((g) => g[1] === 'over'), ev: got.map(([a, k, q]) => [a - t, k, q]) })); await wait(700)
  }
  for (let i = 0; i < 10; i++) {
    say(8); await until(() => got.some((g) => g[1] === 'start'), 5000); await wait(1500 + (i * 370) % 2500); const early = got.some((g) => g[1] === 'over'), t = Date.now(); play(i)
    await until(() => got.some((g) => g[1] === 'over'), 2500); const o = got.find((g) => g[1] === 'over'); const m = mic(); console.log('CORTA', JSON.stringify({ eco, cedo: early, ms: o ? o[0] - t : null, mic: m })); tell({ op: 'stop' }); await wait(700)
  }
  p.stdin.end(); await wait(800); p.kill()
}
sala.kill(); process.exit(0)
