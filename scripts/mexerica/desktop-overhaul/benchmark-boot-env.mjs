// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

import { extractTopLevelModuleSpecifiers } from './helpers/imports.mjs'

export const FORBIDDEN_MAIN_EXTERNALS = [
  'undici',
  'electron-updater',
  'archiver',
  'tldts',
  'posthog-node',
  'node-pty',
  'electron-chrome-extensions',
  '@kubernetes/client-node',
]

const NODE_LOADABLE_EXTERNALS = new Set([
  'undici',
  'electron-updater',
  'archiver',
  'tldts',
  'posthog-node',
  'node-pty',
  '@kubernetes/client-node',
])

const noopAsync = () => Promise.resolve()

export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
export const round1 = (value) => Math.round(value * 10) / 10
export const round2 = (value) => Math.round(value * 100) / 100

export function median(values) {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const raw = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2

  return round1(raw)
}

const x11SocketPath = (n) => path.join(os.tmpdir(), '.X11-unix', `X${n}`)
const x11LockPath = (n) => path.join(os.tmpdir(), `.X${n}-lock`)

async function stopXvfb(xvfb, displayNum) {
  if (xvfb.exitCode !== null) return
  const exited = new Promise((resolve) => xvfb.once('exit', resolve))

  xvfb.kill('SIGTERM')
  let timer = null

  await Promise.race([
    exited,
    new Promise((resolve) => {
      timer = setTimeout(resolve, 1500)
    }),
  ])
  if (timer) clearTimeout(timer)
  if (xvfb.exitCode === null) {
    xvfb.kill('SIGKILL')
    fs.rmSync(x11LockPath(displayNum), { force: true })
    fs.rmSync(x11SocketPath(displayNum), { force: true })
  }
}

export async function ensureLinuxDisplay() {
  if (process.platform !== 'linux') return { display: process.env.DISPLAY, cleanup: noopAsync }
  const existing = process.env.DISPLAY
  const match = existing?.match(/^:(\d+)/u)

  if (match && fs.existsSync(x11SocketPath(match[1]))) {
    return { display: existing, cleanup: noopAsync }
  }
  for (let num = 120; num <= 199; num += 1) {
    const numStr = String(num)
    const sock = x11SocketPath(numStr)

    if (fs.existsSync(sock) || fs.existsSync(x11LockPath(numStr))) continue
    const display = `:${numStr}`
    const xvfb = spawn('Xvfb', [display, '-screen', '0', '1440x900x24', '-nolisten', 'tcp'], {
      stdio: 'ignore',
    })
    const deadline = Date.now() + 5000

    while (Date.now() < deadline && !fs.existsSync(sock) && xvfb.exitCode === null) await delay(50)
    if (fs.existsSync(sock)) return { display, cleanup: () => stopXvfb(xvfb, numStr) }
    await stopXvfb(xvfb, numStr)
  }

  throw new Error('Could not acquire or start an Xvfb DISPLAY for Electron on Linux')
}

export async function startBenchBackend(authMeDelayMs) {
  const timers = new Set()
  const server = http.createServer((req, res) => {
    const urlPath = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    const writeJson = (body) => {
      if (res.writableEnded) return
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }

    if (urlPath === '/auth/me') {
      const timer = setTimeout(() => {
        timers.delete(timer)
        writeJson({
          id: 'user-bench-1',
          name: 'Mexerica Bench',
          email: 'bench@mexerica.test',
          username: 'mexerica-bench',
        })
      }, authMeDelayMs)

      timers.add(timer)

      return
    }
    if (urlPath === '/teams') {
      writeJson({ teams: [{ id: 'team-bench-1', name: 'Mexerica Bench', slug: 'mexerica-bench' }] })

      return
    }
    writeJson(urlPath === '/invitations' ? { invitations: [] } : {})
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const origin = `http://127.0.0.1:${String(server.address().port)}`

  return {
    origin,
    close: () =>
      new Promise((resolve) => {
        for (const timer of timers) clearTimeout(timer)
        timers.clear()
        server.closeAllConnections?.()
        server.close(() => resolve())
      }),
  }
}

export function seedIsolatedProfile(runDir, apiOrigin) {
  const xdgConfig = path.join(runDir, 'xdg-config')
  const xdgData = path.join(runDir, 'xdg-data')
  const xdgCache = path.join(runDir, 'xdg-cache')
  const userData = path.join(xdgConfig, 'Mexerica')
  const signInDir = path.join(runDir, 'sign-in')
  const runtimeDir = path.join(runDir, 'empty-runtime')

  for (const dir of [userData, xdgData, xdgCache, signInDir, runtimeDir]) {
    fs.mkdirSync(dir, { recursive: true })
  }
  fs.writeFileSync(path.join(userData, 'theme.json'), JSON.stringify({ theme: 'light' }))
  fs.writeFileSync(path.join(userData, 'first-launch.json'), '{}')
  const desktopYaml = [
    `api: ${apiOrigin}`,
    'token: bench-session-token-123',
    'user: Mexerica Bench',
    'username: mexerica-bench',
    'userInfo:',
    '  id: user-bench-1',
    '  name: Mexerica Bench',
    '  email: bench@mexerica.test',
    '  username: mexerica-bench',
    '',
  ].join('\n')

  fs.writeFileSync(path.join(signInDir, 'desktop.yaml'), desktopYaml, { mode: 0o600 })

  return {
    XDG_CONFIG_HOME: xdgConfig,
    XDG_DATA_HOME: xdgData,
    XDG_CACHE_HOME: xdgCache,
    NUPHOS_API_URL: apiOrigin,
    NUPHOS_CLI_CONFIG: path.join(signInDir, 'cli.yaml'),
    NUPHOS_LOCAL_RUNTIME_DIR: runtimeDir,
    POSTHOG_KEY: '',
  }
}

function findLatestAsset(assetsDir, ext) {
  const candidates = fs
    .readdirSync(assetsDir)
    .filter((name) => name.startsWith('index-') && name.endsWith(ext))
    .map((name) => {
      const fullPath = path.join(assetsDir, name)

      return { fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs }
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)

  if (candidates.length === 0) throw new Error(`No index-*${ext} found in ${assetsDir}`)

  return candidates[0].fullPath
}

function classifySpecifier(spec, file, queue, found) {
  if (spec.startsWith('./') || spec.startsWith('../')) {
    const resolved = path.resolve(path.dirname(file), /\.[cm]?js$/.test(spec) ? spec : `${spec}.js`)

    queue.push(resolved)

    return
  }
  const match = FORBIDDEN_MAIN_EXTERNALS.find((pkg) => spec === pkg || spec.startsWith(`${pkg}/`))

  if (match) found.add(match)
}

function scanEagerMainExternals(distElectronDir) {
  const visited = new Set()
  const queue = [path.join(distElectronDir, 'main.js')]
  const found = new Set()

  while (queue.length > 0) {
    const file = queue.shift()

    if (visited.has(file) || !fs.existsSync(file)) continue
    visited.add(file)
    const src = fs.readFileSync(file, 'utf8')

    if (/tldts-core/iu.test(src)) found.add('tldts')
    for (const spec of extractTopLevelModuleSpecifiers(src)) {
      classifySpecifier(spec, file, queue, found)
    }
  }

  return [...found].sort()
}

export function measureEagerExternalsImportMs(desktopDir, externals) {
  const loadable = externals.filter((pkg) => NODE_LOADABLE_EXTERNALS.has(pkg))

  if (loadable.length === 0) return 0
  const script =
    'import { performance } from "node:perf_hooks"; const t0 = performance.now(); for (const p of JSON.parse(process.argv[1])) await import(p); process.stdout.write(String(performance.now() - t0));'
  const raw = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', script, JSON.stringify(loadable)],
    { cwd: desktopDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  )

  return round1(Number.parseFloat(raw.trim()))
}

export function measureBundleStats(desktopDir) {
  const assetsDir = path.join(desktopDir, 'dist', 'assets')
  const distElectronDir = path.join(desktopDir, 'dist-electron')
  const jsBuf = fs.readFileSync(findLatestAsset(assetsDir, '.js'))
  const cssBuf = fs.readFileSync(findLatestAsset(assetsDir, '.css'))
  const indexHtml = fs.readFileSync(path.join(desktopDir, 'dist', 'index.html'), 'utf8')
  const preloadCount = (indexHtml.match(/rel="modulepreload"/gu) ?? []).length
  const mainJsBytes = fs.statSync(path.join(distElectronDir, 'main.js')).size
  const eagerForbiddenExternals = scanEagerMainExternals(distElectronDir)

  return {
    indexJsBytes: jsBuf.length,
    indexJsGzipBytes: zlib.gzipSync(jsBuf, { level: 6 }).length,
    indexCssBytes: cssBuf.length,
    indexCssGzipBytes: zlib.gzipSync(cssBuf, { level: 6 }).length,
    mainJsBytes,
    startupJsChunkCount: 1 + preloadCount,
    eagerForbiddenExternals,
    eagerExternalsImportMs: measureEagerExternalsImportMs(desktopDir, eagerForbiddenExternals),
  }
}
