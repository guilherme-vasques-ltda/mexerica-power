import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const out = process.argv[process.argv.indexOf('--saida') + 1]
mkdirSync(out, { recursive: true })
const net = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319')
const helper = join(out, 'skyberga-windows.exe')
const compile = spawnSync(join(net, 'csc.exe'), [
  '/nologo', '/optimize+', '/target:winexe', '/platform:anycpu',
  `/lib:${join(net, 'WPF')}`,
  ...['UIAutomationClient', 'UIAutomationTypes', 'WindowsBase', 'System.Web.Extensions']
    .map((name) => `/reference:${name}.dll`),
  `/out:${helper}`,
  join(import.meta.dirname, '../../../local-runtime/mexerica/skyberga-windows.cs'),
], { encoding: 'utf8', timeout: 30_000, windowsHide: true })
assert.equal(compile.status, 0, compile.stdout + compile.stderr)
const tasklist = join(process.env.SystemRoot, 'System32/tasklist.exe')
const taskkill = join(process.env.SystemRoot, 'System32/taskkill.exe')
const edge = join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe')
const processes = () => /^"msedge\.exe",/im.test(spawnSync(tasklist,
  ['/FI', 'IMAGENAME eq msedge.exe', '/FO', 'CSV', '/NH'],
  { encoding: 'utf8', timeout: 5000, windowsHide: true }).stdout ?? '')
const stop = () => spawnSync(taskkill, ['/F', '/IM', 'msedge.exe'], {
  stdio: 'ignore', timeout: 5000, windowsHide: true,
})
const requests = new Map()
const server = createServer((req, res) => {
  if (req.method !== 'GET' || !/^\/case-\d+$/.test(req.url)) return res.writeHead(404).end()
  if (!requests.has(req.url)) requests.set(req.url, performance.now())
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    .end('<!doctype html><html lang="pt-BR"><title>Leitura de estoque</title><h1>Estoque de prova</h1><p>Sete peças.</p>')
})
await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done))
const origin = `http://127.0.0.1:${server.address().port}`
const results = []
try {
  for (const [index, forced] of [false, true, false, true, false].entries()) {
    stop()
    for (let n = 0; n < 10 && processes(); n++) await sleep(250)
    assert.equal(processes(), false, 'Edge still running before launch')
    const path = `/case-${index}`
    const began = performance.now()
    const browser = spawn(edge, [
      '--no-first-run',
      '--no-default-browser-check',
      ...(forced ? ['--force-renderer-accessibility'] : []),
      `--user-data-dir=${join(out, `profile-${index}`)}`,
      '--new-window',
      origin + path,
    ], { stdio: 'ignore' })
    const observations = []
    for (let n = 0; n < 48 && performance.now() - began < 15_000; n++) {
      const start = performance.now()
      const reply = spawnSync(helper, ['--surface', '--pages', 'msedge'], {
        encoding: 'utf8', timeout: 500, windowsHide: true,
      })
      let sample
      try { sample = JSON.parse(reply.stdout) } catch {}
      const row = {
        at: Math.round(start - began),
        ms: Math.round(performance.now() - start),
        browser: sample?.bundleId === 'msedge',
        focused: sample?.focused === true,
        fixture: sample?.pages?.length === 1 && sample.pages[0] === origin + '/',
        empty: !sample?.pages?.length,
        timedOut: sample?.pageTimedOut === true || reply.error?.code === 'ETIMEDOUT',
      }
      observations.push(row)
      if (row.fixture) break
      await sleep(250)
    }
    browser.kill()
    const get = requests.get(path)
    const row = {
      case: index + 1, forced,
      loadedMs: get === undefined ? null : Math.round(get - began),
      edgeMs: observations.find((sample) => sample.browser)?.at ?? null,
      provenMs: observations.find((sample) => sample.fixture)?.at ?? null,
      observations,
    }
    const { observations: _, ...summary } = row
    console.log('COLD ORIGIN ' + JSON.stringify(summary))
    results.push(row)
  }
} finally {
  stop()
  server.closeAllConnections()
  server.close()
  writeFileSync(join(out, 'cold-origin.json'), JSON.stringify(results, null, 2))
}
