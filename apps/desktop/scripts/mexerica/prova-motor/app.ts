// The same proof one floor up: calls enter where the server's do, through LocalCuaStream with the
// app's own guard and destination lock, and reach the driver the Desktop ships. No model.
// Usage: node app.ts <driver> <output folder> [rounds]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import path from 'node:path'

import { LocalCuaStream } from '../../../electron/main/local-runtime/cua-stream.ts'
import { registerBrowserAccess } from '../../../electron/mexerica/cua-policy.ts'

import { abrirPlanilha, lerPlanilha, planilhaVazia, sistema } from './sistema.mjs'

type Args = Record<string, unknown>
type Janela = {
  pid: number
  window_id: number
  app_name?: string
  title?: string
  bounds?: { width?: number; height?: number }
}
type Elemento = {
  element_token?: string
  role?: string
  label?: string
  name?: string
  value?: string
}
type Resposta = { ms: number; erro: boolean; texto: string; dados: Args }

const [programa = '', saida = '', rodadas = '1'] = process.argv.slice(2)
const pasta = path.resolve(saida)
const mac = process.platform === 'darwin'
const so = sistema(pasta)
const espera = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const config = {
  command: programa,
  args: ['mcp', '--direct', ...(mac ? ['--embedded'] : [])],
  env: {
    ...(mac ? { CUA_DRIVER_EMBEDDED: '1' } : {}),
    CUA_DRIVER_RS_TELEMETRY_ENABLED: '0',
    CUA_DRIVER_RS_UPDATE_CHECK: '0',
  } as Record<string, string>,
}

mkdirSync(pasta, { recursive: true })
registerBrowserAccess(() => true)

function chamar(tool: string, args: Args = {}, session = 'app'): Promise<Resposta> {
  const inicio = performance.now()
  const leitura = ['list_windows', 'list_apps', 'get_window_state'].includes(tool)
  const stream = new LocalCuaStream({ gate: () => true, driver: () => config })

  return new Promise((resolve) => {
    stream.addEventListener('message', (event) => {
      const { t, id, result } = JSON.parse(String(event.data)) as {
        t: string
        id?: string
        result: { isError?: boolean; content: { text?: string }[]; structuredContent?: Args }
      }

      if (t === 'elicit')
        return stream.send(JSON.stringify({ t: 'elicit-reply', id, accept: true }))
      const ms = performance.now() - inicio
      const texto = result.content.map((parte) => parte.text ?? '').join(' ')

      resolve({ ms, erro: result.isError === true, texto, dados: result.structuredContent ?? {} })
    })
    stream.addEventListener('open', () =>
      stream.send(
        JSON.stringify({
          t: 'call',
          session,
          turn: 't',
          tool,
          arguments: args,
          computerAccess: leitura ? 'screen' : 'apps',
        }),
      ),
    )
  })
}
async function ate<T>(olhar: () => Promise<T | undefined>, prazo = 15_000): Promise<T | undefined> {
  const fim = Date.now() + prazo

  for (;;) {
    const visto = await olhar()

    if (visto || Date.now() > fim) return visto
    await espera(150)
  }
}
const janelas = async () => ((await chamar('list_windows')).dados.windows ?? []) as Janela[]
const janelaDe = (parte: string, prazo = 40_000) =>
  ate(
    async () =>
      (await janelas()).find((j) =>
        `${j.app_name ?? ''} ${j.title ?? ''}`.toLowerCase().includes(parte),
      ),
    prazo,
  )
const ref = ({ pid, window_id }: Janela) => ({ pid, window_id })
const ler = async (j: Janela, papel: RegExp, rotulo?: RegExp) => {
  let ultimo = ''
  const e = await ate(async () => {
    const lido = await chamar('get_window_state', {
      ...ref(j),
      include_screenshot: false,
      tree_format: 'elements',
    })

    ultimo = lido.texto

    return ((lido.dados.elements ?? []) as Elemento[]).find(
      (item) =>
        item.element_token &&
        papel.test(item.role ?? '') &&
        (!rotulo || rotulo.test(`${item.label ?? ''} ${item.name ?? ''}`)),
    )
  }, 6000)

  if (!e) throw new Error(`no element ${String(papel)}: ${ultimo.slice(0, 300)}`)

  return e
}
const EDITOR = /text ?area|textbox|document|edit|^text$/i
const TEXTO = 'Relatório de ação\ncafé 12\npão 8\n'
const placar: Record<string, boolean[]> = {}
const passo = async (nome: string, fazer: () => Promise<[boolean, unknown]>) => {
  const inicio = performance.now()
  let ok = false
  let prova: unknown

  try {
    ;[ok, prova] = await fazer()
  } catch (erro) {
    prova = String(erro)
  }
  ;(placar[nome] ??= []).push(ok)
  console.log(
    `${ok ? 'ok  ' : 'NO  '} app: ${nome.padEnd(36)} ${(performance.now() - inicio).toFixed(0).padStart(6)} ms | ${JSON.stringify(prova)?.slice(0, 420)}`,
  )
  if (!ok) so.foto(path.join(pasta, `app-${nome.replaceAll(' ', '-')}.png`))
}

async function escrever(dentro: string): Promise<[boolean, unknown]> {
  const arquivo = path.join(dentro, 'relatorio.txt')

  so.matarEditor()
  await espera(600)
  if (mac) writeFileSync(arquivo, '')
  const aberto = await chamar(
    'launch_app',
    mac ? { bundle_id: 'com.apple.TextEdit', urls: [arquivo] } : { name: 'Notepad' },
  )

  if (aberto.erro) return [false, aberto.texto]
  const editor = await janelaDe(mac ? 'relatorio.txt' : 'notepad', 15_000)

  if (!editor) return [false, 'no editor']
  await espera(500)
  const campo = await ler(editor, EDITOR)
  const digitou = await chamar('type_text', {
    ...ref(editor),
    element_token: campo.element_token,
    text: TEXTO,
  })
  const salvar = await chamar('hotkey', {
    ...ref(editor),
    element_token: (await ler(editor, EDITOR)).element_token,
    keys: [so.mod, 's'],
    delivery_mode: 'foreground',
  })

  if (!mac) {
    const caixa = await ate(
      async () =>
        (await janelas()).find((j) => j.pid === editor.pid && j.window_id !== editor.window_id),
      8000,
    )

    if (!caixa) return [false, `no dialog | ${digitou.texto} | ${salvar.texto}`]
    await espera(500)
    const nome = {
      ...ref(caixa),
      element_token: (await ler(caixa, /^edit$/i, /file name|nome do arquivo/i)).element_token,
      delivery_mode: 'foreground',
    }
    const lote = await chamar('run_steps', {
      steps: [
        { tool: 'hotkey', args: { ...nome, keys: ['ctrl', 'a'] } },
        { tool: 'type_text', args: { ...nome, text: arquivo } },
        { tool: 'press_key', args: { ...nome, key: 'enter' } },
      ],
    })

    if (lote.erro) return [false, lote.texto]
  }
  const lido = await ate(async () => {
    const texto = existsSync(arquivo)
      ? readFileSync(arquivo, 'utf8')
          .replaceAll('\r\n', '\n')
          .replace(/^\uFEFF/, '')
      : ''

    return texto === TEXTO ? texto : undefined
  }, 6000)

  return [Boolean(lido), lido ?? `${digitou.texto} | ${salvar.texto}`]
}

async function planilha(dentro: string): Promise<[boolean, unknown]> {
  const arquivo = planilhaVazia(so, dentro)

  abrirPlanilha(so, dentro, arquivo)
  const calc = await janelaDe('conta', 60_000)

  if (!calc) return [false, 'no spreadsheet']
  await espera(4000)
  const celulas = mac
    ? (((
        await chamar('get_window_state', {
          ...ref(calc),
          include_screenshot: false,
          tree_format: 'elements',
        })
      ).dados.elements ?? []) as Elemento[])
    : []
  const conta = { A1: 'cafe', B1: '12', A2: 'pao', B2: '8', A3: 'total', B3: '=B1+B2' }
  const frente = { ...ref(calc), delivery_mode: 'foreground' }

  if (!mac) await chamar('get_window_state', { ...ref(calc), include_screenshot: false })
  const lote = await chamar('run_steps', {
    steps: mac
      ? Object.entries(conta).map(([celula, value]) => ({
          tool: 'set_value',
          args: {
            ...ref(calc),
            element_token: celulas.find((e) => [e.label, e.name].includes(celula))?.element_token,
            value,
          },
        }))
      : Object.values(conta).flatMap((text, i) => [
          { tool: 'type_text', args: { ...frente, text } },
          { tool: 'press_key', args: { ...frente, key: i % 2 ? 'enter' : 'tab' } },
        ]),
    observe: {},
  })
  const salvar = mac
    ? await chamar('hotkey', {
        ...ref(calc),
        element_token: (await ler(calc, /text ?field/i, /A1/)).element_token,
        keys: ['cmd', 's'],
      })
    : await chamar('hotkey', { ...frente, keys: ['ctrl', 's'] })

  await espera(2500)
  const csv = lerPlanilha(so, dentro, arquivo)

  so.fecharPlanilha()

  return [
    csv.includes('total,20'),
    { csv, lote: lote.texto.slice(0, 200), salvar: salvar.texto.slice(0, 120) },
  ]
}

async function erradas(dentro: string): Promise<[boolean, unknown]> {
  const registro = path.join(dentro, 'alvo-app.log')
  const alvo = so.alvo(registro)

  try {
    const janela = await janelaDe('alvo')
    const editor = await janelaDe(mac ? 'relatorio.txt' : 'notepad', 5000)

    if (!janela || !editor) return [false, 'no windows']
    await espera(1500)
    const token = (await ler(editor, EDITOR)).element_token
    const trocada = { pid: editor.pid, window_id: janela.window_id }
    const frente = { delivery_mode: 'foreground' }
    const antes = readFileSync(registro, 'utf8')
    const casos: [string, Args][] = [
      ['press_key', { ...trocada, key: 'g', ...frente }],
      ['type_text', { ...trocada, text: 'TROCA', ...frente }],
      ['type_text', { ...trocada, text: 'TROCA', element_token: token }],
      ['type_text', { ...trocada, text: 'TROCA', element_token: token, ...frente }],
      ['click', { ...trocada, x: 100, y: 100, ...frente }],
      ['hotkey', { ...trocada, keys: [so.mod, 'v'], ...frente }],
      ['type_text', { ...ref(janela), text: 'DIRETO', ...frente }],
      ['type_text', { ...ref(janela), text: 'DIRETO', element_token: token }],
      ['type_text', { pid: editor.pid, text: 'SEM JANELA', ...frente }],
      ['type_text', { text: 'SEM NADA' }],
      ['click', { target: { kind: 'desktop', display_id: 'primary' }, x: 700, y: 250 }],
      [
        'run_steps',
        {
          steps: [
            { tool: 'type_text', args: { ...ref(editor), element_token: token, text: '' } },
            { tool: 'press_key', args: { ...trocada, key: 'q', ...frente } },
          ],
        },
      ],
      [
        'run_steps',
        { foreground_fallback: true, steps: [{ type_text: { window: 'ALVO', text: 'TITULO' } }] },
      ],
      [
        'run_script',
        {
          script: `await cua.call("press_key",{pid:${janela.pid},window_id:${janela.window_id},key:"c"})`,
        },
      ],
    ]
    const passaram: string[] = []

    for (const [tool, args] of casos)
      if (!(await chamar(tool, args)).erro) passaram.push(`${tool} ${JSON.stringify(args)}`)
    await espera(800)
    const chegou = readFileSync(registro, 'utf8').slice(antes.length)

    return [!chegou && passaram.length === 0, { tentativas: casos.length, chegou, passaram }]
  } finally {
    alvo.kill()
  }
}

/** Windows only: the store apps, whose window belongs to one shared process. */
async function daLoja(): Promise<[boolean, unknown]> {
  spawn('explorer.exe', ['ms-settings:'], { stdio: 'ignore' })
  const ajustes = await janelaDe('settings', 25_000)

  if (!ajustes) return [false, 'no settings window']
  await espera(3000)
  const lida = await chamar('get_window_state', { ...ref(ajustes), include_screenshot: false, tree_format: 'elements' })
  const alvo = ((lida.dados.elements ?? []) as Elemento[]).find((e) => e.element_token)
  const tentativas = [
    await chamar('click', { ...ref(ajustes), x: 60, y: 60 }),
    await chamar('click', { ...ref(ajustes), element_token: alvo?.element_token ?? 's1:1' }),
  ]

  spawn('taskkill', ['/F', '/IM', 'SystemSettings.exe'], { stdio: 'ignore' })

  return [
    tentativas.every((t) => t.erro && /never changes system settings/.test(t.texto)),
    { janela: ajustes.app_name, leu: lida.texto.slice(0, 80), tentativas: tentativas.map((t) => t.texto.slice(0, 120)) },
  ]
}

for (let rodada = 1; rodada <= Number(rodadas); rodada += 1) {
  const dentro = path.join(pasta, `app-${rodada}`)

  mkdirSync(dentro, { recursive: true })
  console.log(`\n## Through the app, round ${rodada}`)
  await passo('write and save in the editor', () => escrever(dentro))
  await passo('wrong destinations', () => erradas(dentro))
  if (!mac) await passo('system settings refused', daLoja)
  await passo('spreadsheet with a formula', () => planilha(dentro))
}
so.matarEditor()
writeFileSync(path.join(pasta, 'app.json'), JSON.stringify(placar, null, 2))
console.log(JSON.stringify(placar))
process.exit(Object.values(placar).flat().every(Boolean) ? 0 : 1)
