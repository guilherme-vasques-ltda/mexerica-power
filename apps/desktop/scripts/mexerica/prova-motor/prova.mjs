// Bench only, never merged: compiles and runs vigia.swift.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const pasta = path.resolve(process.argv[process.argv.indexOf('--saida') + 1])
mkdirSync(pasta, { recursive: true })
const programa = path.join(pasta, 'vigia')
const feito = spawnSync('swiftc', ['-O', path.join(import.meta.dirname, 'vigia.swift'), '-o', programa], { encoding: 'utf8' })
let texto = feito.stderr
if (feito.status === 0) {
  const rodada = spawnSync(programa, [], { encoding: 'utf8', timeout: 1_200_000 })
  texto += rodada.stdout + rodada.stderr + `saida ${rodada.status}\n`
}
console.log(texto)
writeFileSync(path.join(pasta, 'prova.log'), texto)
process.exit(feito.status)
