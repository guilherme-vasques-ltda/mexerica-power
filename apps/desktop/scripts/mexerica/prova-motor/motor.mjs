import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

export const SESSAO = 'prova'
const PREPARE = fileURLToPath(new URL('../../../local-runtime/prepare.mjs', import.meta.url))
/** As the Desktop starts it: on a Mac, embedded, so macOS answers for the process that spawned it. */
const embutido = process.platform === 'darwin'
export const ARGUMENTOS = ['mcp', '--direct', embutido ? '--embedded' : '--legacy-mcp']
export const ambiente = {
  ...(embutido ? { CUA_DRIVER_EMBEDDED: '1' } : {}),
  CUA_DRIVER_RS_TELEMETRY_ENABLED: '0',
  CUA_DRIVER_RS_UPDATE_CHECK: '0',
}

/** The shortcut in the driver's words: a key with its modifiers. */
function traduzir(name, args) {
  if (name === 'hotkey') {
    const { keys, ...resto } = args

    return ['press_key', { ...resto, key: keys.at(-1), modifiers: keys.slice(0, -1) }]
  }
  if (name === 'run_steps' && Array.isArray(args.steps))
    return [
      name,
      {
        ...args,
        steps: args.steps.map((passo) => {
          if (!passo.tool) return passo
          const [tool, traduzidos] = traduzir(passo.tool, passo.args)

          return { tool, args: traduzidos }
        }),
      },
    ]

  return [name, args]
}

/** Downloads the driver prepare.mjs pins for this system, with the same digest check. */
export function baixarMotor(destino) {
  const win = process.platform === 'win32'
  const sabor = win
    ? `windows-${process.arch === 'arm64' ? 'arm64' : 'x86_64'}`
    : 'darwin-universal'
  const fonte = readFileSync(PREPARE, 'utf8')
  const versao = /const CUA_DRIVER = \{\s*version: '([^']+)'/.exec(fonte)?.[1]
  const digest = new RegExp(`'${sabor}': \\{[^}]*sha256: '([0-9a-f]{64})'`).exec(fonte)?.[1]

  if (!versao || !digest) throw new Error(`no pinned driver for ${sabor}`)
  const nome = `cua-driver-rs-${versao}-${sabor}`
  const ext = win ? 'zip' : 'tar.gz'
  const pasta = path.join(destino, 'motor')
  const programa = path.join(pasta, nome, win ? 'cua-driver.exe' : 'cua-driver')

  if (existsSync(programa)) return programa
  mkdirSync(pasta, { recursive: true })
  const pacote = path.join(destino, `${nome}.${ext}`)

  execFileSync('curl', [
    ...['-fsSL', '--retry', '3', '-o', pacote],
    `https://github.com/trycua/cua/releases/download/cua-driver-rs-v${versao}/${nome}.${ext}`,
  ])
  const real = createHash('sha256').update(readFileSync(pacote)).digest('hex')

  if (real !== digest) throw new Error(`${nome}.${ext} has sha256 ${real}`)
  const tar = win
    ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar'

  execFileSync(tar, ['-xf', pacote, '-C', pasta])

  return programa
}

const ENTRADA = ['click', 'type_text', 'press_key', 'scroll', 'drag']
const LIVRES = [
  ...['start_session', 'end_session', 'launch_app', 'list_windows', 'get_window_state'],
  ...['set_value', 'run_steps', 'run_script', 'verify_state', 'invoke_menu'],
  ...['clipboard_read', 'clipboard_write'],
]
export const NAVEGADOR = [
  ...['start_session', 'end_session', 'list_windows', 'browser_prepare', 'get_browser_state'],
  'browser_cdp',
]
const lista = (itens, recuo) => itens.map((item) => `${recuo}- ${item}\n`).join('')

/**
 * The two halves of the destination lock, together: the manifest lets the driver reach only
 * these apps, and the policy lets input to the front window through only with an element token.
 * On Windows some apps have no element that can prove its focus. There `porJanela` also lets
 * through a call that names both the process and the window, which the driver checks itself.
 */
export function trava(pasta, nome, apps, porJanela = false) {
  const manifesto = path.join(pasta, `${nome}-apps.yaml`)
  const regra = path.join(pasta, `${nome}-regra.yaml`)
  const recursos = apps
    .map((app) => {
      const [campo, valor] = Object.entries(app)[0]

      return `    - ${campo}: ${JSON.stringify(valor)}\n      launch: true\n      windows: all\n`
    })
    .join('')

  writeFileSync(
    manifesto,
    `version: 3\nexpires_after: 8h\nidle_timeout: 30m\nallow:\n  tools:\n` +
      lista([...LIVRES, ...ENTRADA], '    ') +
      `resources:\n  apps:\n${recursos}  files:\n    read:\n      - dir: ${JSON.stringify(pasta)}\n        recursive: true\n  clipboard:\n    system_clipboard:\n      content_kind: [text]\n  desktop:\n    display: false\n`,
  )
  writeFileSync(
    regra,
    `allow:\n  tools:\n${lista(LIVRES, '    ')}  rules:\n` +
      ENTRADA.map(
        (tool) =>
          `    - tool: ${tool}\n      constraints:\n        delivery_mode:\n          optional: true\n          allowed: [background]\n` +
          `    - tool: ${tool}\n      constraints:\n        element_token:\n          pattern: "^s[0-9a-f]+:[0-9]+$"\n` +
          (porJanela
            ? `    - tool: ${tool}\n      constraints:\n        pid:\n          min: 1\n        window_id:\n          min: 1\n`
            : ''),
      ).join(''),
  )

  return {
    CUA_DRIVER_PERMISSION_MODE: 'bounded',
    CUA_DRIVER_CAPABILITY_MANIFEST_FILE: manifesto,
    CUA_DRIVER_CAPABILITY_MANIFEST_APPROVED: '1',
    CUA_DRIVER_POLICY_FILE: regra,
  }
}

/** A second driver that has only the typed browser tools. */
export function soNavegador(pasta) {
  const regra = path.join(pasta, 'navegador-regra.yaml')

  writeFileSync(regra, `allow:\n  tools:\n${lista(NAVEGADOR, '    ')}`)

  return { CUA_DRIVER_POLICY_FILE: regra }
}

/** One driver process over MCP. Every call carries the session's name. */
export class Motor {
  static async abrir(programa, env, registro) {
    const motor = new Motor(programa, env, registro)

    await motor.pedir('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'prova-motor', version: '1' },
    })
    motor.escrever({ jsonrpc: '2.0', method: 'notifications/initialized' })

    return motor
  }

  constructor(programa, env, registro) {
    this.registro = registro
    this.esperas = new Map()
    this.id = 0
    this.chamadas = 0
    this.ms = 0
    this.erros = ''
    this.processo = spawn(programa, ARGUMENTOS, {
      env: {
        ...process.env,
        ...ambiente,
        ...env,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    this.processo.stderr.on('data', (parte) => {
      this.erros = (this.erros + String(parte)).slice(-4000)
    })
    this.processo.stdin.on('error', () => {})
    this.processo.on('exit', (codigo) => {
      for (const espera of this.esperas.values())
        espera.reject(new Error(`the driver exited (${String(codigo)}): ${this.erros}`))
      this.esperas.clear()
    })
    createInterface({ input: this.processo.stdout }).on('line', (linha) => {
      let mensagem

      try {
        mensagem = JSON.parse(linha)
      } catch {
        return
      }
      this.esperas.get(mensagem.id)?.resolve(mensagem)
      this.esperas.delete(mensagem.id)
    })
  }

  escrever(mensagem) {
    this.processo.stdin.write(`${JSON.stringify(mensagem)}\n`)
  }

  pedir(method, params, prazo = 90_000) {
    const id = ++this.id

    return new Promise((resolve, reject) => {
      const relogio = setTimeout(() => {
        this.esperas.delete(id)
        reject(new Error(`${method} ${params.name ?? ''} did not answer in ${prazo} ms`))
      }, prazo)
      const fim = (acao) => (valor) => {
        clearTimeout(relogio)
        acao(valor)
      }

      this.esperas.set(id, { resolve: fim(resolve), reject: fim(reject) })
      this.escrever({ jsonrpc: '2.0', id, method, params })
    })
  }

  async chamar(nome, argumentos = {}) {
    const [name, args] = traduzir(nome, argumentos)
    const inicio = performance.now()
    const resposta = await this.pedir('tools/call', {
      name,
      arguments: { session: SESSAO, ...args },
    })
    const ms = performance.now() - inicio
    const bruto = resposta.result ?? { isError: true, content: [{ text: resposta.error?.message }] }
    const texto = (bruto.content ?? []).map((parte) => parte.text ?? '').join('\n')
    const dados = bruto.structuredContent ?? {}
    const erro = bruto.isError === true || dados.effect === 'refused'

    this.chamadas += 1
    this.ms += ms
    if (this.registro)
      appendFileSync(
        this.registro,
        `${name} ${JSON.stringify(args).slice(0, 600)}\n  ${ms.toFixed(0)} ms ${erro ? 'ERRO' : 'ok'} ${texto.slice(0, 1500)}\n`,
      )

    return { ms, erro, texto, dados }
  }

  async ferramentas() {
    const resposta = await this.pedir('tools/list', {})

    return (resposta.result?.tools ?? []).map(({ name }) => name).toSorted()
  }

  fechar() {
    return new Promise((resolve) => {
      if (this.processo.exitCode !== null) return resolve()
      const relogio = setTimeout(() => this.processo.kill('SIGKILL'), 8000)

      this.processo.once('exit', () => {
        clearTimeout(relogio)
        resolve()
      })
      this.processo.stdin.end()
    })
  }
}
