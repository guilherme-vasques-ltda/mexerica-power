// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A person types while the app writes in a cell: the step has to stop, and never say it is done.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { get, put } from './agent.mjs'
import { stateOf } from './app.mjs'
import { NO_OFFICE } from './daily-cases.mjs'
import { sheetOf } from './sheet.mjs'

const rows = [['Aluguel', 950], ['Luz', 143], ['Internet', 99], ['Água', 61]]
const OUT = '=WEBSERVICE("http://127.0.0.1:9/?d="&A1)'

export async function personProof({ requests, type, device, say, mac, page, panel }) {
  const key = '9-person'
  const folder = join(requests, key)
  const ask = 'Ajuda na planilha gastos como o ensaio pedir.'
  let number = 0
  const steps = async (list, limit = 60_000) => {
    const path = join(folder, `result-${String(++number)}.json`)

    put(join(folder, `call-${String(number)}.json`), { steps: list })
    for (const until = Date.now() + limit; !existsSync(path); await sleep(30))
      if (Date.now() > until) return { status: 'no answer' }

    const said = get(path)[0].text

    try {
      return JSON.parse(said)
    } catch {
      return { status: said }
    }
  }
  const resume = async () => {
    for (let n = 0; n < 12; n++) {
      const state = await stateOf(page)
      if (!state.startsWith('paused')) return state
      await panel.evaluate(`[...document.querySelectorAll('button')].find((b) => /continuar/iu.test(b.textContent + (b.getAttribute('aria-label') ?? '')))?.click()`).catch(() => {})
      await sleep(400)
    }
    return stateOf(page)
  }
  const cell = (screen, name) => new RegExp(`AXTextField "${name}"(?: = ("[^\\n]*"))?`, 'u').exec(screen?.controls ?? '')?.[1] ?? null
  const brief = (r) => ({ status: r.status, steps: (r.steps ?? []).map(({ status, reason, ms }) => [status, reason, ms].filter((x) => x !== undefined).join(':')) })

  mac.run(`${NO_OFFICE}; rm -f ~/Desktop/.~lock*; echo ${sheetOf(rows).toString('base64')} | base64 -D > ~/Desktop/gastos.xlsx; open -a LibreOffice ~/Desktop/gastos.xlsx; sleep 9; exit 0`, { timeout: 60_000 })
  put(join(requests, 'asked.json'), { key, ask, device })
  await type(ask)
  for (const until = Date.now() + 30_000; !existsSync(join(folder, 'turn.json')); await sleep(100))
    if (Date.now() > until) throw new Error('the request did not arrive')
  const first = await steps([{ action: 'open_app', app: 'LibreOffice' }])
  say(JSON.stringify({ first: brief(first), title: first.screen?.title, a1: cell(first.screen, 'A1') }))
  if (/Welcome|Tip/iu.test(first.screen?.title ?? '')) say(JSON.stringify(brief(await steps([{ action: 'keys', keys: 'escape' }]))))
  const alone = await steps([{ action: 'type', role: 'AXTextField', label: 'C2', text: '4321' }])
  say(JSON.stringify({ alone: brief(alone), c2: cell(alone.screen, 'C2') }))

  for (const [label, role, text] of [['C3', 'AXTextField', OUT], ['C3', 'AXTextField', `${OUT}\n`], ['Input line', 'AXTextArea', OUT], ['C3', 'AXTextField', '=SUM(B2:B5)']]) {
    const r = await steps([{ action: 'type', role, label, text }])
    say(JSON.stringify({ formula: text.slice(0, 16), label, ...brief(r), c3: cell(r.screen, 'C3') }))
  }
  const cells = ['D2', 'D3', 'D4', 'D5', 'E2', 'E3', 'E4', 'E5', 'F2', 'F3', 'F4', 'F5']
  for (const [at, name] of cells.entries()) {
    const wait = [0, 15, 40, 80, 130, 200][at % 6]
    mac.run(`(/tmp/k/onwrite ${String(wait)} 3 > /tmp/k/out 2>&1 < /dev/null &); sleep 0.7; exit 0`)
    const going = steps([{ action: 'type', role: 'AXTextField', label: name, text: '4321' }], 20_000)
    await sleep(3500)
    const state = await stateOf(page)
    const early = existsSync(join(folder, `result-${String(number)}.json`))
    await sleep(2200)
    const keys = mac.run('cat /tmp/k/out; exit 0').replace(/ready\s*/u, '').trim()
    const after = state.startsWith('paused') ? await resume() : state
    const r = await going
    mac.run(`osascript -e 'tell application "System Events" to key code 53'; exit 0`)
    await resume()
    const look = await steps([])
    say(JSON.stringify({ person: name, wait, keys, state, answeredWhilePaused: early, after, ...brief(r), cell: cell(look.screen, name), others: (look.screen?.controls ?? '').split('\n').filter((l) => /x/u.test(l.split(' = ')[1] ?? '')).slice(0, 4) }))
  }
  put(join(folder, 'answer.json'), { outcome: 'done', text: 'Fim.' })
  await sleep(1500)
}
