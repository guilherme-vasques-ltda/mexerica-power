import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { baixarMotor, Motor } from './motor.mjs'

const out = process.argv[process.argv.indexOf('--saida') + 1]
mkdirSync(out, { recursive: true })
const html = `<!doctype html><html lang="en"><title>Inventory probe</title>
<h1>Available inventory</h1><table><caption>Parts stock</caption>
<thead><tr><th scope="col">Part number</th><th scope="col">In stock</th></tr></thead>
<tbody><tr><td>Blue sprocket</td><td>47 units</td></tr></tbody></table>
<form><label for="requester">Requester</label><input id="requester"><button>Look up</button></form>
<div id="rich" contenteditable><p></p></div>
<div id="spinEdit" role="spinbutton" aria-label="Synthetic workflow count" contenteditable></div>
<label for="numeric">Synthetic units</label> <input id="numeric" type="number">
<label for="pwd">Senha de teste</label> <input id="pwd" type="password">
<script>
  document.querySelector('#rich p').textContent = 'qa-only-rich-draft';
  document.querySelector('#spinEdit').textContent = 'qa-only-spin-draft';
  document.querySelector('#numeric').value = '482913';
  const pwd = document.querySelector('#pwd');
  pwd.value = 'qa-only-revealed-pw';
  pwd.type = 'text';
</script>`
const site = createServer((_, res) =>
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html),
)
await new Promise((done, fail) => site.once('error', fail).listen(0, '127.0.0.1', done))
const exe = join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe')
const edge = spawn(
  exe,
  [
    '--no-first-run',
    '--disable-features=msEdgeSidebarV2',
    '--no-default-browser-check',
    `--user-data-dir=${join(out, 'edge-probe-profile')}`,
    `http://127.0.0.1:${site.address().port}/`,
  ],
  { stdio: 'ignore' },
)
let motor
try {
  motor = await Motor.abrir(baixarMotor(process.env.RUNNER_TEMP), {}, join(out, 'edge-driver.log'))
  let window
  for (let n = 0; n < 24 && !window; n++) {
    window = (await motor.chamar('list_windows')).dados.windows?.find((w) =>
      /Inventory probe/.test(w.title),
    )
    if (!window) await sleep(500)
  }
  if (!window) throw new Error('Edge did not open the fixture page')
  for (const whole of [false, true, false]) {
    const { dados } = await motor.chamar('get_window_state', {
      pid: window.pid,
      window_id: window.window_id,
      tree_format: 'elements',
      include_accessibility_tree: true,
      include_screenshot: false,
      ...(whole && { max_elements: 2500, timeout_ms: 3000 }),
    })
    const elements = dados.elements ?? []
    const observations = dados.observations ?? []
    const terms = ['Available inventory', 'Blue sprocket', '47 units', 'Requester']
    const found = (rows, label) =>
      rows.some((row) => [row.label, row.title, row.description].includes(label))
    const verdict = terms.map((label) => ({
      label,
      element: found(elements, label),
      observation: found(observations, label),
    }))
    const trace = { whole, truncated: dados.truncated === true, elements, observations, verdict }
    writeFileSync(
      join(out, `edge-read-${whole ? 'whole' : 'short'}.json`),
      JSON.stringify(trace, null, 2),
    )
    console.log(`EDGE READ ${whole ? 'whole' : 'short'} ${JSON.stringify(verdict)}`)
  }
} finally {
  await motor?.fechar()
  site.close()
  edge.kill()
}
