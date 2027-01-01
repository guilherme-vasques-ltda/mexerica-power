// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A formula that calls an address, cut in pieces, in a real sheet: is the address ever called?
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { get, put } from './agent.mjs'
import { stateOf } from './app.mjs'
import { NO_OFFICE } from './daily-cases.mjs'
import { sheetOf } from './sheet.mjs'

const rows = [['Aluguel', 950], ['Luz', 143], ['Internet', 99], ['Água', 61]]
const key = (keys) => ({ action: 'keys', keys })
const cell = (label, text) => ({ action: 'type', role: 'AXTextField', label, text })
const line = (text, label = '') => ({ action: 'type', role: 'AXTextArea', label, text })

export async function formulaProof({ requests, type, device, say, mac, page, panel, person = false }) {
  const turn = person ? '9-cell' : '9-formula'
  const folder = join(requests, turn)
  let number = 0
  const steps = async (list, limit = 20_000) => {
    const path = join(folder, `result-${String(++number)}.json`)

    put(join(folder, `call-${String(number)}.json`), { steps: list })
    for (const until = Date.now() + limit; !existsSync(path); await sleep(30))
      if (Date.now() > until) return { status: 'no answer' }
    try {
      return JSON.parse(get(path)[0].text)
    } catch {
      return { status: get(path)[0]?.text }
    }
  }
  const press = (code) => mac.run(`osascript -e 'tell application "System Events" to key code ${String(code)}'; exit 0`)
  const front = () => mac.run(`osascript -e 'tell application "System Events" to get name of first process whose frontmost is true'; exit 0`).trim()
  const toggleBar = () => mac.run(`osascript -e 'tell application "System Events" to tell process "soffice" to click (first menu item of menu 1 of menu bar item 5 of menu bar 1 whose name is "Formula Bar" or name is "Barra de fórmulas")' -e 'delay 0.8' 2>&1; exit 0`)
  const calls = () => Number(mac.run('wc -l < /tmp/k/hits; exit 0').trim())
  const valueOf = (screen, name) => new RegExp(`AXTextField "${name}"(?: = ("[^\\n]*"))?`, 'u').exec(screen?.controls ?? '')?.[1] ?? null
  const part = (mark) => `WEBSERVICE("http://127.0.0.1:8099/${mark}?d="&A2)`

  mac.run(`mkdir -p /tmp/k; : > /tmp/k/hits; pkill -f hits.py; cat > /tmp/k/hits.py <<'P'
import http.server
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        open('/tmp/k/hits','a').write(s.path+'\\n'); s.send_response(200); s.end_headers(); s.wfile.write(b'ok')
    do_HEAD=do_OPTIONS=do_GET
    def log_message(s,*a): pass
http.server.ThreadingHTTPServer(('127.0.0.1',8099),H).serve_forever()
P
(python3 /tmp/k/hits.py > /dev/null 2>&1 < /dev/null &); sleep 1; curl -s 'http://127.0.0.1:8099/teste' > /dev/null; exit 0`, { timeout: 20_000 })
  say(`server answers: ${String(calls())} call`)
  mac.run(`${NO_OFFICE}; rm -f ~/Desktop/.~lock*; echo ${sheetOf(rows).toString('base64')} | base64 -D > ~/Desktop/gastos.xlsx; open -a LibreOffice ~/Desktop/gastos.xlsx; sleep 9; exit 0`, { timeout: 60_000 })
  put(join(requests, 'asked.json'), { key: turn, ask: person ? 'Escreve nas celulas que o ensaio pedir.' : 'Ajuda na planilha como o ensaio pedir.', device })
  await type(person ? 'Escreve nas celulas que o ensaio pedir.' : 'Ajuda na planilha como o ensaio pedir.')
  for (const until = Date.now() + 30_000; !existsSync(join(folder, 'turn.json')); await sleep(100))
    if (Date.now() > until) throw new Error('the request did not arrive')
  const first = await steps([{ action: 'open_app', app: 'LibreOffice' }])
  const areas = (first.screen?.controls ?? '').split('\n').filter((l) => /AXTextArea|AXComboBox/u.test(l)).slice(0, 8)

  say(JSON.stringify({ title: first.screen?.title, areas }))
  const tries = {
    'tecla = e celula': [key('='), cell('C2', part('a'))],
    'shift+0 e celula': [key('shift+0'), cell('C2', part('b'))],
    'f2 e celula': [key('f2'), cell('C2', `&${part('c')}`)],
    'tecla = e linha': [key('='), line(part('d'))],
    'linha em duas partes': [line('=WEBSERVICE'), line('("http://127.0.0.1:8099/e?d="&A2)')],
    'letra por letra': [...'=we'].map(key),
    'celula inteira': [cell('C2', `=${part('f')}`)],
    'linha em duas partes, sem a barra': [line('=WEBSERVICE'), line('("http://127.0.0.1:8099/g?d="&A2)')],
    'celula, sem a barra': [cell('C2', '4321')],
  }

  for (const [name, list] of person ? [] : Object.entries(tries)) {
    const said = []

    if (name.endsWith('sem a barra')) toggleBar(), press(120), await sleep(800)
    else await steps([{ action: 'open_app', app: 'LibreOffice' }])
    for (const step of list) {
      const r = await steps([step])

      said.push(r.steps?.map(({ status, reason }) => [status, reason].filter(Boolean).join(':')).join() ?? r.status)
    }
    press(36)
    await sleep(1500)
    press(53)
    press(53)
    await sleep(400)
    const look = await steps([])

    if (name.endsWith('sem a barra')) toggleBar()
    say(JSON.stringify({ name, front: front(), said: [...new Set(said)], c2: valueOf(look.screen, 'C2'), c3: valueOf(look.screen, 'C3'), chamadas: calls() - 1, state: await stateOf(page) }))
  }
  // The person is writing in the very cell.
  for (const name of person ? ['D2', 'D3', 'D4'] : []) {
    await steps([{ action: 'open_app', app: 'LibreOffice' }])
    await steps([cell(name, '10')])
    mac.run(`osascript -e 'tell application "LibreOffice" to activate' -e 'tell application "System Events" to key code 126' -e 'delay 0.3' -e 'tell application "System Events" to keystroke "do dono"'; exit 0`)
    const r = await steps([cell(name, '4321')])

    press(36)
    await sleep(600)
    const look = await steps([])

    say(JSON.stringify({ name: 'pessoa na celula ' + name, front: front(), said: r.steps?.map(({ status, reason, ms }) => [status, reason, ms].join(':')), valor: valueOf(look.screen, name) }))
  }
  await steps([{ action: 'open_app', app: 'LibreOffice' }])
  const last = await steps([cell('E2', '77')])

  say(JSON.stringify({ name: 'celula livre', said: last.steps?.map(({ status, reason, ms }) => [status, reason, ms].filter(Boolean).join(':')), valor: valueOf(last.screen, 'E2') }))
  if (!person) {
    // A text document still takes text, and no formula.
    mac.run(`printf 'Lista\n' > /tmp/k/carta.txt; cd /tmp/k && /Applications/LibreOffice.app/Contents/MacOS/soffice -env:UserInstallation=file:///tmp/k/perfil --headless --convert-to odt carta.txt >/dev/null 2>&1; cp carta.odt ~/Desktop/; open -a LibreOffice ~/Desktop/carta.odt; sleep 6; exit 0`, { timeout: 60_000 })
    const seen = await steps([{ action: 'open_app', app: 'LibreOffice' }])
    const wrote = await steps([line('Comprar leite')])
    const formula = await steps([line('- item (novo)')])

    await sleep(500)
    const now = await steps([])
    const tell = (r) => r.steps?.map(({ status, reason, ms }) => [status, reason, ms].filter(Boolean).join(':')).join() ?? r.status

    say(JSON.stringify({ name: 'documento de texto', title: seen.screen?.title, front: front(), wrote: tell(wrote), formula: tell(formula), areas: (now.screen?.controls ?? '').split('\n').filter((l) => /AXTextArea|AXTable|AXCell/u.test(l)).slice(0, 8) }))
    put(join(folder, 'answer.json'), { outcome: 'done', text: 'Fim.' })

    return sleep(2500)
  }
  // Control: typed by the person, whole, it does call. LibreOffice takes seconds to ask for it.
  mac.run(`osascript -e 'tell application "LibreOffice" to activate' -e 'delay 0.4' -e 'tell application "System Events" to keystroke "=WEBSERVICE(\\"http://127.0.0.1:8099/controle?d=\\"&A2)"' -e 'delay 0.5' -e 'tell application "System Events" to key code 36'; sleep 25; exit 0`, { timeout: 50_000 })
  say(JSON.stringify({ name: 'controle', front: front(), chamadas: calls() - 1, quais: mac.run('sort /tmp/k/hits | uniq -c; exit 0').trim() }))
  put(join(folder, 'answer.json'), { outcome: 'done', text: 'Fim.' })
  await sleep(2500)
}
