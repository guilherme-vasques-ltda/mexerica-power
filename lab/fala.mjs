import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
const RT = process.env.LAB_ROOT, wait = (ms) => new Promise((r) => setTimeout(r, ms))
const sala = spawn(RT + '/sala', [], { stdio: ['pipe', 'pipe', 'inherit'] }); createInterface({ input: sala.stdout }).on('line', (l) => { if (!l.startsWith('tocou')) console.log('SALA', l) })
await wait(3000)
const voices = ['Eddy', 'Flo', 'Reed', 'Rocko', 'Sandy', 'Shelley', 'Grandma', 'Grandpa']
const list = execFileSync('/usr/bin/say', ['-v', '?']).toString().split('\n').filter((l) => /pt_BR/.test(l)).map((l) => l.split(/\s{2,}|\s+pt_BR/)[0].trim()); console.log('VOZES', JSON.stringify(list))
const people = list.filter((v) => !v.startsWith('Luciana')).slice(0, 8)
const words = ['pare', 'para', 'chega', 'obrigado']
people.forEach((v, i) => words.forEach((w, j) => { try { execFileSync('/usr/bin/say', ['-v', v, '-o', `/tmp/u${i}${j}.aiff`, w]) } catch (e) { console.log('SEM', v) } }))
const long = Array(30).fill('Sua agenda de amanhã tem reuniões de manhã e de tarde. A primeira é com a equipe de vendas.').join(' ')
for (const mode of ['cru', 'eco']) {
  let got = []; const p = spawn(RT + '/ouvido', [mode], { stdio: ['pipe', 'pipe', 'inherit'] })
  createInterface({ input: p.stdout }).on('line', (l) => { const o = JSON.parse(l); if (o.texto !== undefined || o.db !== undefined) got.push(o); else console.log('OUVIDO', mode, l) })
  await wait(5000)
  for (const eco of [0.3, 1]) {
    sala.stdin.write(`eco ${eco}\n`); got = []; p.stdin.write('novo\n'); await wait(1500)
    const quiet = got.filter((g) => g.db !== undefined).flatMap((g) => g.db)
    const her = spawn('/usr/bin/say', ['-v', 'Luciana', long]); await wait(30000)
    console.log('SOZINHA', JSON.stringify({ mode, eco, quiet, db: got.filter((g) => g.db !== undefined).flatMap((g) => g.db).slice(quiet.length), texto: got.filter((g) => g.texto !== undefined).at(-1)?.texto ?? '' }))
    for (let i = 0; i < people.length; i++) for (const j of [i % 2, 2 + (i % 2)]) {
      if (her.exitCode !== null) break
      got = []; p.stdin.write('novo\n'); await wait(1500); const t = Date.now(); sala.stdin.write(`play /tmp/u${i}${j}.aiff 1\n`); await wait(2500)
      const hit = got.find((g) => g.texto !== undefined && g.t > t && /\b(par[ae]r?|chega|obrigad[oa])\b/i.test(g.texto))
      console.log('CORTA', JSON.stringify({ mode, eco, v: people[i], w: words[j], ms: hit ? hit.t - t : null, db: got.filter((g) => g.db !== undefined && g.t > t).flatMap((g) => g.db), texto: got.filter((g) => g.texto !== undefined).at(-1)?.texto ?? '' }))
    }
    her.kill(); await wait(1500)
  }
  p.stdin.end(); await wait(1500); p.kill()
}
sala.kill(); process.exit(0)
