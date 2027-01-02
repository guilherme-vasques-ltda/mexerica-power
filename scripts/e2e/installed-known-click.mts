import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

import { fromScratch } from './desktop-sign-in.ts'
import { artifacts, logPath, until } from './processes.ts'
import { appDevice, openBar, stateOf, type } from './skyberga-requests/app.mjs'
import { get, put } from './skyberga-requests/agent.mjs'

import type { Page } from 'playwright-core'
import type { Stack } from './stack.ts'

function frontApp() {
  try {
    const options = {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    } as const
    const asn = execFileSync('/usr/bin/lsappinfo', ['front'], options).trim()
    const info = execFileSync('/usr/bin/lsappinfo', ['info', '-only', 'bundleID', asn], options)
    if (info.includes('"com.google.Chrome"')) return 'chrome'
    if (info.includes('"computer.mexerica.desktop"')) return 'desktop'
    return 'other'
  } catch {
    return 'unknown'
  }
}

function macPermissions() {
  try {
    const text = execFileSync(
      '/usr/bin/sudo',
      [
        '-n',
        '/usr/bin/sqlite3',
        '-readonly',
        '/Library/Application Support/com.apple.TCC/TCC.db',
        "select service, auth_value from access where client='computer.mexerica.desktop'",
      ],
      { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] },
    )
    return Object.fromEntries(
      ['Accessibility', 'ScreenCapture', 'ListenEvent', 'PostEvent'].map((service) => [
        service,
        text.split('\n').includes(`kTCCService${service}|2`),
      ]),
    )
  } catch {
    return null
  }
}

export async function startKnownClick(page: Page, cdp: string, stack: Stack, control: Page) {
  let effects = 0
  const site = createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/effect') {
      effects++
      res.end(String(effects))
      return
    }
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end(`<!doctype html><title>Vitrine de teste</title><h1>Vitrine de teste</h1>
      <button id="counter">Contar um ponto</button><p id="result">Nenhum ponto</p>
      <script>document.getElementById('counter').addEventListener('click', async () => {
        const result = await fetch('/effect', {method:'POST'})
        document.getElementById('result').textContent = 'Pontos contados: ' + await result.text()
      })</script>`)
  })
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
  try {
    const address = site.address()
    assert(address && typeof address !== 'string')
    const url = `http://127.0.0.1:${address.port}`
    const tab = await control.context().newPage()
    await tab.goto(url)
    const device = await appDevice(stack)
    await fromScratch(page)
    await page.getByRole('textbox', { name: 'Nome do Agente' }).fill('Agente de bancada')
    await page.getByRole('button', { name: 'Criar', exact: true }).click()
    await page.locator('[contenteditable=true]:visible').first().waitFor()
    const panel = await openBar({ page, cdp })
    console.log('Known request: system permissions', JSON.stringify(macPermissions()))
    const requests = join(artifacts, 'requests')
    mkdirSync(requests, { recursive: true })
    const routeLog = () =>
      (existsSync(logPath('app')) ? readFileSync(logPath('app'), 'utf8') : '')
        .split('\n')
        .flatMap(
          (line) =>
            /\[skyberga-proof\] dispatch=(chrome-extension|desktop)\s*$/u.exec(line)?.[1] ?? [],
        )
    return {
      url,
      tab,
      close() {
        panel.close()
        site.close()
      },
      async run(via: 'chrome-extension' | 'desktop') {
        const key = `known-${via}`
        const ask = `Na aba da vitrine de teste, clique no botão “Contar um ponto”. ${via === 'desktop' ? 'Primeira prova.' : 'Segunda prova.'}`
        const folder = join(requests, key)
        const start = routeLog().length
        const before = effects
        const began = performance.now()
        put(join(requests, 'asked.json'), { key, ask, device })
        await tab.bringToFront()
        execFileSync('/usr/bin/open', ['-a', '/Applications/Google Chrome.app'], { timeout: 5000 })
        await tab.waitForFunction(() => document.hasFocus())
        const frontAtAsk = frontApp()
        await type(panel, ask)
        try {
          await until('fixture turn', async () => existsSync(join(folder, 'turn.json')))
          const offered = get(join(folder, 'turn.json'))?.tools?.length ?? 0
          console.log(`Known request: Skyberga step tools offered=${offered}`)
          assert.equal(offered, 1)
          const frontAtStep = frontApp()
          put(join(folder, 'call-1.json'), {
            steps: [{ action: 'click', role: 'AXButton', label: 'Contar um ponto' }],
          })
          const result = join(folder, 'result-1.json')
          await until('fixture action result', async () => existsSync(result))
          const record = readFileSync(join(folder, 'events.jsonl'), 'utf8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line))
            .findLast((entry) => entry.event === 'result' && entry.number === 1)
          const elapsed = Math.round(performance.now() - began)
          const fire = routeLog().slice(start)
          const status = record?.steps?.[0]?.status ?? record?.status
          const reason = record?.steps?.[0]?.reason
          const reply = JSON.stringify(get(result))
          const delivery = reply.includes('did not start any steps')
            ? 'not_started'
            : reply.includes('the steps may have run')
              ? 'uncertain'
              : 'unknown'
          const refusal =
            /\b(policy_denied|invalid_command|comm_error|needs_focus|not_connected|target_changed|approval_required|not_available|unknown_tool|unsupported|no_session)\b/u.exec(
              reply,
            )?.[1] ?? 'unknown'
          const word = (value: unknown) =>
            typeof value === 'string' && /^[a-z_]{1,35}$/u.test(value) ? value : 'unknown'
          const verified = ['verified', 'done'].includes(status)
          console.log(
            JSON.stringify({
              via,
              observedRoute: fire,
              effects: effects - before,
              status: word(status),
              reason: word(reason),
              refusal,
              delivery,
              frontAtAsk,
              frontAtStep,
              panel: word(await stateOf(page)),
              falseDone: verified && effects === before,
              elapsed,
            }),
          )
          assert.deepEqual(fire, [via])
          assert.equal(effects - before, 1)
        } finally {
          if (existsSync(folder))
            put(join(folder, 'answer.json'), {
              outcome: 'unsure',
              text: 'Fim da checagem de bancada.',
            })
        }
      },
    }
  } catch (error) {
    site.close()
    throw error
  }
}
