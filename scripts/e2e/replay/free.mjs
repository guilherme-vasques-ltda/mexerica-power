import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'

const freeModels = new Set(['deepseek-v4.1-flash-free', 'big-pickle'])
const vocab = [
  'Safari', 'TextEdit', 'Editor de Texto', 'Conversas', 'Chamados', 'Chamado aberto', 'Entrega',
  'Entrega guardada', 'Inscrição na oficina', 'Inscrição recebida', 'Qual é o problema', 'Abrir',
  'Onde entregar', 'Guardar', 'Nome completo', 'E-mail', 'Cidade', 'Observações', 'Quero participar',
  'Bia', 'Caio', 'Teo', 'Escreva para Bia', 'Escreva para Caio', 'Escreva para Teo', 'Mandar',
  'Seu número é', 'Save As:', 'Save As', 'Salvar como:', 'Salvar como', 'Save', 'Salvar',
  'Untitled', 'Sem título', 'text', 'text area', 'body', 'conteúdo',
]
const allowedRoles = new Set(['AXButton', 'AXLink', 'AXTextField', 'AXTextArea', 'AXTextEntryArea', 'AXHeading', 'AXStaticText', 'AXGenericElement'])
const allowedActions = ['open_url', 'open_app', 'click', 'type', 'keys']
const allowedKeys = ['cmd+n', 'cmd+s', 'cmd+shift+d', 'cmd+a']
const knownStatuses = new Set(['done', 'failed', 'uncertain', 'unconfirmed', 'cancelled', 'paused', 'stopped'])
const sentButtons = new Set(['Abrir', 'Guardar', 'Quero participar', 'Mandar'])
const match = (v, choices) => typeof v === 'string' && choices.includes(v)
const receiptIn = (text) => typeof text === 'string' ? text.match(/\bCH-\d{6}\b/)?.[0] : undefined

export function project(report, receipts) {
  const screen = report?.screen
  const app = match(screen?.app, vocab.slice(0, 3)) ? screen.app : null
  const title = vocab.find((name) => screen?.title === name || screen?.title?.startsWith(`${name} — Safari`))
  const controls = !app || !Array.isArray(screen?.controls) ? [] : screen.controls.slice(0, 150).flatMap(({ role, label, text }) => {
    if (!allowedRoles.has(role)) return []
    const found = title === 'Chamado aberto' && role === 'AXStaticText' ? receiptIn(text) ?? receiptIn(label) : null
    if (found) receipts.add(found)
    if (!found && !match(label, vocab) && !(role === 'AXTextArea' && label === '')) return []
    return [{ role, label: match(label, vocab) ? label : '', ...(found && { text: found }) }]
  })
  return {
    status: knownStatuses.has(report?.status) ? report.status : 'unavailable',
    ...(app && { screen: { app, title: title ?? '', controls } }),
    ...(Array.isArray(report?.steps) && { steps: report.steps.map(({ status, saved, savedOnDesktop, sentItem }) =>
      ({ status: knownStatuses.has(status) ? status : 'other', saved: saved === true, savedOnDesktop: savedOnDesktop === true, sentItem: sentItem === true })) }),
  }
}

export function permits(input, row, receipts) {
  if (!input || Object.keys(input).join() !== 'steps' || !Array.isArray(input.steps) || input.steps.length > 12) return false
  return input.steps.every((s) => {
    if (!s || typeof s !== 'object' || !allowedActions.includes(s.action)) return false
    const names = {
      open_url: ['url'], open_app: ['app'], type: ['role', 'label', 'text'], keys: ['keys'],
      click: ['role', 'label', 'what', 'ends', 'to'],
    }[s.action]
    if (!Object.keys(s).every((field) => field === 'action' || names.includes(field))) return false
    if (s.action === 'open_url') return row.urls.includes(s.url) && row.question.includes(s.url)
    if (s.action === 'open_app') return row.kind === 'chain' && s.app === 'TextEdit'
    if (s.action === 'keys') return row.kind === 'chain' && allowedKeys.includes(s.keys)
    if (!allowedRoles.has(s.role) || (s.label !== undefined && s.label !== '' && !match(s.label, vocab))) return false
    if (s.action === 'type') return [row.name, row.email, row.city, row.batch, row.street, row.ordinal, row.issue, row.filename, ...receipts].includes(s.text)
    if (sentButtons.has(s.label)) return s.ends === 'send' && (
      s.label === 'Mandar' ? s.what === 'message' && s.to === row.contact : s.what === 'form' && s.to === undefined
    )
    if (['Save', 'Salvar'].includes(s.label)) return s.ends === undefined && s.what === 'file' && s.to === row.filename
    return s.ends === undefined && s.what === undefined && s.to === undefined
  })
}

const schema = {
  type: 'object', required: ['steps'], additionalProperties: false,
  properties: { steps: { type: 'array', maxItems: 12, items: { type: 'object', required: ['action'], properties:
    Object.fromEntries(['action', 'label', 'role', 'text', 'keys', 'app', 'url', 'ends', 'what', 'to'].map((k) => [k, { type: 'string' }])) } } },
}
const description = 'Aja no painel descartável: open_url, open_app, type, click, keys. Cada controle usa o role/label mostrado. Veja a tela textual devolvida (ou steps:[]), não escreva em tela desconhecida. Use what=form e ends=send para botões de formulário, what=message, ends=send e to=destinatário para Mandar, e what=file e to=nome no botão de salvar. Não repita ações incertas.';

export async function freeTurn(row, step, root, note = () => {}) {
  const picked = readFileSync(join(root, 'replay-model'), 'utf8').trim()
  if (!freeModels.has(picked)) return false
  const model = `opencode/${picked}`
  const receipts = new Set()
  let calls = 0
  let denied = 0
  let inFlight = false
  let shownApp = null
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST') return res.writeHead(405).end()
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 16000) return res.writeHead(413).end()
    }
    let id, method, params
    try { ({ id, method, params } = JSON.parse(body)) } catch { return res.writeHead(400).end() }
    if (id === undefined) return res.writeHead(202).end()
    const result = await (async () => {
      if (method === 'initialize') return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'replay', version: '1' } }
      if (method === 'tools/list') return { tools: [{ name: 'steps', description, inputSchema: schema }] }
      if (method !== 'tools/call') return {}
      const args = params?.arguments
      if (inFlight || calls >= 28 || params?.name !== 'steps' || !permits(args, row, receipts) ||
        args.steps.some(({ action }) => ['click', 'type', 'keys'].includes(action) && !shownApp ||
          action === 'keys' && !['TextEdit', 'Editor de Texto'].includes(shownApp))) {
        denied++
        return { isError: true, content: [{ type: 'text', text: 'Ação recusada pela bancada.' }] }
      }
      calls++
      inFlight = true
      try {
        const report = project(await step(args.steps), receipts)
        shownApp = report.screen?.app ?? null
        return { content: [{ type: 'text', text: JSON.stringify(report) }] }
      } catch {
        return { isError: true, content: [{ type: 'text', text: 'Não foi possível confirmar a execução; não repita.' }] }
      } finally {
        inFlight = false
      }
    })()
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result }))
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  const isolated = mkdtempSync(join(root, 'free-'))
  const cwd = join(isolated, 'empty')
  mkdirSync(cwd)
  const hardDeny = { '*': 'deny', 'replay_steps': 'allow' }
  const config = {
    enabled_providers: ['opencode'], model, small_model: model,
    permission: hardDeny, autoupdate: false,
    mcp: { replay: { type: 'remote', url: `http://127.0.0.1:${server.address().port}`, oauth: false, enabled: true } },
    agent: { replay: { mode: 'primary', model, permission: hardDeny, prompt: 'Para este ensaio use apenas replay_steps. Observe o retorno textual antes de agir.' } },
  }
  const home = { HOME: isolated, XDG_CONFIG_HOME: join(isolated, 'config'), XDG_DATA_HOME: join(isolated, 'data'), XDG_CACHE_HOME: join(isolated, 'cache'), XDG_STATE_HOME: join(isolated, 'state') }
  const env = {
    PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, ...home, OPENCODE_CONFIG_CONTENT: JSON.stringify(config),
    OPENCODE_DISABLE_AUTOUPDATE: 'true', OPENCODE_DISABLE_LSP_DOWNLOAD: 'true',
    OPENCODE_DISABLE_PROJECT_CONFIG: 'true', OPENCODE_DISABLE_DEFAULT_PLUGINS: 'true', OPENCODE_DISABLE_SHARE: 'true',
  }
  let text = false
  let approvals = 0
  let cost = 0
  let modelMatch = true
  try {
    const cli = await new Promise((resolve) => {
      const child = spawn(join(root, 'opencode'), [
        'run', '--pure', '--agent', 'replay', '--model', model, '--title', 'Replay',
        '--format', 'json', '--', row.question,
      ], { cwd, env, stdio: ['ignore', 'pipe', 'ignore'], timeout: 260_000 })
      createInterface({ input: child.stdout }).on('line', (line) => {
        try {
          const e = JSON.parse(line)
          if (e.type === 'text' && e.part?.text?.trim()) text = true
          if (e.type === 'step_finish') cost += Number(e.part?.cost ?? 0)
          if (e.part?.modelID && e.part.modelID !== picked) modelMatch = false
          if (String(e.type).startsWith('permission')) approvals++
        } catch { }
      })
      child.once('error', () => resolve(false))
      child.once('close', (code) => resolve(code === 0))
    })
    note({ event: 'free', calls, denied, approvals, paid: cost > 0, modelMatch })
    return cli && text && calls > 0 && modelMatch && cost === 0
  } finally {
    server.closeAllConnections()
    server.close()
    rmSync(isolated, { recursive: true, force: true })
  }
}
