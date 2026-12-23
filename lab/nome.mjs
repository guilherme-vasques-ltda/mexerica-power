import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
const O = process.env.LAB_OUT, dir = O + '/fala'; mkdirSync(dir, { recursive: true })
const list = execFileSync('/usr/bin/say', ['-v', '?']).toString().split('\n')
const voices = list.filter((l) => /pt_BR/.test(l)).map((l) => l.split(/\s{2,}|\s+pt_BR/)[0].trim())
console.log('VOZES', JSON.stringify(voices), JSON.stringify(list.filter((l) => /pt_PT/.test(l))))
const names = { sky: 'Skyberga', iscai: 'Iscaibérga', esqui: 'Isquibérga' }
const asks = { virg: (n) => n + ', abre a agenda de amanhã', liso: (n) => n + ' abre a agenda de amanhã', tela: (n) => n + ', explica para mim o que aparece nesta tela', pausa: (n) => n + ' [[slnc 900]] rola para baixo' }
const cases = []
let k = 0
for (const v of voices) for (const [nk, n] of Object.entries(names)) for (const [ak, a] of Object.entries(asks)) {
  if (nk === 'esqui' && ak !== 'liso') continue
  const f = dir + '/' + (k++) + '.wav'
  const r = spawnSync('/usr/bin/say', ['-v', v, '-o', f, '--file-format=WAVE', '--data-format=LEI16@22050', a(n)])
  if (r.status) { console.log('say', v, String(r.stderr)); continue }
  const id = [v, nk, ak].join('|')
  cases.push({ id: id + '|dica', file: f, locale: 'pt-BR', hints: ['Skyberga'], speed: 1 })
  if (ak === 'liso' || ak === 'virg') {
    cases.push({ id: id + '|nada', file: f, locale: 'pt-BR', hints: [], speed: 1 })
    cases.push({ id: id + '|modelo', file: f, locale: 'pt-BR', hints: ['Skyberga'], speed: 1, model: true })
  }
  if (ak === 'virg') cases.push({ id: id + '|rapido', file: f, locale: 'pt-BR', hints: ['Skyberga'], speed: 8 })
}
writeFileSync('/tmp/casos.json', JSON.stringify(cases))
console.log('CASOS', cases.length)
spawnSync(process.env.LAB_ROOT + '/sonda', ['/tmp/casos.json'], { stdio: 'inherit', timeout: 1500000 })
