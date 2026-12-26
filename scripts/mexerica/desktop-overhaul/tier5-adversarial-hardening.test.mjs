// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { validateDarkModeSelectors } from './helpers/css.mjs'
import { extractTopLevelModuleSpecifiers } from './helpers/imports.mjs'

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..', '..')
const DESKTOP_DIR = path.join(REPO_ROOT, 'apps', 'desktop')
const DESKTOP_NODE_MODULES = path.join(DESKTOP_DIR, 'node_modules')

function runBunProbe(code, extraEnv = {}) {
  const res = spawnSync('bun', ['-e', code], {
    cwd: DESKTOP_DIR,
    env: { ...process.env, NODE_PATH: DESKTOP_NODE_MODULES, ...extraEnv },
    encoding: 'utf8',
    timeout: 20_000,
  })

  assert.equal(
    res.status,
    0,
    `Bun probe failed (exit ${String(res.status)}):\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`,
  )

  return JSON.parse(res.stdout)
}

describe('Tier 5 — Adversarial Hardening Regressions (M5 Phase 2)', () => {
  test('T5-01 (F-01): Deferred initBrowserExtensions() attaches did-attach-webview to already-existing BrowserWindows', () => {
    const hostPath = path.join(DESKTOP_DIR, 'electron', 'main', 'browser-extensions', 'host.ts')
    const managePath = path.join(DESKTOP_DIR, 'electron', 'main', 'browser-extensions', 'manage.ts')
    const storePath = path.join(DESKTOP_DIR, 'electron', 'main', 'browser-extensions', 'store.ts')
    const nativeMsgPath = path.join(
      DESKTOP_DIR,
      'electron',
      'main',
      'browser-extensions',
      'native-messaging.ts',
    )

    const result = runBunProbe(`
      import { EventEmitter } from 'node:events'
      import { mock } from 'bun:test'

      const appEmitter = new EventEmitter()
      const browserSess = {
        extensions: new EventEmitter(),
        serviceWorkers: new EventEmitter(),
      }
      browserSess.extensions.getExtension = () => null

      const otherSess = { id: 'other' }
      const makeWc = (session = otherSess, hostWebContents = null) => {
        const wc = new EventEmitter()
        wc.session = session
        wc.hostWebContents = hostWebContents
        return wc
      }

      const initialWinWc = makeWc(otherSess, null)
      const initialWin = { id: 'win-initial', webContents: initialWinWc, isDestroyed: () => false }
      const secondWinWc = makeWc(otherSess, null)
      const secondWin = { id: 'win-second', webContents: secondWinWc, isDestroyed: () => false }
      const winByWc = new Map([
        [initialWinWc, initialWin],
        [secondWinWc, secondWin],
      ])
      const allWcs = [initialWinWc]
      const addTabCalls = []

      mock.module('electron', () => ({
        app: appEmitter,
        session: { defaultSession: otherSess },
        BrowserWindow: {
          fromWebContents: (wc) => winByWc.get(wc) ?? null,
        },
        webContents: {
          getAllWebContents: () => [...allWcs],
        },
      }))

      mock.module('electron-chrome-extensions', () => ({
        ElectronChromeExtensions: class {
          constructor() {
            this.ctx = {
              router: {
                handlers: new Map(),
                handle() {},
                addListener() {},
              },
            }
            this.api = {
              browserAction: {
                getState: () => ({ actions: [] }),
                activateClick() {},
                observers: new Set(),
              },
            }
          }
          addTab(guest, win) {
            addTabCalls.push({ guestId: guest.id, winId: win.id })
          }
        },
      }))

      mock.module(${JSON.stringify(storePath)}, () => ({
        extensionsRoot: () => 'browser-extensions',
      }))

      mock.module(${JSON.stringify(managePath)}, () => ({
        browserSession: () => browserSess,
        createExtensionManager: () => ({
          checkForUpdates: async () => {},
          loadInstalled: async () => {},
        }),
        confirm: async () => false,
        notifyChanged: () => {},
      }))

      mock.module(${JSON.stringify(nativeMsgPath)}, () => ({
        builtInHosts: () => [],
        manifestDirs: () => [],
        nativeMessaging: () => ({
          connectNative: () => {},
          disconnectNative: () => {},
          sendNativeMessage: () => {},
          closeAll: () => {},
        }),
      }))

      const { initBrowserExtensions } = await import(${JSON.stringify(hostPath)})
      // Exact Wave 2 F8 order: initialWin already exists BEFORE deferred initBrowserExtensions().
      await initBrowserExtensions()

      // Later user opens Dock browser tab inside initialWin.
      const dockGuest1 = Object.assign(makeWc(browserSess, initialWinWc), { id: 'dock-1' })
      const nonBrowserGuest = Object.assign(makeWc(otherSess, initialWinWc), { id: 'non-browser' })
      initialWinWc.emit('did-attach-webview', {}, dockGuest1)
      initialWinWc.emit('did-attach-webview', {}, nonBrowserGuest)

      // Also verify a window created AFTER initBrowserExtensions().
      allWcs.push(secondWinWc)
      appEmitter.emit('web-contents-created', {}, secondWinWc)
      const dockGuest2 = Object.assign(makeWc(browserSess, secondWinWc), { id: 'dock-2' })
      secondWinWc.emit('did-attach-webview', {}, dockGuest2)

      process.stdout.write(JSON.stringify({ addTabCalls }))
      process.exit(0)
    `)

    assert.deepEqual(
      result.addTabCalls,
      [
        { guestId: 'dock-1', winId: 'win-initial' },
        { guestId: 'dock-2', winId: 'win-second' },
      ],
      `Expected both pre-existing initialWin and post-init secondWin Dock webviews to call extensions.addTab, got ${JSON.stringify(result.addTabCalls)}`,
    )
  })

  test('T5-02 (F-02): i18n-electron preserves explicit setMainLocale("en") before deferred initMainLocale() and avoids in-flight double menu build', () => {
    const i18nElectronPath = path.join(DESKTOP_DIR, 'electron', 'main', 'i18n-electron.ts')
    const i18nPath = path.join(DESKTOP_DIR, 'electron', 'main', 'i18n.ts')
    const tmpDirA = fs.mkdtempSync(path.join(os.tmpdir(), 'mexerica-i18n-race-a-'))
    const tmpDirB = fs.mkdtempSync(path.join(os.tmpdir(), 'mexerica-i18n-race-b-'))

    try {
      fs.writeFileSync(path.join(tmpDirA, 'locale.json'), JSON.stringify({ locale: 'pt-BR' }))
      fs.writeFileSync(path.join(tmpDirB, 'locale.json'), JSON.stringify({ locale: 'pt-BR' }))

      // Case A: Renderer explicitly sets 'en' BEFORE deferred initMainLocale() runs.
      const resA = runBunProbe(`
        import fs from 'node:fs'
        import path from 'node:path'
        import { mock } from 'bun:test'

        const userData = ${JSON.stringify(tmpDirA)}
        mock.module('electron', () => ({
          app: {
            getPath: () => userData,
            getPreferredSystemLanguages: () => ['pt-BR'],
          },
        }))

        const { initMainLocale, setMainLocale } = await import(${JSON.stringify(i18nElectronPath)})
        const { t } = await import(${JSON.stringify(i18nPath)})

        await setMainLocale('en')
        const diskAfterSetEn = fs.readFileSync(path.join(userData, 'locale.json'), 'utf8')
        await initMainLocale()
        const diskAfterDeferredInit = fs.readFileSync(path.join(userData, 'locale.json'), 'utf8')
        const menuText = t('Settings')

        process.stdout.write(JSON.stringify({ diskAfterSetEn, diskAfterDeferredInit, menuText }))
      `)

      assert.equal(
        JSON.parse(resA.diskAfterSetEn).locale,
        'en',
        `setMainLocale('en') before initMainLocale() must persist 'en' to locale.json, got ${resA.diskAfterSetEn}`,
      )
      assert.equal(
        JSON.parse(resA.diskAfterDeferredInit).locale,
        'en',
        `Deferred initMainLocale() must not revert locale.json, got ${resA.diskAfterDeferredInit}`,
      )
      assert.equal(
        resA.menuText,
        'Settings',
        `Deferred initMainLocale() must preserve English menu text after explicit setMainLocale('en'), got "${resA.menuText}"`,
      )

      // Case B: Renderer calls setMainLocale('pt-BR') while deferred initMainLocale() runs concurrently.
      const resB = runBunProbe(`
        import { mock } from 'bun:test'

        const userData = ${JSON.stringify(tmpDirB)}
        mock.module('electron', () => ({
          app: {
            getPath: () => userData,
            getPreferredSystemLanguages: () => ['pt-BR'],
          },
        }))

        const { initMainLocale, onMainLocaleChange, setMainLocale } = await import(
          ${JSON.stringify(i18nElectronPath)}
        )
        const { t } = await import(${JSON.stringify(i18nPath)})

        const menuBuilds = []
        const installMenu = () => {
          menuBuilds.push(t('Settings'))
        }

        const setPromise = setMainLocale('pt-BR')
        const initPromise = initMainLocale()
        await initPromise
        installMenu()
        onMainLocaleChange(installMenu)
        await setPromise

        process.stdout.write(JSON.stringify({ menuBuilds }))
      `)

      assert.equal(
        resB.menuBuilds.length,
        1,
        `Concurrent setMainLocale('pt-BR') + initMainLocale() must build the menu exactly once, got ${JSON.stringify(resB.menuBuilds)}`,
      )
      assert.equal(
        resB.menuBuilds[0],
        'Configurações',
        `Single menu build must already be in pt-BR ("Configurações"), got "${resB.menuBuilds[0]}"`,
      )
    } finally {
      fs.rmSync(tmpDirA, { recursive: true, force: true })
      fs.rmSync(tmpDirB, { recursive: true, force: true })
    }
  })

  test('T5-03 (F-03): app-protocol.ts rejects symlink escapes (403), directories (404), and non-app schemes (400) with 0 net.fetch calls', () => {
    const appProtoPath = path.join(DESKTOP_DIR, 'electron', 'main', 'app-protocol.ts')
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mexerica-t5-proto-'))

    try {
      const distDir = path.join(tmpDir, 'dist')
      const assetsDir = path.join(distDir, 'assets')
      const evilDir = path.join(tmpDir, 'dist-evil')

      fs.mkdirSync(assetsDir, { recursive: true })
      fs.mkdirSync(evilDir, { recursive: true })
      fs.writeFileSync(path.join(distDir, 'index.html'), '<html>ok</html>')
      fs.writeFileSync(path.join(evilDir, 'secret.txt'), 'SECRET')
      fs.symlinkSync(path.join(evilDir, 'secret.txt'), path.join(distDir, 'escape-link.txt'))

      const res = runBunProbe(
        `
        import { mock } from 'bun:test'

        let handler = null
        const fetched = []
        mock.module('electron', () => ({
          protocol: {
            registerSchemesAsPrivileged() {},
            handle(scheme, fn) {
              if (scheme === 'app') handler = fn
            },
          },
          net: {
            async fetch(url) {
              fetched.push(String(url))
              return new Response('ok', { status: 200 })
            },
          },
        }))

        const mod = await import(${JSON.stringify(appProtoPath)})
        const distDir = ${JSON.stringify(distDir)}
        mod.registerAppProtocolHandler(distDir)

        const urls = [
          'app://-/index.html',
          'app://-/escape-link.txt',
          'app://-/assets',
          'https://evil.com/index.html',
          'file:///etc/passwd',
        ]
        const outcomes = {}
        for (const url of urls) {
          const before = fetched.length
          const resp = await handler({ url })
          const direct = await mod.resolveRealAppAssetPath(distDir, url)
          outcomes[url] = {
            status: resp.status,
            fetchedCount: fetched.length - before,
            directOk: direct.ok,
            directStatus: direct.ok ? 200 : direct.status,
          }
        }
        process.stdout.write(JSON.stringify(outcomes))
      `,
        { VITE_DEV_SERVER_URL: '' },
      )

      assert.equal(res['app://-/index.html'].status, 200)
      assert.equal(res['app://-/index.html'].fetchedCount, 1)
      assert.equal(res['app://-/escape-link.txt'].status, 403)
      assert.equal(res['app://-/escape-link.txt'].fetchedCount, 0)
      assert.equal(res['app://-/escape-link.txt'].directStatus, 403)
      assert.equal(res['app://-/assets'].status, 404)
      assert.equal(res['app://-/assets'].fetchedCount, 0)
      assert.equal(res['app://-/assets'].directStatus, 404)
      assert.equal(res['https://evil.com/index.html'].status, 400)
      assert.equal(res['https://evil.com/index.html'].fetchedCount, 0)
      assert.equal(res['file:///etc/passwd'].status, 400)
      assert.equal(res['file:///etc/passwd'].fetchedCount, 0)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  test('T5-04 (C2-03): AgentHomeAnimation honors useReducedMotion() on all title tokens and never rests at filter: blur(0px)', () => {
    const homeAnimPath = path.join(
      DESKTOP_DIR,
      'src',
      'components',
      'agent',
      'panel',
      'homeAnimation.tsx',
    )

    const res = runBunProbe(`
      import { mock } from 'bun:test'
      const { Window } = await import(${JSON.stringify(path.join(DESKTOP_NODE_MODULES, 'happy-dom', 'lib', 'index.js'))})
      const dom = new Window({ url: 'https://app.example.test/' })
      Object.assign(globalThis, {
        window: dom,
        document: dom.document,
        navigator: dom.navigator,
        HTMLElement: dom.HTMLElement,
        IS_REACT_ACT_ENVIRONMENT: true,
      })

      const React = await import(${JSON.stringify(path.join(DESKTOP_NODE_MODULES, 'react', 'index.js'))})
      const { createRoot } = await import(${JSON.stringify(path.join(DESKTOP_NODE_MODULES, 'react-dom', 'client.js'))})

      let reduced = false
      const captured = []
      const captureEl = (tag) => (props) => {
        captured.push({
          tag,
          initial: props.initial,
          animate: props.animate,
          transition: props.transition,
        })
        return React.createElement(tag, { className: props.className }, props.children)
      }

      mock.module('framer-motion', () => ({
        useReducedMotion: () => reduced,
        motion: {
          div: captureEl('div'),
          span: captureEl('span'),
        },
      }))

      const { AgentHomeAnimation } = await import(${JSON.stringify(homeAnimPath)})

      const renderCase = async (isReduced) => {
        reduced = isReduced
        captured.length = 0
        const host = document.createElement('div')
        document.body.appendChild(host)
        const root = createRoot(host)
        await React.act(async () => {
          root.render(React.createElement(AgentHomeAnimation, { title: 'Hello Mexerica world' }))
        })
        const snap = [...captured]
        await React.act(async () => {
          root.unmount()
        })
        host.remove()
        return snap
      }

      const reducedEls = await renderCase(true)
      const normalEls = await renderCase(false)
      await dom.happyDOM.close()
      process.stdout.write(JSON.stringify({ reducedEls, normalEls }))
    `)

    const reducedSpans = res.reducedEls.filter((el) => el.tag === 'span')
    const normalDivs = res.normalEls.filter((el) => el.tag === 'div')
    const normalSpans = res.normalEls.filter((el) => el.tag === 'span')

    assert.ok(reducedSpans.length >= 2, 'Expected title tokens to render under reduced motion')
    for (const span of reducedSpans) {
      assert.deepEqual(
        span.initial,
        { opacity: 0 },
        `Reduced-motion title span must not animate y/blur: ${JSON.stringify(span.initial)}`,
      )
      assert.deepEqual(
        span.animate,
        { opacity: 1 },
        `Reduced-motion title span must settle at { opacity: 1 }: ${JSON.stringify(span.animate)}`,
      )
      assert.equal(
        span.transition?.delay,
        undefined,
        `Reduced-motion title span must not apply staggered delay: ${JSON.stringify(span.transition)}`,
      )
    }

    assert.equal(normalDivs.length, 1)
    assert.equal(
      normalDivs[0].animate?.filter,
      'none',
      `SparkleIcon wrapper must rest at filter: "none", got ${JSON.stringify(normalDivs[0].animate)}`,
    )
    assert.ok(normalSpans.length >= 2, 'Expected title tokens to render under normal motion')
    for (const span of normalSpans) {
      assert.equal(
        span.animate?.filter,
        'none',
        `Title token must rest at filter: "none" (not blur(0px)), got ${JSON.stringify(span.animate)}`,
      )
    }
  })

  test('T5-05 (F-04 / F-07): Adversarial self-tests for top-level dynamic import detector and T1-03 darkMode selector validator', () => {
    // F-07: extractTopLevelModuleSpecifiers captures eager top-level dynamic imports, ignores lazy arrows.
    const eagerSpecs = extractTopLevelModuleSpecifiers(
      `const u = await import('undici'); import('posthog-node'); Promise.all([import('archiver')]);`,
    )

    assert.ok(eagerSpecs.includes('undici'), 'Must detect top-level await import("undici")')
    assert.ok(eagerSpecs.includes('posthog-node'), 'Must detect top-level import("posthog-node")')
    assert.ok(
      eagerSpecs.includes('archiver'),
      'Must detect top-level Promise.all([import("archiver")])',
    )

    const lazySpecs = extractTopLevelModuleSpecifiers(
      `const load = () => import('undici');
       const loadAsync = async () => await import('posthog-node');
       const wrapped = () => (import('archiver'));
       obj.import('node-pty');`,
    )

    assert.deepEqual(
      lazySpecs,
      [],
      `Must ignore lazy concise-arrow dynamic imports and property calls, got ${JSON.stringify(lazySpecs)}`,
    )

    // F-04: validateDarkModeSelectors rejects all 4 Challenger 1 comma-union bypass payloads and extra variants.
    const bypassPayloads = [
      ['&:not(.light), html:not(.light) &'],
      ['*:not(.light) &, html:not(.light) &'],
      ['body:not(.light) &, html:not(.light) &'],
      ['&:where(html:not(.light), *:not(.light), html:not(.light) *)'],
      ['&, html:not(.light) &'],
      ['&:where(html:not(.light), body, html:not(.light) *)'],
    ]

    for (const payload of bypassPayloads) {
      const check = validateDarkModeSelectors(payload)

      assert.equal(
        check.valid,
        false,
        `validateDarkModeSelectors MUST reject bypass payload ${JSON.stringify(payload)}`,
      )
    }

    assert.equal(
      validateDarkModeSelectors(['&:where(html:not(.light), html:not(.light) *)']).valid,
      true,
      'validateDarkModeSelectors must accept valid root-anchored :where(...) selector',
    )
    assert.equal(
      validateDarkModeSelectors(['&:where(html:not(.light))', 'html:not(.light) &']).valid,
      true,
      'validateDarkModeSelectors must accept valid root-anchored selector tuple',
    )
  })
})
