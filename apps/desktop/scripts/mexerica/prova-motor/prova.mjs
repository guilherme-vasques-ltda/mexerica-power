// Disposable Mac or Windows: installs the package in pacote.json and runs the driver proof with the driver inside it.
// Goes in as prova.mjs, with the original beside it as prova-original.mjs. Uses no secret and publishes nothing.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const win = process.platform === 'win32'
const pacote = JSON.parse(readFileSync(new URL('./pacote.json', import.meta.url), 'utf8'))[win ? 'win' : 'mac']
const arquivo = path.join(process.env.RUNNER_TEMP, pacote.name)
execFileSync('curl', ['-fsSL', '--retry', '3', '-o', arquivo, pacote.url])
const soma = createHash('sha256').update(readFileSync(arquivo)).digest('hex')
if (soma !== pacote.sha256) throw new Error('wrong sha256 ' + soma)
if (win) {
  const { status } = spawnSync(arquivo, ['/S'])
  if (status !== 0) throw new Error('installer exit ' + status)
} else execFileSync('ditto', ['-x', '-k', arquivo, '/Applications'])
const motor = win
  ? path.join(process.env.LOCALAPPDATA, 'Programs/Mexerica/resources/local-runtime/cua-driver.exe')
  : '/Applications/Mexerica.app/Contents/Resources/local-runtime/cua-driver'
if (!existsSync(motor)) throw new Error('no driver at ' + motor)
console.log('driver of the installed package:', pacote.name, spawnSync(motor, ['--version'], { encoding: 'utf8', timeout: 20000 }).stdout)
const original = fileURLToPath(new URL('./prova-original.mjs', import.meta.url))
process.exit(spawnSync(process.execPath, [original, ...process.argv.slice(2), '--motor', motor], { stdio: 'inherit' }).status ?? 1)
