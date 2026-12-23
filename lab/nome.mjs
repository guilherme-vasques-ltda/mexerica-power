import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const O = process.env.LAB_OUT, dir = O + '/fala', part = readFileSync('lab/parte', 'utf8').trim(); mkdirSync(dir, { recursive: true })
const list = execFileSync('/usr/bin/say', ['-v', '?']).toString().split('\n')
const voices = list.filter((l) => /pt_BR/.test(l)).map((l) => l.split(/\s{2,}|\s+pt_BR/)[0].trim())
const cases = []; let k = 0
const modes = [['frases', 'frases'], ['muitas', 'muitas'], ['mil', 'mil'], ['forte', 'forte']]
function add(v, id, text) {
  const f = dir + '/' + (k++) + '.wav'
  const r = spawnSync('/usr/bin/say', ['-v', v, '-o', f, '--file-format=WAVE', '--data-format=LEI16@22050', text])
  if (r.status) return console.log('say', v, String(r.stderr))
  for (const [m, model] of modes) cases.push({ id: v.split(' ')[0] + '|' + id + '|' + m, file: f, locale: 'pt-BR', hints: ['Skyberga'], speed: 10, model })
}
if (part === 'nome') {
  const names = { sky: 'Skyberga', iscai: 'Iscaibérga', scai: 'Scaibérga', esqui: 'Isquibérga' }
  const asks = ['abre a agenda de amanhã', 'abre o Safari', 'rola para baixo', 'pausar', 'que horas são', 'me ajuda a escrever este e-mail', 'qual é o total desta planilha', 'procura um voo para Recife']
  for (const v of voices) for (const [nk, n] of Object.entries(names)) asks.forEach((a, i) => { add(v, nk + '|' + i + ',', n + ', ' + a); if (i < 3) add(v, nk + '|' + i, n + ' ' + a) })
} else {
  const { duros } = JSON.parse(readFileSync('lab/comuns.json', 'utf8'))
  execFileSync('/bin/bash', ['-c', 'curl -fsSL https://downloads.tatoeba.org/exports/per_language/por/por_sentences.tsv.bz2 | bunzip2 | cut -f3 > /tmp/por.txt'])
  const all = readFileSync('/tmp/por.txt', 'utf8').split('\n').filter((l) => l.length > 12 && l.length < 60)
  const good = voices.filter((x) => /Luciana|Reed|Eddy|Grandpa/.test(x))
  for (let i = 0; i < 430; i++) { const t = all[Math.floor((i + 0.5) * all.length / 430)]; add(good[i % 4], 'comum|' + t.replaceAll('|', ' '), t) }
  duros.forEach((t, i) => { add(good[i % 4], 'duro|' + t, t); add(good[(i + 1) % 4], 'duro|' + t, t) })
}
writeFileSync('/tmp/casos.json', JSON.stringify(cases)); console.log('CASOS', cases.length)
spawnSync(process.env.LAB_ROOT + '/sonda', ['/tmp/casos.json'], { stdio: 'inherit', timeout: 1500000 })
