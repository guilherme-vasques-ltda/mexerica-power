// THROWAWAY: runs only the Live lookup measurement. Never to be merged.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { trazerCodigo } from './navegador.mjs'

const pasta = process.argv[process.argv.indexOf('--saida') + 1]
mkdirSync(pasta, { recursive: true })
trazerCodigo()
execFileSync(process.execPath, [fileURLToPath(new URL('live.mjs', import.meta.url)), pasta], { stdio: 'inherit' })
