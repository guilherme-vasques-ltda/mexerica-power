import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { baixarMotor, Motor } from './motor.mjs'

const out = process.argv[process.argv.indexOf('--saida') + 1]
mkdirSync(out, { recursive: true })
const server = createServer((req, res) =>
  req.method === 'GET'
    ? res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(
        '<!doctype html><title>Value fixture</title><input aria-label="Fictional address" id="address" value="Old address"><input aria-label="Fixture password" id="secret" type="password" value="fixture-only"><input id="other" value="unchanged">',
      )
    : res.writeHead(405).end(),
)
await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done))
const profile = join(out, 'edge-value-profile')
const uri = `http://127.0.0.1:${server.address().port}/`
const edge = spawn(join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'), [
  '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
  `--user-data-dir=${profile}`, '--new-window', uri,
], { stdio: 'ignore' })
const poll = async (fn) => {
  for (const until = Date.now() + 12000; Date.now() < until; await sleep(200)) {
    const v = await fn()
    if (v) return v
  }
}
const ref = ({ pid, window_id }) => ({ pid, window_id })
let motor, notepad, socket
const failures = []
const run = async (name, task) => {
  try {
    const info = await task()
    console.log('DIRECT VALUE ' + JSON.stringify({ name, ok: true, ...info }))
  } catch (error) {
    failures.push(name)
    console.log('DIRECT VALUE ' + JSON.stringify({ name, ok: false, error: error.message }))
  }
}
try {
  motor = await Motor.abrir(baixarMotor(process.env.RUNNER_TEMP), {}, join(out, 'driver.log'))
  const windows = async () => (await motor.chamar('list_windows')).dados.windows ?? []
  const elements = async (window) => (await motor.chamar('get_window_state', {
    ...ref(window), include_screenshot: false, tree_format: 'elements',
    max_elements: 2500, timeout_ms: 3000,
  })).dados.elements ?? []
  const set = async (window, row, value) => {
    if (!row || row.is_password === true ||
        !['Edit', 'ComboBox'].includes(row.role) || !row.element_token ||
        !row.actions?.includes('set_value')) throw new Error('refused before write')
    return await motor.chamar('set_value', { ...ref(window), element_token: row.element_token, value })
  }
  await run('address', async () => {
    const ws = await poll(async () => {
      const portFile = join(profile, 'DevToolsActivePort')
      if (!existsSync(portFile)) return null
      const port = readFileSync(portFile, 'utf8').trim().split(/\r?\n/)[0]
      return (await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()))
        .find((tab) => tab.url === uri)?.webSocketDebuggerUrl
    })
    assert.ok(ws, 'no fixture tab to check independently')
    socket = new WebSocket(ws)
    await new Promise((done, fail) => {
      socket.addEventListener('open', done, { once: true })
      socket.addEventListener('error', fail, { once: true })
    })
    let id = 0
    const inspect = () => new Promise((resolve, reject) => {
      const expectId = ++id
      const timer = setTimeout(() => reject(new Error('Independent read timed out')), 2000)
      const onMessage = ({ data }) => {
        const reply = JSON.parse(data)
        if (reply.id !== expectId) return
        clearTimeout(timer)
        socket.removeEventListener('message', onMessage)
        resolve(reply.result?.result?.value)
      }
      socket.addEventListener('message', onMessage)
      socket.send(JSON.stringify({ id: expectId, method: 'Runtime.evaluate', params: {
        expression: "['address','secret','other'].map(id=>document.getElementById(id).value)",
        returnByValue: true,
      } }))
    })
    const window = await poll(async () => (await windows()).find((w) => /Value fixture/.test(w.title)))
    assert.ok(window, 'no fixture window')
    const list = await poll(async () => {
      const rows = await elements(window)
      return rows.some((r) => r.automation_id === 'address' || r.label === 'Fictional address') && rows
    })
    assert.ok(list, 'no editable address')
    const address = list.find((r) => r.role === 'Edit' && (r.automation_id === 'address' || r.label === 'Fictional address'))
    const password = list.find((r) => r.automation_id === 'secret' || r.label === 'Fixture password')
    assert.equal(password?.is_password, true, 'no recognized password row')
    await assert.rejects(set(window, password, 'must-not-write'), /refused before write/)
    await set(window, address, 'New address')
    const actual = await inspect()
    if (!actual || actual[0] !== 'New address' || actual[1] !== 'fixture-only' || actual[2] !== 'unchanged')
      throw new Error('Independent check found not-exact address or changed other field')
    return { exact: true, passwordUntouched: true, otherUntouched: true }
  })
  await run('notepad', async () => {
    notepad = spawn(join(process.env.SystemRoot, 'System32/notepad.exe'), [], { stdio: 'ignore' })
    const editor = await poll(async () => (await windows()).find((w) => /Notepad/.test(w.title)))
    assert.ok(editor, 'no Notepad window')
    await motor.chamar('hotkey', { ...ref(editor), keys: ['ctrl', 'shift', 's'], delivery_mode: 'foreground' })
    const dialog = await poll(async () => (await windows()).find((w) => w.pid === editor.pid &&
      w.window_id !== editor.window_id && /Save As/.test(w.title)))
    assert.ok(dialog, 'no Save As dialog')
    for (const [role, id, replacement] of [
      ['ComboBox', 'FileNameControlHost', 'one-fixture.txt'],
      ['Edit', '1001', 'two-fixture.txt'],
    ]) {
      const rows = await elements(dialog)
      const field = rows.find((r) => r.role === role && r.automation_id === id)
      const native = (write = false) => {
        const result = spawnSync('pwsh', [
          '-NoProfile', '-File', join(import.meta.dirname, 'value.ps1'),
          '-WindowId', String(dialog.window_id), '-ControlId', id, '-Kind', role,
          '-Desired', replacement, ...(write ? ['-WriteValue'] : []),
        ], { encoding: 'utf8', timeout: 8000 })
        return result.status === 0 ? JSON.parse(result.stdout) : null
      }
      let accepted = true
      let toolError = null
      try {
        const response = await set(dialog, field, replacement)
        toolError = response.dados?.code ?? null
      } catch { accepted = false }
      const direct = native()
      const observed = await elements(dialog)
      const driverExact = observed.some((r) => r.role === 'Edit' &&
        r.automation_id === '1001' && r.is_password !== true && r.value === replacement)
      const exact = direct?.exact || direct?.editExact || driverExact
      const pattern = exact ? null : native(true)
      console.log('NOTEPAD VALUE ' + JSON.stringify({
        role, found: !!field, token: !!field?.element_token, action: field?.actions?.includes('set_value'),
        accepted, direct, pattern, driverExact, toolError,
      }))
      if (role === 'Edit' && !exact && !pattern?.exact) throw new Error('Filename edit read-back mismatch')
    }
    return { saved: false }
  })
} finally {
  socket?.close()
  await motor?.fechar()
  server.closeAllConnections()
  server.close()
  edge.kill()
  notepad?.kill()
}
assert.deepEqual(failures, [], 'Direct-value fixture failures')
