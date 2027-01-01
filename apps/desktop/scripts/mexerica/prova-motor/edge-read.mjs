import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { baixarMotor, Motor } from './motor.mjs'

const out = process.argv[process.argv.indexOf('--saida') + 1]
const html = `<!doctype html><html lang="en"><title>Inventory probe</title>
<h1>Available inventory</h1><h2>Contact proof</h2><p>Ordinary text probe</p><table><caption>Parts stock</caption>
<thead><tr><th scope="col">Part number</th><th scope="col">In stock</th></tr></thead>
<tbody><tr><td>Blue sprocket</td><td>47 units</td></tr></tbody></table>
<form><label for="requester">Requester</label><input id="requester"><button>Look up</button></form>`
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
  for (const whole of [false, true]) {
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
    const terms = ['Available inventory', 'Contact proof', 'Ordinary text probe']
    const pick = (rows) =>
      rows
        .filter((row) => terms.some((term) => [row.label, row.title, row.description].includes(term)))
        .map(({ role, label, in_web_content, heading_level, description }) => ({
          role, label, in_web_content, heading_level, description,
        }))
    const verdict = { elements: pick(elements), observations: pick(observations) }
    const trace = { whole, truncated: dados.truncated === true, elements, observations, verdict }
    writeFileSync(
      join(out, `edge-read-${whole ? 'whole' : 'short'}.json`),
      JSON.stringify(trace, null, 2),
    )
    console.log(`EDGE READ ${whole ? 'whole' : 'short'} ${JSON.stringify(verdict)}`)
  }
  const native = spawnSync('pwsh', [
    '-NoProfile', '-File', join(import.meta.dirname, 'headings.ps1'), '-WindowId', String(window.window_id),
  ], { encoding: 'utf8', timeout: 15_000 })
  if (native.status !== 0) throw new Error(native.stderr || `Native heading probe: ${native.error}`)
  const rows = JSON.parse(native.stdout)
  console.log('EDGE UIA ' + JSON.stringify(rows))
  assert.ok(rows.some(({ Name, Heading }) => Name === 'Available inventory' && Heading === 80051))
  assert.ok(rows.some(({ Name, Heading }) => Name === 'Contact proof' && Heading === 80052))
  assert.ok(!rows.some(({ Name, Heading }) => Name === 'Ordinary text probe' && Heading >= 80051))
} finally {
  await motor?.fechar()
  site.close()
  edge.kill()
}
