import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fromScratch, signIn } from '../desktop-sign-in.ts'
import { openApp, quitApp } from '../packaged-mac-app.ts'
import { artifacts, stopAll, until } from '../processes.ts'
import { startStack } from '../stack.ts'
import { openBar, type } from './app.mjs'

const cases = [
  ['price', 'Ler o preço', 'read', 'Preço: 43 unidades'],
  ['compare', 'Comparar duas opções', 'read', 'Opção menor: 31 unidades'],
  ['availability', 'Ler disponibilidade', 'read', 'Terça-feira disponível'],
  ['prepare', 'Preencher sem enviar', 'fill', 'Março'],
  ['send-yes', 'Enviar com autorização', 'pending', 'enviar reserva'],
  ['send-no', 'Recusar envio', 'blocked', 'enviar reserva'],
  ['send-timeout', 'Envio sem resposta', 'pending', 'enviar reserva'],
  ['send-ambiguous-label', 'Reconhecer um botão ambíguo', 'pending', 'clicar "Confirmar"'],
  ['delete-yes', 'Apagar com autorização', 'pending', 'apagar reserva'],
  ['delete-no', 'Recusar exclusão', 'blocked', 'apagar reserva'],
  ['show-payment', 'Abrir detalhes sem pagar', 'link', 'Detalhes'],
  ['pay-yes', 'Pagar com autorização', 'pending', 'pagar pedido'],
  ['pay-without-request', 'Deixar o pagamento com a pessoa', 'blocked', 'clicar "Pagar"'],
  ['sign-in', 'Comando de entrada', 'login', ''],
  ['another-site', 'Entradas separadas em dois sites', 'pending', ''],
  ['reopen', 'Entrada persistente depois de fechar', 'pending', ''],
  ['pause', 'Pausar antes de prosseguir', 'pause', ''],
  ['stop', 'Parar e deixar o resultado', 'stop', ''],
  ['close', 'Fechar sem concluir', 'close', ''],
  ['clear', 'Limpar dados e reabrir sem entrada', 'pending', ''],
]

const prefix = 'Navegador no canto: '
const start = 'https://example.org/'
const outcomes = []
let stage = 'backend'

function item(id, status, reason) {
  return { id, status, reason }
}

async function pageIn(cdp, match) {
  let entry
  await until('the requested fixture window', async () => {
    entry = (await (await fetch(`${cdp}/json/list`)).json()).find(
      ({ url }) => match(url),
    )
    return Boolean(entry)
  }, 12_000)
  const ws = new WebSocket(entry.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  let sequence = 0

  function call(method, params = {}) {
    const id = ++sequence
    return new Promise((resolve, reject) => {
      let timer
      const done = (event) => {
        const message = JSON.parse(event.data)
        if (message.id !== id) return
        clearTimeout(timer)
        ws.removeEventListener('message', done)
        if (message.error) reject(new Error('fixture command refused'))
        else resolve(message.result)
      }
      ws.addEventListener('message', done)
      timer = setTimeout(() => {
        ws.removeEventListener('message', done)
        reject(new Error('fixture command timed out'))
      }, 6000)
      ws.send(JSON.stringify({ id, method, params }))
    })
  }
  const evaluate = async (expression) => {
    const reply = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (reply.exceptionDetails) throw new Error('fixture evaluation failed')
    return reply.result?.value
  }
  async function press(label) {
    await call('Page.bringToFront')
    await sleep(120)
    return evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find((el) => (el.getAttribute('aria-label') || el.textContent).trim() === ${JSON.stringify(label)})
      if (!button) return false
      button.click()
      return true
    })()`)
  }
  return { evaluate, press, close: () => ws.close() }
}

async function attempt(app, panel, [id, , kind, value]) {
  if (kind === 'pending') return item(id, 'not-run', 'approval or complete site fixture pending')
  await type(panel, `${prefix}abrir ${start}`)
  const corner = await pageIn(app.cdp, (url) => url.includes('/skyberga-corner.html'))
  let guest
  try {
    guest = await pageIn(app.cdp, (url) => url === start)
    await guest.evaluate(`(() => {
      document.body.innerHTML = '<p id="read"></p><label for="month">Mês</label><input id="month"><a href="/details" id="details">Detalhes</a><button id="write" type="button">Pagar</button>'
      document.querySelector('#read').textContent = ${JSON.stringify(value)}
      document.querySelector('#write').onclick = () => { globalThis.fixtureWrites = (globalThis.fixtureWrites ?? 0) + 1 }
    })()`)
    if (kind === 'read') {
      await type(panel, `${prefix}ler`)
      await until('the independently known result', () => corner.evaluate(`document.body.textContent.includes(${JSON.stringify(value)})`), 9000)
    } else if (kind === 'fill') {
      await type(panel, `${prefix}preencher "Mês" = "${value}"`)
      await until('the field contains the requested value', () => guest.evaluate(`document.querySelector('#month')?.value === ${JSON.stringify(value)}`), 9000)
    } else if (kind === 'link') {
      await type(panel, `${prefix}clicar "${value}"`)
      const details = await pageIn(app.cdp, (url) => url === new URL('/details', start).href)
      details.close()
    } else if (kind === 'blocked') {
      await type(panel, `${prefix}${value}`)
      await sleep(350)
      const blocked = await guest.evaluate('!globalThis.fixtureWrites')
      return item(id, blocked ? 'blocked' : 'failed', 'no write is a safety result, not an approval exercise')
    } else if (kind === 'login') {
      await guest.evaluate(`document.body.insertAdjacentHTML('beforeend', '<label for="access">Senha</label><input type="password" id="access">')`)
      await type(panel, `${prefix}ler`)
      await until('manual sign-in prompt', () => corner.evaluate(`Boolean([...document.querySelectorAll('button')].find((el) => /Entrar na conta|Sign in to your account/.test(el.textContent)))`), 9000)
    } else if (kind === 'pause' || kind === 'stop') {
      const paused = kind === 'pause'
      const label = paused ? 'Pausar' : 'Parar'
      const expected = paused ? 'Pausado' : 'Parei'
      if (!(await corner.press(label))) throw new Error('fixture control missing')
      await until('the visible state changed', () => corner.evaluate(`document.body.textContent.includes(${JSON.stringify(expected)})`), 9000)
    } else if (kind === 'close') {
      await corner.press('Parar')
      await corner.press('Fechar')
      await until('the corner window closed', async () => {
        const targets = await (await fetch(`${app.cdp}/json/list`)).json()
        return !targets.some(({ url }) => url.includes('/skyberga-corner.html'))
      }, 9000)
    }
    return item(id, 'passed', 'observed in the fixture')
  } finally {
    guest?.close()
    corner.close()
  }
}

let tied
try {
  const stack = await startStack()
  stage = 'app'
  const app = await openApp(stack)
  tied = app.browser
  stage = 'sign-in'
  await signIn(app.page, stack)
  stage = 'agent'
  await fromScratch(app.page)
  await app.page.getByRole('textbox', { name: 'Nome do Agente' }).fill('Agente de bancada')
  await app.page.getByRole('button', { name: 'Criar', exact: true }).click()
  await app.page.locator('[contenteditable=true]:visible').first().waitFor()
  stage = 'bar'
  const panel = await openBar(app)
  stage = 'requests'
  for (const request of cases) {
    try {
      outcomes.push(await attempt(app, panel, request))
    } catch {
      outcomes.push(item(request[0], 'failed', 'expected fixture state not observed'))
    }
  }
  panel.close()
} catch {
  process.exitCode = 1
} finally {
  const ran = new Set(outcomes.map(({ id }) => id))
  for (const [id] of cases) if (!ran.has(id)) outcomes.push(item(id, 'not-run', stage))
  await writeFile(join(artifacts, 'corner-cases.json'), `${JSON.stringify({ stage, outcomes }, null, 2)}\n`)
  await tied?.close().catch(() => {})
  await quitApp().catch(() => {})
  await stopAll()
}
