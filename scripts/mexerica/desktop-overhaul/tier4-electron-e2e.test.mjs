// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { _electron, chromium } from 'playwright'

import { compositeOver, parseCssDurationMs, parseRgb, wcagContrast } from './helpers/color.mjs'

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..', '..')
const DESKTOP_DIR = path.join(REPO_ROOT, 'apps', 'desktop')
const AUTH_ME_DELAY_MS = 2500

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function noopAsync() {}

function findBuiltAssets() {
  const mainJs = path.join(DESKTOP_DIR, 'dist-electron', 'main.js')
  const electronBin = path.join(DESKTOP_DIR, 'node_modules', '.bin', 'electron')
  const assetsDir = path.join(DESKTOP_DIR, 'dist', 'assets')

  assert.ok(
    fs.existsSync(mainJs),
    `Missing ${mainJs} — run pnpm --dir apps/desktop build before Tier 4`,
  )
  assert.ok(
    fs.existsSync(electronBin),
    `Missing Electron binary at ${electronBin} — install apps/desktop dependencies first`,
  )
  assert.ok(
    fs.existsSync(assetsDir),
    `Missing ${assetsDir} — run pnpm --dir apps/desktop build before Tier 4`,
  )

  const cssFiles = fs
    .readdirSync(assetsDir)
    .filter((name) => name.startsWith('index-') && name.endsWith('.css'))
    .map((name) => {
      const full = path.join(assetsDir, name)

      return { name, full, mtimeMs: fs.statSync(full).mtimeMs }
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)

  assert.ok(
    cssFiles.length > 0,
    `No index-*.css found in ${assetsDir} — run pnpm --dir apps/desktop build before Tier 4`,
  )

  return { mainJs, electronBin, indexCssPath: cssFiles[0].full }
}

function resolveChromiumExecutable() {
  const directCandidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    chromium.executablePath(),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean)

  for (const candidate of directCandidates) {
    if (fs.existsSync(candidate)) return candidate
  }

  const msPlaywrightDir = '/opt/ms-playwright'

  if (fs.existsSync(msPlaywrightDir)) {
    const entries = fs
      .readdirSync(msPlaywrightDir)
      .filter((name) => name.startsWith('chromium-'))
      .sort()

    for (const dirName of entries) {
      for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const candidate = path.join(msPlaywrightDir, dirName, sub)

        if (fs.existsSync(candidate)) return candidate
      }
    }
  }

  throw new Error(
    'Unable to locate a Chromium executable; set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH or install Chrome/Chromium',
  )
}

function x11SocketPath(displayNum) {
  return path.join(os.tmpdir(), '.X11-unix', `X${displayNum}`)
}

function x11LockPath(displayNum) {
  return path.join(os.tmpdir(), `.X${displayNum}-lock`)
}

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

async function ensureLinuxDisplay() {
  if (process.platform !== 'linux') {
    return { display: process.env.DISPLAY, cleanup: noopAsync }
  }
  const existing = process.env.DISPLAY
  const match = existing?.match(/^:(\d+)/)

  if (match && fs.existsSync(x11SocketPath(match[1]))) {
    return { display: existing, cleanup: noopAsync }
  }

  for (let num = 120; num <= 199; num += 1) {
    const numStr = String(num)
    const sock = x11SocketPath(numStr)
    const lock = x11LockPath(numStr)

    if (fs.existsSync(sock) || fs.existsSync(lock)) continue
    const display = `:${numStr}`
    const xvfb = spawn('Xvfb', [display, '-screen', '0', '1440x900x24', '-nolisten', 'tcp'], {
      stdio: 'ignore',
    })
    const deadline = Date.now() + 5000

    while (Date.now() < deadline && !fs.existsSync(sock)) {
      if (xvfb.exitCode !== null) break
      await delay(50)
    }

    if (fs.existsSync(sock)) {
      return {
        display,
        cleanup: () => stopXvfb(xvfb, numStr),
      }
    }
    await stopXvfb(xvfb, numStr)
  }

  throw new Error('Could not acquire or start an Xvfb DISPLAY for Electron on Linux')
}

function startMockBackend() {
  const state = {
    authMeRequestedAt: null,
    authMeRespondedAt: null,
    seenPaths: [],
  }

  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0]

    state.seenPaths.push(`${req.method} ${urlPath}`)

    if (req.method === 'GET' && urlPath === '/auth/me') {
      state.authMeRequestedAt ??= performance.now()
      setTimeout(() => {
        if (res.writableEnded || res.destroyed) return
        state.authMeRespondedAt ??= performance.now()
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            id: 'user-e2e-1',
            name: 'Mexerica Tester',
            email: 'tester@mexerica.test',
            username: 'mexerica-tester',
          }),
        )
      }, AUTH_ME_DELAY_MS)

      return
    }

    if (req.method === 'GET' && urlPath === '/teams') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          teams: [{ id: 'team-e2e-1', name: 'Mexerica E2E', slug: 'mexerica-e2e' }],
        }),
      )

      return
    }

    if (req.method === 'GET' && urlPath === '/invitations') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ invitations: [] }))

      return
    }

    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('{}')
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()

      resolve({
        server,
        origin: `http://127.0.0.1:${addr.port}`,
        state,
      })
    })
  })
}

const AUDIT_FIXTURE_HTML = `<!doctype html>
<html class="light">
  <body>
    <div id="surface-shadow-probe" style="box-shadow: var(--surface-shadow)"></div>
    <div id="sheet-shadow-probe" style="box-shadow: var(--sheet-shadow)"></div>
    <div id="tabs-pill-probe" style="background-color: var(--tabs-pill-bg)"></div>
    <div id="sheet" class="bg-surface-sheet"></div>
    <div id="raised" class="bg-surface-raised"></div>
    <div id="sidebar-panel" style="background-color: rgb(var(--color-surface-panel))">
      <span id="sidebar-ts" class="text-tertiary">12:34</span>
    </div>
    <div id="task-bubble" class="user-message-bubble">
      <button id="reply-quote-mine" type="button" class="bg-white/15">
        <span id="reply-quote-author" class="font-medium opacity-90">Alice</span>
        <span id="reply-quote-text" class="opacity-80">Quoted message</span>
      </button>
      Task message
    </div>
    <div id="bot-bubble" class="user-message-bubble chat-bubble-mine">Bot message</div>
    <div id="attached-strip" class="composer-attached-strip"></div>
    <div id="dark-variant-ring" class="ring-1 ring-black/5 dark:ring-white/10"></div>
    <div id="skel" class="t-skel is-revealed">
      <div id="skel-pulse" class="t-skel-skeleton is-pulsing"><div id="skel-pulse-child"></div></div>
      <div id="skel-content" class="t-skel-content">Loaded</div>
    </div>
    <div id="turn-fold" class="t-turn-fold is-open"><div>Fold body</div></div>
    <div id="cell-flash" class="cell-flash"></div>
    <div id="tab-closing" class="t-tab-closing"></div>
    <div id="detail-sidebar" class="t-detail-sidebar-frame"></div>
    <section id="pane-active" data-workspace-split-pane="p1" data-split-multiple="true" data-pane-active="true">
      <div><div id="active-surface" class="workspace-content-surface"></div></div>
    </section>
    <section id="pane-inactive" data-workspace-split-pane="p2" data-split-multiple="true" data-pane-active="false">
      <div><div id="inactive-surface" class="workspace-content-surface"></div></div>
    </section>
  </body>
</html>`

async function withAuditPage(run) {
  const { indexCssPath } = findBuiltAssets()
  const cssText = fs.readFileSync(indexCssPath, 'utf8')
  const browser = await chromium.launch({
    executablePath: resolveChromiumExecutable(),
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  })

  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })

    await page.setContent(AUDIT_FIXTURE_HTML)
    await page.addStyleTag({ content: cssText })

    return await run(page)
  } finally {
    await browser.close()
  }
}

describe(
  'Tier 4 — Real Electron Cold-Boot & Chromium Computed-Style E2E',
  { concurrency: 1 },
  () => {
    test('Part A: Real built Electron cold-boot mounts Workspace optimistically before delayed /auth/me (F7–F10)', async (t) => {
      const { electronBin } = findBuiltAssets()
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mexerica-tier4-electron-'))
      let backend = null
      let cleanupDisplay = noopAsync
      let electronApp = null
      let electronProc = null

      try {
        const xdgConfig = path.join(tmpDir, 'xdg-config')
        const userData = path.join(xdgConfig, 'Mexerica')
        const signInDir = path.join(tmpDir, 'sign-in')
        const emptyRuntime = path.join(tmpDir, 'empty-runtime')

        fs.mkdirSync(userData, { recursive: true })
        fs.mkdirSync(signInDir, { recursive: true })
        fs.mkdirSync(emptyRuntime, { recursive: true })
        fs.writeFileSync(path.join(userData, 'theme.json'), JSON.stringify({ theme: 'light' }))
        fs.writeFileSync(path.join(userData, 'first-launch.json'), '{}')

        backend = await startMockBackend()
        const desktopYaml = [
          `api: ${backend.origin}`,
          'token: e2e-test-token-123',
          'user: Mexerica Tester',
          'username: mexerica-tester',
          'userInfo:',
          '  id: user-e2e-1',
          '  name: Mexerica Tester',
          '  email: tester@mexerica.test',
          '  username: mexerica-tester',
          '',
        ].join('\n')

        fs.writeFileSync(path.join(signInDir, 'desktop.yaml'), desktopYaml, { mode: 0o600 })

        const displayCtx = await ensureLinuxDisplay()
        const { display } = displayCtx

        cleanupDisplay = displayCtx.cleanup
        const t0 = performance.now()

        electronApp = await _electron.launch({
          executablePath: electronBin,
          args: ['--no-sandbox', '--disable-gpu', DESKTOP_DIR],
          env: {
            ...process.env,
            ...(display ? { DISPLAY: display } : {}),
            XDG_CONFIG_HOME: xdgConfig,
            XDG_DATA_HOME: path.join(tmpDir, 'xdg-data'),
            XDG_CACHE_HOME: path.join(tmpDir, 'xdg-cache'),
            NUPHOS_API_URL: backend.origin,
            NUPHOS_CLI_CONFIG: path.join(signInDir, 'cli.yaml'),
            NUPHOS_LOCAL_RUNTIME_DIR: emptyRuntime,
            POSTHOG_KEY: '',
          },
          timeout: 30_000,
        })
        electronProc = electronApp.process()

        const page = await electronApp.firstWindow({ timeout: 20_000 })
        const tFirstWindow = performance.now() - t0
        const pageErrors = []
        let crashed = false

        page.on('pageerror', (err) => pageErrors.push(String(err)))
        page.on('crash', () => {
          crashed = true
        })

        await page.waitForFunction(
          () => (globalThis.document.getElementById('root')?.childElementCount ?? 0) > 0,
          null,
          { timeout: 15_000 },
        )
        const tRootPopulated = performance.now() - t0

        await page.waitForFunction(
          () => globalThis.document.querySelector('[data-workspace-split-pane]') !== null,
          null,
          { timeout: 15_000 },
        )
        const tWorkspaceInteractive = performance.now() - t0

        const authDeadline = Date.now() + 5000

        while (backend.state.authMeRespondedAt === null && Date.now() < authDeadline) {
          await delay(50)
        }

        const authMeDoneMs =
          backend.state.authMeRespondedAt === null ? null : backend.state.authMeRespondedAt - t0
        const pageUrl = page.url()
        const htmlClass = await page.evaluate(() => globalThis.document.documentElement.className)

        t.diagnostic(
          JSON.stringify({
            timingsMs: {
              tFirstWindow: Math.round(tFirstWindow),
              tRootPopulated: Math.round(tRootPopulated),
              tWorkspaceInteractive: Math.round(tWorkspaceInteractive),
              authMeDoneMs: authMeDoneMs === null ? null : Math.round(authMeDoneMs),
            },
            pageUrl,
            htmlClass,
            pageErrors,
            seenPaths: backend.state.seenPaths,
          }),
        )

        assert.ok(pageUrl.startsWith('app://'), `Expected app:// URL, got ${pageUrl}`)
        assert.ok(
          htmlClass.split(/\s+/).includes('light'),
          `Expected html.light from persisted theme.json, got "${htmlClass}"`,
        )
        assert.deepEqual(pageErrors, [], `Renderer emitted pageerrors: ${pageErrors.join('; ')}`)
        assert.equal(crashed, false, 'Renderer page must not crash')
        assert.notEqual(
          authMeDoneMs,
          null,
          'Background GET /auth/me revalidation must still complete after optimistic mount',
        )
        assert.ok(
          tWorkspaceInteractive < authMeDoneMs,
          `Optimistic boot failed: Workspace interactive (${Math.round(tWorkspaceInteractive)}ms) waited for delayed /auth/me (${Math.round(authMeDoneMs)}ms)`,
        )
        assert.ok(
          tFirstWindow < 8000,
          `First window took ${Math.round(tFirstWindow)}ms (budget < 8000ms)`,
        )
        assert.ok(
          tWorkspaceInteractive < 8000,
          `Workspace interactive took ${Math.round(tWorkspaceInteractive)}ms (budget < 8000ms)`,
        )
      } finally {
        if (electronApp) {
          let closeTimer = null

          await Promise.race([
            electronApp.close(),
            new Promise((resolve) => {
              closeTimer = setTimeout(resolve, 5000)
            }),
          ]).catch(() => {})
          if (closeTimer) clearTimeout(closeTimer)
        }
        if (electronProc && electronProc.exitCode === null) {
          electronProc.kill('SIGKILL')
        }
        if (backend) {
          backend.server.closeAllConnections?.()
          await new Promise((resolve) => backend.server.close(resolve))
        }
        await cleanupDisplay()
        fs.rmSync(tmpDir, { recursive: true, force: true })
      }
    })

    describe(
      'Part B: Real Chromium Built CSS Computed-Style & WCAG Audit',
      { concurrency: 1 },
      () => {
        test('B1: Cream light theme (html.light) unified Espresso bubbles, elevation, tokens, warm shadows, cascade & split ring', async () => {
          await withAuditPage(async (page) => {
            const data = await page.evaluate(() => {
              const doc = globalThis.document
              const root = globalThis.getComputedStyle(doc.documentElement)
              const cs = (id) => globalThis.getComputedStyle(doc.getElementById(id))

              return {
                tabsDur: root.getPropertyValue('--tabs-dur').trim(),
                dropdownOpenDur: root.getPropertyValue('--dropdown-open-dur').trim(),
                surfaceMuted: root.getPropertyValue('--color-surface-muted').trim(),
                surfaceHover: root.getPropertyValue('--color-surface-hover').trim(),
                surfaceShadow: cs('surface-shadow-probe').boxShadow,
                sheetShadow: cs('sheet-shadow-probe').boxShadow,
                sheetBg: cs('sheet').backgroundColor,
                raisedBg: cs('raised').backgroundColor,
                panelBg: cs('sidebar-panel').backgroundColor,
                sidebarTsColor: cs('sidebar-ts').color,
                taskBubbleBg: cs('task-bubble').backgroundColor,
                taskBubbleColor: cs('task-bubble').color,
                replyQuoteBg: cs('reply-quote-mine').backgroundColor,
                replyQuoteTextColor: cs('reply-quote-text').color,
                replyQuoteTextOpacity: cs('reply-quote-text').opacity,
                botBubbleBg: cs('bot-bubble').backgroundColor,
                botBubbleColor: cs('bot-bubble').color,
                attachedStripBg: cs('attached-strip').backgroundColor,
                darkVariantShadow: cs('dark-variant-ring').boxShadow,
                turnFoldFilter: cs('turn-fold').filter,
                skelContentFilter: cs('skel-content').filter,
                inactiveOpacity: cs('pane-inactive').opacity,
                activeShadow: cs('active-surface').boxShadow,
                inactiveShadow: cs('inactive-surface').boxShadow,
              }
            })

            assert.equal(
              data.taskBubbleBg,
              'rgb(59, 40, 30)',
              `Cream .user-message-bubble must be Espresso Roast #3B281E, got ${data.taskBubbleBg}`,
            )
            assert.equal(
              data.botBubbleBg,
              data.taskBubbleBg,
              `Cream .chat-bubble-mine (${data.botBubbleBg}) must unify with .user-message-bubble (${data.taskBubbleBg})`,
            )
            assert.equal(
              data.taskBubbleColor,
              'rgb(255, 248, 238)',
              `Cream user bubble text must be #FFF8EE, got ${data.taskBubbleColor}`,
            )
            assert.equal(data.botBubbleColor, 'rgb(255, 248, 238)')

            const bubbleRgb = parseRgb(data.taskBubbleBg)
            const textRgb = parseRgb(data.taskBubbleColor)
            const sheetRgb = parseRgb(data.sheetBg)

            assert.ok(
              wcagContrast(textRgb, bubbleRgb) >= 7.0,
              'Cream user bubble text contrast must pass WCAG AAA (>= 7.0)',
            )
            assert.ok(
              wcagContrast(bubbleRgb, sheetRgb) >= 7.0,
              'Cream user bubble vs sheet contrast must pass WCAG AAA (>= 7.0)',
            )

            const replyQuoteEffectiveBg = compositeOver(parseRgb(data.replyQuoteBg), bubbleRgb)
            const replyTextRaw = parseRgb(data.replyQuoteTextColor)
            const replyTextOpacity = Number.parseFloat(data.replyQuoteTextOpacity)
            const replyQuoteEffectiveFg = compositeOver(
              { ...replyTextRaw, a: (replyTextRaw.a ?? 1) * replyTextOpacity },
              replyQuoteEffectiveBg,
            )
            const replyQuoteContrast = wcagContrast(replyQuoteEffectiveFg, replyQuoteEffectiveBg)

            assert.ok(
              replyQuoteContrast >= 4.5,
              `Cream ReplyQuote contrast inside .user-message-bubble ${replyQuoteContrast.toFixed(2)} < 4.5 WCAG AA`,
            )

            assert.ok(
              data.darkVariantShadow.includes('rgba(0, 0, 0, 0.05)'),
              `Cream light mode must keep ring-black/5 active on #dark-variant-ring, got "${data.darkVariantShadow}"`,
            )
            assert.ok(
              !data.darkVariantShadow.includes('rgba(255, 255, 255, 0.1)'),
              `Tailwind dark:ring-white/10 must stay INACTIVE in Cream light mode (html.light), got "${data.darkVariantShadow}"`,
            )

            assert.notEqual(
              data.raisedBg,
              data.sheetBg,
              `bg-surface-raised (${data.raisedBg}) must elevate above bg-surface-sheet (${data.sheetBg})`,
            )
            assert.ok(
              data.surfaceMuted.length > 0,
              '--color-surface-muted must be defined on :root',
            )
            assert.ok(
              data.surfaceHover.length > 0,
              '--color-surface-hover must be defined on :root',
            )

            assert.notEqual(
              data.attachedStripBg,
              'rgb(244, 244, 246)',
              'Cream .composer-attached-strip must purge cool gray rgb(244, 244, 246)',
            )
            assert.ok(
              !data.surfaceShadow.includes('16, 24, 40') &&
                !data.sheetShadow.includes('16, 24, 40'),
              `Light shadows must purge cool slate 16, 24, 40: surface="${data.surfaceShadow}", sheet="${data.sheetShadow}"`,
            )
            assert.ok(
              data.surfaceShadow.includes('42, 28, 20') && data.sheetShadow.includes('42, 28, 20'),
              'Light shadows must use warm Espresso 42, 28, 20',
            )

            const tsContrast = wcagContrast(
              compositeOver(parseRgb(data.sidebarTsColor), parseRgb(data.panelBg)),
              parseRgb(data.panelBg),
            )

            assert.ok(
              tsContrast >= 4.5,
              `Cream sidebar timestamp contrast ${tsContrast.toFixed(2)} < 4.5 WCAG AA`,
            )

            const tabsMs = parseCssDurationMs(data.tabsDur)
            const dropdownMs = parseCssDurationMs(data.dropdownOpenDur)

            assert.ok(
              tabsMs <= 150,
              `Calibrated --tabs-dur must be <= 150ms (target 120ms), got "${data.tabsDur}" (${tabsMs}ms)`,
            )
            assert.ok(
              dropdownMs <= 200,
              `Calibrated --dropdown-open-dur must be <= 200ms (target 180ms), got "${data.dropdownOpenDur}" (${dropdownMs}ms)`,
            )

            assert.equal(
              data.turnFoldFilter,
              'none',
              `.t-turn-fold.is-open must have filter: none at rest, got "${data.turnFoldFilter}"`,
            )
            assert.equal(
              data.skelContentFilter,
              'none',
              `.t-skel.is-revealed .t-skel-content must have filter: none at rest, got "${data.skelContentFilter}"`,
            )

            assert.equal(data.inactiveOpacity, '1', 'Inactive split pane must keep opacity: 1')
            assert.notEqual(
              data.activeShadow,
              data.inactiveShadow,
              'Active split pane surface must render distinct focus ring boxShadow',
            )
            assert.ok(
              data.activeShadow.includes('245, 138, 31'),
              `Active split pane focus ring must use brand Tangerine 245, 138, 31, got "${data.activeShadow}"`,
            )
          })
        })

        test('B2: Ardósia dark theme (html without .light) unified slate bubbles, dark: variant, dark tab tokens & split ring', async () => {
          await withAuditPage(async (page) => {
            const data = await page.evaluate(() => {
              const doc = globalThis.document

              doc.documentElement.classList.remove('light')
              const cs = (id) => globalThis.getComputedStyle(doc.getElementById(id))

              return {
                tabsPillBg: cs('tabs-pill-probe').backgroundColor,
                sheetBg: cs('sheet').backgroundColor,
                raisedBg: cs('raised').backgroundColor,
                panelBg: cs('sidebar-panel').backgroundColor,
                sidebarTsColor: cs('sidebar-ts').color,
                taskBubbleBg: cs('task-bubble').backgroundColor,
                taskBubbleColor: cs('task-bubble').color,
                replyQuoteBg: cs('reply-quote-mine').backgroundColor,
                replyQuoteTextColor: cs('reply-quote-text').color,
                replyQuoteTextOpacity: cs('reply-quote-text').opacity,
                botBubbleBg: cs('bot-bubble').backgroundColor,
                botBubbleColor: cs('bot-bubble').color,
                darkVariantShadow: cs('dark-variant-ring').boxShadow,
                inactiveOpacity: cs('pane-inactive').opacity,
                activeShadow: cs('active-surface').boxShadow,
                inactiveShadow: cs('inactive-surface').boxShadow,
              }
            })

            assert.equal(
              data.taskBubbleBg,
              'rgb(46, 52, 59)',
              `Ardósia .user-message-bubble must be #2E343B, got ${data.taskBubbleBg}`,
            )
            assert.equal(
              data.botBubbleBg,
              data.taskBubbleBg,
              `Ardósia .chat-bubble-mine (${data.botBubbleBg}) must unify with .user-message-bubble (${data.taskBubbleBg})`,
            )

            const bg = parseRgb(data.taskBubbleBg)
            const fg = parseRgb(data.taskBubbleColor)

            assert.ok(
              bg.b >= bg.r && bg.b >= bg.g,
              `Ardósia dark bubble must satisfy cool-slate b >= r && b >= g, got ${data.taskBubbleBg}`,
            )
            assert.equal(data.taskBubbleColor, 'rgb(243, 244, 246)')
            assert.equal(data.botBubbleColor, 'rgb(243, 244, 246)')
            assert.ok(
              wcagContrast(fg, bg) >= 7.0,
              'Ardósia dark user bubble text contrast must pass WCAG AAA (>= 7.0)',
            )

            const replyQuoteEffectiveBg = compositeOver(parseRgb(data.replyQuoteBg), bg)
            const replyTextRaw = parseRgb(data.replyQuoteTextColor)
            const replyTextOpacity = Number.parseFloat(data.replyQuoteTextOpacity)
            const replyQuoteEffectiveFg = compositeOver(
              { ...replyTextRaw, a: (replyTextRaw.a ?? 1) * replyTextOpacity },
              replyQuoteEffectiveBg,
            )
            const replyQuoteContrast = wcagContrast(replyQuoteEffectiveFg, replyQuoteEffectiveBg)

            assert.ok(
              replyQuoteContrast >= 4.5,
              `Ardósia dark ReplyQuote contrast inside .user-message-bubble ${replyQuoteContrast.toFixed(2)} < 4.5 WCAG AA`,
            )

            assert.notEqual(
              data.raisedBg,
              data.sheetBg,
              `Dark bg-surface-raised (${data.raisedBg}) must elevate above bg-surface-sheet (${data.sheetBg})`,
            )

            const tsContrast = wcagContrast(
              compositeOver(parseRgb(data.sidebarTsColor), parseRgb(data.panelBg)),
              parseRgb(data.panelBg),
            )

            assert.ok(
              tsContrast >= 4.5,
              `Ardósia sidebar timestamp contrast ${tsContrast.toFixed(2)} < 4.5 WCAG AA`,
            )

            assert.ok(
              data.darkVariantShadow.includes('rgba(255, 255, 255, 0.1)'),
              `Tailwind dark:ring-white/10 must activate on <html class=""> without .dark, got "${data.darkVariantShadow}"`,
            )

            assert.notEqual(
              data.tabsPillBg,
              'rgb(255, 255, 255)',
              `Dark --tabs-pill-bg must not leak light #ffffff/#fff, got "${data.tabsPillBg}"`,
            )

            assert.equal(data.inactiveOpacity, '1')
            assert.notEqual(data.activeShadow, data.inactiveShadow)
            assert.ok(
              data.activeShadow.includes('245, 138, 31'),
              `Dark active split pane focus ring must use brand Tangerine 245, 138, 31, got "${data.activeShadow}"`,
            )
          })
        })

        test('B3: prefers-reduced-motion: reduce emulation disables animations and transitions in real Chromium (F23)', async () => {
          await withAuditPage(async (page) => {
            await page.emulateMedia({ reducedMotion: 'reduce' })
            const data = await page.evaluate(() => {
              const doc = globalThis.document
              const cs = (id) => globalThis.getComputedStyle(doc.getElementById(id))

              return {
                matches: globalThis.window.matchMedia('(prefers-reduced-motion: reduce)').matches,
                cellFlashAnim: cs('cell-flash').animationName,
                tabClosingAnim: cs('tab-closing').animationName,
                skelPulseAnim: cs('skel-pulse-child').animationName,
                turnFoldTransDur: cs('turn-fold').transitionDuration,
                detailSidebarTransDur: cs('detail-sidebar').transitionDuration,
              }
            })

            assert.equal(data.matches, true)
            assert.equal(
              data.cellFlashAnim,
              'none',
              `.cell-flash must disable animation under reduced-motion, got "${data.cellFlashAnim}"`,
            )
            assert.equal(
              data.tabClosingAnim,
              'none',
              `.t-tab-closing must disable animation under reduced-motion, got "${data.tabClosingAnim}"`,
            )
            assert.equal(
              data.skelPulseAnim,
              'none',
              `.t-skel-skeleton.is-pulsing child must disable animation under reduced-motion, got "${data.skelPulseAnim}"`,
            )
            assert.equal(
              parseCssDurationMs(data.turnFoldTransDur),
              0,
              `.t-turn-fold must have 0s transitionDuration under reduced-motion, got "${data.turnFoldTransDur}"`,
            )
            assert.equal(
              parseCssDurationMs(data.detailSidebarTransDur),
              0,
              `.t-detail-sidebar-frame must have 0s transitionDuration under reduced-motion, got "${data.detailSidebarTransDur}"`,
            )
          })
        })
      },
    )
  },
)
