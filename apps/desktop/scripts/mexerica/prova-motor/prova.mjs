// Disposable measurement, never merged: which controls of common Mac apps can be numbered, and how fast.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'

import { baixarMotor, Motor } from './motor.mjs'

const { values } = parseArgs({ options: { saida: { type: 'string' }, rodadas: { type: 'string' } } })
const out = path.resolve(values.saida)
mkdirSync(out, { recursive: true })
const here = import.meta.dirname
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const sh = (cmd, args = []) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 60000, maxBuffer: 1 << 26 })
  return (r.stdout ?? '') + (r.status ? `\n[exit ${r.status}] ${r.stderr ?? ''}` : '')
}
const osa = (script) => sh('osascript', ['-e', script])

const lister = path.join(out, 'lister')
execFileSync('swiftc', ['-O', path.join(here, 'numeros.swift'), '-o', lister], { stdio: 'inherit' })
const driver = await Motor.abrir(baixarMotor(out), {}, path.join(out, 'calls.log'))

const site = path.join(out, 'vendas.html')
const rows = ['Ana Souza', 'Bruno Lima', 'Carla Dias', 'Diego Rocha', 'Elisa Melo']
  .map((n, i) => `<tr><td><a href="#${i}">${n}</a></td><td>R$ 180</td><td><button>Abrir</button></td><td><input type="checkbox" aria-label="sel"></td></tr>`)
  .join('')
writeFileSync(site, `<!doctype html><meta charset="utf-8"><title>Vendas</title><body style="font:16px sans-serif">
<nav><a href="#a">Pedidos</a> <a href="#b">Clientes</a> <a href="#c">Produtos</a></nav><h1>Pedidos</h1>
<input placeholder="Buscar pedido"> <select><option>Todos</option><option>Pago</option></select> <input type="date"> <input type="file">
<table>${rows}</table><p><textarea placeholder="Observações"></textarea></p>
<p><label><input type="radio" name="r"> Pix</label> <label><input type="radio" name="r"> Cartão</label> <input type="range"></p>
<div onclick="this.textContent='ok'" style="border:1px solid;display:inline-block;padding:6px">Div que clica</div> <div role="button" tabindex="0">Papel de botão</div>
<p><summary>x</summary><details><summary>Mais detalhes</summary>conteúdo</details></p><button>Novo pedido</button> <button aria-label="Apagar">🗑</button> <button>Enviar</button>
<p style="margin-top:1500px"><a href="#fim">Link fora da tela</a></p>`)

const folder = path.join(process.env.HOME, 'Desktop', 'Contratos')
mkdirSync(folder, { recursive: true })
for (const name of ['Contrato antigo.pdf', 'Orçamento.txt', 'Foto.png', 'Notas.txt']) writeFileSync(path.join(folder, name), 'x')
writeFileSync(path.join(out, 'carta.txt'), 'Proposta para a Escola Aurora\n')

const apps = [
  { id: 'finder', process: 'Finder', open: () => sh('open', [folder]) },
  { id: 'safari', process: 'Safari', open: () => sh('open', ['-a', 'Safari', site]) },
  { id: 'safari-wiki', process: 'Safari', open: () => sh('open', ['-a', 'Safari', 'https://pt.wikipedia.org/wiki/Brasil']) },
  { id: 'chrome', process: 'Google Chrome', open: () => sh('open', ['-na', 'Google Chrome', '--args', '--no-first-run', '--no-default-browser-check', 'file://' + site]) },
  { id: 'chrome-wiki', process: 'Google Chrome', open: () => sh('open', ['-a', 'Google Chrome', 'https://pt.wikipedia.org/wiki/Brasil']) },
  { id: 'notes', process: 'Notes', open: () => sh('open', ['-a', 'Notes']) },
  { id: 'mail', process: 'Mail', open: () => sh('open', ['-a', 'Mail']) },
  { id: 'settings', process: 'System Settings', open: () => sh('open', ['-a', 'System Settings']) },
  { id: 'textedit', process: 'TextEdit', open: () => sh('open', ['-a', 'TextEdit', path.join(out, 'carta.txt')]) },
  { id: 'calendar', process: 'Calendar', open: () => sh('open', ['-a', 'Calendar']) },
]
sh('defaults', ['write', '-g', 'AppleLanguages', '-array', 'pt-BR'])
const report = []
const measure = async (app, suffix) => {
  osa(`tell application "System Events" to set frontmost of process "${app.process}" to true`)
  await sleep(1500)
  const pid = Number(sh('pgrep', ['-x', app.process]).split('\n')[0])
  const entry = { id: app.id + suffix, pid }
  sh('screencapture', ['-x', path.join(out, entry.id + '.png')])
  if (pid) {
    for (const [key, extra] of [['plain', []], ['manual', ['--manual']]]) {
      try { entry[key] = JSON.parse(sh(lister, [String(pid), ...extra])) } catch (error) { entry[key] = { error: String(error) } }
    }
    const windows = (await driver.chamar('list_windows')).dados.windows ?? []
    const win = windows.find((w) => w.pid === pid && w.is_on_screen !== false && (w.bounds?.height ?? 0) > 150)
    if (win) {
      for (const [key, more] of [['short', {}], ['whole', { max_elements: 2500, timeout_ms: 3000 }]]) {
        const read = await driver.chamar('get_window_state', { pid, window_id: win.window_id, include_screenshot: false, tree_format: 'elements', include_accessibility_tree: true, ...more })
        entry[key] = { ms: read.ms, total: (read.dados.elements ?? []).length, elements: read.dados.elements ?? [], error: read.erro ? read.texto.slice(0, 300) : undefined }
      }
    } else entry.noWindow = true
  }
  report.push(entry)
  console.log(entry.id, 'swift', entry.plain?.items?.length, Math.round(entry.plain?.ms), 'manual', entry.manual?.items?.length, Math.round(entry.manual?.ms), 'driver', entry.short?.total, Math.round(entry.short?.ms), entry.whole?.total, Math.round(entry.whole?.ms), 'trusted', entry.plain?.trusted)
  writeFileSync(path.join(out, 'report.json'), JSON.stringify(report))
}
sh('sudo', ['xattr', '-dr', 'com.apple.quarantine', '/Applications/Google Chrome.app'])
const press = (process, names) => osa(`tell application "System Events" to tell process "${process}"
 repeat with n in {${names.map((n) => `"${n}"`).join(', ')}}
  try
   click (first button of entire contents of window 1 whose name is (n as text))
   return (n as text)
  end try
 end repeat
end tell`)
for (const app of apps.filter((one) => /safari|chrome|notes|calendar/.test(one.id))) {
  try {
    app.open()
    await sleep(app.id.includes('wiki') ? 8000 : 6000)
    await measure(app, '')
    // A first-run sheet covers some apps: press its default button once and measure again.
    if (app.id === 'notes') {
      for (let i = 0; i < 4; i++) { console.log('pressed', press('Notes', ['Continuar', 'Continue', 'Cancelar', 'Cancel', 'OK', 'Agora Não', 'Not Now'])); await sleep(2000) }
      osa('tell application "Notes" to make new note with properties {body:"Lista da oficina"}')
      await sleep(3000)
      await measure(app, '-2')
    }
  } catch (error) {
    console.log(app.id, String(error))
  }
}
await driver.fechar()
sh('rm', ['-rf', path.join(out, 'motor'), lister])
for (const name of sh('ls', [out]).split('\n')) if (name.endsWith('.tar.gz')) sh('rm', [path.join(out, name)])
process.exit()
