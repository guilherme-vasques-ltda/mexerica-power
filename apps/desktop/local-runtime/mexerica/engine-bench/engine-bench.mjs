#!/usr/bin/env node
// Engine bench: types 1 2 × 7 = into the system calculator through the Cua Driver in background
// mode and proves the result appeared while the pointer and the frontmost app stayed put.
// Usage: node engine-bench.mjs [--driver PATH] [--json] [--keep-open] [--no-wait]
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

import { CannotRun, closeCalculator, REQUIRED_TOOLS, runSteps } from './bench.mjs'
import { DriverCrash, McpClient } from './mcp-client.mjs'
import { EXIT_CANNOT_RUN, renderReport, summary, verdict } from './verdict.mjs'

const HELP = `Bancada de prova do motor (12 × 7)

Uso: node engine-bench.mjs [opções]

  --driver PATH       caminho do cua-driver (padrão: o do app instalado)
  --json              imprime um único objeto JSON
  --keep-open         deixa a calculadora aberta no fim
  --no-wait           no Windows, não espera o clique em outra janela
  --virtual-display   não suportado nesta versão (sai com 2)
  --help              mostra esta ajuda

Saída: 0 sem falhas (pulos permitidos), 1 alguma verificação falhou, 2 não rodou.`

const FLAGS = new Set(['--json', '--keep-open', '--no-wait', '--virtual-display', '--help'])

export function parseArgs(argv) {
  const options = {
    json: false,
    keepOpen: false,
    noWait: false,
    virtualDisplay: false,
    help: false,
  }

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]

    if (arg === '--driver') {
      options.driver = argv[++index]
      if (!options.driver) throw new CannotRun('--driver precisa de um caminho')
    } else if (arg.startsWith('--driver=')) {
      options.driver = arg.slice('--driver='.length)
    } else if (FLAGS.has(arg)) {
      const key = arg.slice(2).replace(/-(\w)/g, (_, letter) => letter.toUpperCase())

      options[key] = true
    } else {
      throw new CannotRun(`opção desconhecida: ${arg}`)
    }
  }
  return options
}

/** The driver the installed app bundles (see cua-stream-config.ts), or undefined. */
export function defaultDriver(platform, env) {
  if (platform === 'darwin')
    return '/Applications/Mexerica.app/Contents/Resources/local-runtime/cua-driver'
  if (platform === 'win32' && env.LOCALAPPDATA)
    return path.win32.join(
      env.LOCALAPPDATA,
      'Programs',
      'Mexerica',
      'resources',
      'local-runtime',
      'cua-driver.exe',
    )
  return undefined
}

async function driverVersion(driver) {
  try {
    const { stdout } = await promisify(execFile)(driver, ['--version'], {
      timeout: 10_000,
      windowsHide: true,
    })

    return stdout.trim().split(/\r?\n/)[0] || null
  } catch {
    return null
  }
}

async function bench(options, context, report) {
  if (options.virtualDisplay)
    throw new CannotRun('--virtual-display ainda não é suportado por esta bancada')
  const driver = options.driver ?? defaultDriver(context.platform, context.env)

  if (!driver) throw new CannotRun('informe o driver com --driver PATH')
  if (!existsSync(driver)) throw new CannotRun('driver não encontrado no caminho informado')
  report.driverVersion = await driverVersion(driver)
  const client = new McpClient(driver, { env: context.env })
  const state = {}

  try {
    await client.initialize(context.timing.callMs)
    const tools = await client.listTools(context.timing.callMs)
    const missing = REQUIRED_TOOLS.find((name) => !tools.includes(name))

    if (missing) throw new CannotRun(`o driver não tem a ferramenta ${missing}`)
    Object.assign(report, await runSteps(client, { ...options, ...context }, state))
  } finally {
    if (!options.keepOpen) await closeCalculator(client, state.pid)
    await client.close()
  }
}

const TIMING = { callMs: 15_000, pollMs: 500, windowTries: 20, clickWaitMs: 20_000 }

/** Runs the bench and returns its exit code; `context` lets tests pin the platform and timing. */
export async function main(argv, context = {}) {
  const ctx = {
    platform: process.platform,
    env: process.env,
    write: (text) => process.stdout.write(text + '\n'),
    ...context,
    timing: { ...TIMING, ...context.timing },
  }
  const report = {
    platform: { os: ctx.platform, arch: os.arch(), release: os.release() },
    driverVersion: null,
    checks: [],
    timings: [],
  }
  let options = { json: argv.includes('--json') }

  try {
    options = parseArgs(argv)
    if (options.help) {
      ctx.write(HELP)
      return 0
    }
    await bench(options, ctx, report)
    Object.assign(report, { summary: summary(report.checks) }, verdict(report.checks))
  } catch (error) {
    if (!(error instanceof CannotRun || error instanceof DriverCrash)) throw error
    Object.assign(report, {
      error: error instanceof DriverCrash ? `o driver caiu: ${error.message}` : error.message,
      summary: summary(report.checks),
      verdict: 'error',
      exitCode: EXIT_CANNOT_RUN,
    })
  }
  ctx.write(options.json ? JSON.stringify(report) : renderReport(report))
  return report.exitCode
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = await main(process.argv.slice(2))
}
