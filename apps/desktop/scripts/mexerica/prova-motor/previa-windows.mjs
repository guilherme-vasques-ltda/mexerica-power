import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { trazerCodigo } from './pagina.mjs'

const aqui = (nome) => fileURLToPath(new URL(nome, import.meta.url))

export async function previaWindows(saida) {
  const raiz = mkdtempSync(path.join(tmpdir(), 'prova-previa-privada-'))
  const net = path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319')
  const stage = (cmd, args, options) =>
    spawnSync(cmd, args, { cwd: raiz, stdio: 'ignore', timeout: 180_000, ...options }).status === 0
  const csc = (source, result, libs) =>
    stage(path.join(net, 'csc.exe'), [
      '/nologo',
      '/optimize+',
      '/target:winexe',
      '/platform:anycpu',
      `/lib:${path.join(net, 'WPF')}`,
      `/out:${path.join(raiz, result)}`,
      ...libs.map((lib) => `/reference:${lib}.dll`),
      aqui(source),
    ])
  mkdirSync(saida, { recursive: true })
  let fase = 'checkout'
  let resultado = { casos: [], host: 'Windows virtual' }
  let ok = false

  try {
    trazerCodigo()
    fase = 'native helper'
    if (
      !csc('../../../local-runtime/mexerica/skyberga-windows.cs', 'guard.exe', [
        'UIAutomationClient',
        'UIAutomationTypes',
        'WindowsBase',
        'System.Web.Extensions',
      ])
    )
      throw new Error(fase)
    fase = 'fixture'
    if (!csc('previa-form.cs', 'form.exe', ['System.Windows.Forms', 'System.Drawing']))
      throw new Error(fase)
    fase = 'electron'
    if (
      !stage(
        'npm.cmd',
        ['install', '--no-audit', '--no-fund', 'electron@45.7.0', 'esbuild@0.27.3'],
        {
          shell: true,
        },
      )
    )
      throw new Error(fase)
    const require = createRequire(path.join(raiz, 'package.json'))
    const electron = require('electron')
    const builder = require('esbuild')

    fase = 'bundle'
    await builder.build({
      entryPoints: [aqui('previa-main.mjs')],
      outfile: path.join(raiz, 'app.mjs'),
      bundle: true,
      format: 'esm',
      platform: 'node',
      external: ['electron'],
      logLevel: 'silent',
    })
    writeFileSync(
      path.join(raiz, 'package.json'),
      JSON.stringify({ main: 'app.mjs', type: 'module' }),
    )
    fase = 'run'
    ok = stage(electron, [raiz], { timeout: 130_000, env: { ...process.env, PROVA_PREVIA: raiz } })
    fase = 'result'
    resultado = JSON.parse(readFileSync(path.join(raiz, 'previa.json'), 'utf8'))
  } catch {
    resultado.incompleto = fase
  } finally {
    const texto = JSON.stringify(resultado, null, 2)
    writeFileSync(path.join(saida, 'previa.json'), `${texto}\n`)
    console.log(texto)
    rmSync(raiz, { recursive: true, force: true, maxRetries: 3 })
  }

  return ok && !resultado.incompleto && resultado.casos.every((caso) => caso.estado !== 'falhou')
    ? 0
    : 1
}
