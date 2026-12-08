// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { extractTopLevelModuleSpecifiers, hasTopLevelAwait } from './helpers/imports.mjs'
import { skipQuoted, stripJsComments, walkFiles } from './helpers/parsers.mjs'

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..', '..')
const DESKTOP_DIR = path.join(REPO_ROOT, 'apps', 'desktop')
const DIST_ASSETS_DIR = path.join(DESKTOP_DIR, 'dist', 'assets')
const DIST_ELECTRON_DIR = path.join(DESKTOP_DIR, 'dist-electron')

const BASELINE_INDEX_JS_RAW = 11_451_531
const MAX_INDEX_JS_RAW = 2_800_000
const MIN_JS_REDUCTION_RATIO = 0.75
const MAX_INDEX_CSS_RAW = 220_000

const NON_EN_LOCALES = ['es', 'fr', 'id', 'ja', 'ko', 'pt-BR', 'th', 'zh-CN', 'zh-TW']
const FORBIDDEN_MAIN_EXTERNALS = [
  'undici',
  'electron-updater',
  'archiver',
  'tldts',
  'posthog-node',
  'node-pty',
  'electron-chrome-extensions',
  '@kubernetes/client-node',
]

function findLatestAsset(ext) {
  assert.ok(
    fs.existsSync(DIST_ASSETS_DIR),
    `Missing ${DIST_ASSETS_DIR} — run pnpm --dir apps/desktop build first`,
  )
  const matches = fs
    .readdirSync(DIST_ASSETS_DIR)
    .filter((name) => name.startsWith('index-') && name.endsWith(ext))
    .map((name) => {
      const full = path.join(DIST_ASSETS_DIR, name)

      return { name, full, stat: fs.statSync(full) }
    })
    .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)

  assert.ok(
    matches.length > 0,
    `No index-*${ext} found in ${DIST_ASSETS_DIR} — run pnpm --dir apps/desktop build first`,
  )

  return matches[0]
}

function readStartupAssetsFromIndexHtml() {
  const indexHtmlPath = path.join(DESKTOP_DIR, 'dist', 'index.html')

  assert.ok(
    fs.existsSync(indexHtmlPath),
    `Missing ${indexHtmlPath} — run pnpm --dir apps/desktop build first`,
  )
  const html = fs.readFileSync(indexHtmlPath, 'utf8')
  const distDir = path.join(DESKTOP_DIR, 'dist')
  const jsMap = new Map()
  const cssMap = new Map()

  const addAsset = (map, href) => {
    const clean = href.split(/[?#]/)[0]
    const full = path.resolve(distDir, clean)
    const name = path.basename(full)

    assert.ok(fs.existsSync(full), `Startup asset referenced in dist/index.html missing: ${full}`)
    if (!map.has(name)) map.set(name, { name, full, content: fs.readFileSync(full, 'utf8') })
  }

  for (const match of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
    if (match[1].split(/[?#]/)[0].endsWith('.js')) addAsset(jsMap, match[1])
  }
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0]
    const rel = tag.match(/\brel=["']([^"']+)["']/i)?.[1]?.toLowerCase()
    const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1]

    if (!href) continue
    const clean = href.split(/[?#]/)[0]

    if (rel === 'modulepreload' && clean.endsWith('.js')) addAsset(jsMap, href)
    else if (rel === 'stylesheet' && clean.endsWith('.css')) addAsset(cssMap, href)
  }

  const jsAssets = [...jsMap.values()]
  const cssAssets = [...cssMap.values()]

  assert.ok(jsAssets.length > 0, 'dist/index.html must reference at least one startup JS asset')
  assert.ok(cssAssets.length > 0, 'dist/index.html must reference at least one startup CSS asset')

  return { jsAssets, cssAssets }
}

function computeMedian(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)

  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function pickCleanLocaleSample(localePath) {
  const dict = JSON.parse(fs.readFileSync(localePath, 'utf8'))

  for (const [k, v] of Object.entries(dict)) {
    if (typeof v === 'string' && v.length >= 25 && v !== k && !/[\u00a0\n\r\\"]/.test(v)) {
      return v
    }
  }
  throw new Error(`No suitable clean sample string found in ${localePath}`)
}

function skipBalancedDelim(src, openIdx, openChar, closeChar) {
  let depth = 0
  let i = openIdx

  while (i < src.length) {
    const ch = src[i]

    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipQuoted(src, i)
      continue
    }
    if (ch === openChar) depth += 1
    else if (ch === closeChar) {
      depth -= 1
      if (depth === 0) return i + 1
    }
    i += 1
  }

  return src.length
}

function skipReturnTypeForBody(src, startIdx, isArrow) {
  let i = startIdx + 1
  let angleDepth = 0
  let parenDepth = 0
  let bracketDepth = 0
  let expectType = true

  while (i < src.length) {
    const ch = src[i]

    if (/\s/.test(ch)) {
      i += 1
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipQuoted(src, i)
      expectType = false
      continue
    }
    if (ch === '(') {
      parenDepth += 1
      expectType = true
      i += 1
      continue
    }
    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1)
      expectType = false
      i += 1
      continue
    }
    if (ch === '[') {
      bracketDepth += 1
      expectType = true
      i += 1
      continue
    }
    if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1)
      expectType = false
      i += 1
      continue
    }
    if (ch === '<') {
      angleDepth += 1
      expectType = true
      i += 1
      continue
    }
    if (ch === '>' && angleDepth > 0) {
      angleDepth -= 1
      expectType = false
      i += 1
      continue
    }
    if (ch === '{' && (angleDepth > 0 || parenDepth > 0 || bracketDepth > 0)) {
      i = skipBalancedDelim(src, i, '{', '}')
      continue
    }
    if (angleDepth > 0 || parenDepth > 0 || bracketDepth > 0) {
      expectType = false
      i += 1
      continue
    }
    if (ch === '=' && src[i + 1] === '>') {
      i += 2
      if (isArrow) {
        while (i < src.length && /\s/.test(src[i])) i += 1

        return src[i] === '{' ? i : -1
      }
      expectType = true
      continue
    }
    if (ch === '{') {
      if (!expectType) return i
      i = skipBalancedDelim(src, i, '{', '}')
      expectType = false
      continue
    }
    if (ch === '|' || ch === '&') {
      expectType = true
      i += 1
      continue
    }
    expectType = false
    i += 1
  }

  return -1
}

function findBodyBrace(src, startIdx) {
  let i = startIdx

  while (i < src.length && /\s/.test(src[i])) i += 1
  const declMatch = src.slice(i).match(/^(?:export\s+)?(?:const|let)\s+[A-Za-z_$][\w$]*/)

  if (declMatch) {
    i += declMatch[0].length
    let depth = 0

    while (i < src.length) {
      const ch = src[i]

      if (ch === "'" || ch === '"' || ch === '`') {
        i = skipQuoted(src, i)
        continue
      }
      if (ch === '(' || ch === '{' || ch === '[' || ch === '<') depth += 1
      else if (ch === ')' || ch === '}' || ch === ']' || ch === '>') depth = Math.max(0, depth - 1)
      else if (ch === '=' && src[i + 1] !== '>' && depth === 0) {
        i += 1
        break
      }
      i += 1
    }
    while (i < src.length && /\s/.test(src[i])) i += 1
  }

  const fnMatch = src
    .slice(i)
    .match(/^(?:export\s+)?(?:async\s+)?function\b(?:\s+[A-Za-z_$][\w$]*)?/)
  const isArrow = !fnMatch

  if (fnMatch) {
    i += fnMatch[0].length
  } else {
    const asyncMatch = src.slice(i).match(/^async\s+/)

    if (asyncMatch) i += asyncMatch[0].length
  }
  while (i < src.length && /\s/.test(src[i])) i += 1
  if (src[i] === '<') {
    i = skipBalancedDelim(src, i, '<', '>')
    while (i < src.length && /\s/.test(src[i])) i += 1
  }
  if (src[i] === '(') {
    i = skipBalancedDelim(src, i, '(', ')')
    while (i < src.length && /\s/.test(src[i])) i += 1
    if (!isArrow && src[i] === '{') return i
    if (isArrow && src[i] === '=' && src[i + 1] === '>') {
      i += 2
      while (i < src.length && /\s/.test(src[i])) i += 1

      return src[i] === '{' ? i : -1
    }
    if (src[i] === ':') return skipReturnTypeForBody(src, i, isArrow)

    return -1
  }
  if (isArrow) {
    const singleParam = src.slice(i).match(/^[A-Za-z_$][\w$]*\s*=>\s*/)

    if (singleParam) {
      i += singleParam[0].length

      return src[i] === '{' ? i : -1
    }
  }

  return src.indexOf('{', startIdx)
}

function extractBalancedBlock(src, startIdx) {
  const openIdx = findBodyBrace(src, startIdx)

  if (openIdx === -1 || src[openIdx] !== '{') return ''
  const endIdx = skipBalancedDelim(src, openIdx, '{', '}')

  return src.slice(openIdx + 1, endIdx - 1)
}

function findHelperBody(mainTs, fnName) {
  const fnRe = new RegExp(`(?:^|\\n)\\s*(?:export\\s+)?(?:async\\s+)?function\\s+${fnName}\\s*[<(]`)
  const fnMatch = mainTs.match(fnRe)

  if (fnMatch && fnMatch.index !== undefined) {
    return extractBalancedBlock(mainTs, fnMatch.index)
  }
  const varRe = new RegExp(`(?:^|\\n)\\s*(?:export\\s+)?(?:const|let)\\s+${fnName}\\b`)
  const varMatch = mainTs.match(varRe)

  if (varMatch && varMatch.index !== undefined) {
    return extractBalancedBlock(mainTs, varMatch.index)
  }

  return ''
}

function resolveWhenReadyBody(mainTs, whenReadyIdx) {
  const afterThen = mainTs.slice(whenReadyIdx)
  const thenMatch = afterThen.match(/^app\s*\.\s*whenReady\s*\(\s*\)\s*\.\s*then\s*\(/)

  if (!thenMatch) return extractBalancedBlock(mainTs, whenReadyIdx)
  const callbackStart = whenReadyIdx + thenMatch[0].length
  const callbackSlice = mainTs.slice(callbackStart)
  const directRef = callbackSlice.match(/^\s*(\w+)\s*\)/)
  const arrowRef = callbackSlice.match(
    /^\s*(?:async\s*)?\(\s*\)\s*=>\s*(?:void\s+|await\s+)?(\w+)\s*\(\s*\)\s*\)/,
  )
  const fnName = directRef?.[1] ?? arrowRef?.[1] ?? null

  if (fnName) {
    const body = findHelperBody(mainTs, fnName)

    if (body) return body
  }

  return extractBalancedBlock(mainTs, callbackStart)
}

function collectDelegatedText(mainTs, body) {
  let combined = body
  const seen = new Set()
  const queue = [body]

  while (queue.length > 0) {
    const segment = queue.shift()
    const callRe = /\b([a-zA-Z_$][\w$]*)\s*\(/g
    let m = callRe.exec(segment)

    while (m) {
      const fnName = m[1]

      if (!seen.has(fnName)) {
        seen.add(fnName)
        const helperBody = findHelperBody(mainTs, fnName)

        if (helperBody) {
          combined += `\n${helperBody}`
          queue.push(helperBody)
        }
      }
      m = callRe.exec(segment)
    }
  }

  return combined
}

describe('Tier 2 — Desktop Bundle, Boot & Security Performance Contracts', () => {
  test('T2-01: Renderer entry index-*.js (<= 2.8 MB, >= 75% reduction) and index-*.css (<= 220 KB) budgets (F1–F6)', () => {
    const jsAsset = findLatestAsset('.js')
    const cssAsset = findLatestAsset('.css')
    const jsReduction = (BASELINE_INDEX_JS_RAW - jsAsset.stat.size) / BASELINE_INDEX_JS_RAW

    assert.ok(
      jsAsset.stat.size <= MAX_INDEX_JS_RAW,
      `${jsAsset.name} is ${(jsAsset.stat.size / 1_000_000).toFixed(2)} MB (${jsAsset.stat.size} B), exceeds ${(MAX_INDEX_JS_RAW / 1_000_000).toFixed(2)} MB budget`,
    )
    assert.ok(
      jsReduction >= MIN_JS_REDUCTION_RATIO,
      `${jsAsset.name} reduction is ${(jsReduction * 100).toFixed(1)}% vs baseline ${BASELINE_INDEX_JS_RAW} B, requires >= 75.0%`,
    )
    assert.ok(
      cssAsset.stat.size <= MAX_INDEX_CSS_RAW,
      `${cssAsset.name} is ${(cssAsset.stat.size / 1000).toFixed(1)} KB (${cssAsset.stat.size} B), exceeds ${MAX_INDEX_CSS_RAW / 1000} KB budget`,
    )
  })

  test('T2-02: Zero verified heavy-library leaks across ALL startup JS and CSS chunks (F2–F6)', () => {
    const { jsAssets, cssAssets } = readStartupAssetsFromIndexHtml()

    const forbiddenJsMarkers = [
      ['@fortawesome/*', ['svg-inline--fa', 'fa-layers-counter']],
      ['posthog-js', ['$dead_click', '$rageclick', '$feature_flag_called']],
      ['@streamdown/math / katex', ['singleDollarTextMath', 'katex-mathml', 'KaTeX parse error']],
      ['@xterm/xterm', ['xterm-accessibility-tree']],
      ['@xyflow/react', ['react-flow__pane', 'react-flow__viewport', 'react-flow__renderer']],
      ['recharts', ['recharts-surface', 'recharts-wrapper', 'recharts-cartesian-grid']],
      ['react-grid-layout', ['react-resizable-hide', 'useCSSTransforms']],
      ['shiki (eager)', ['createJavaScriptRegexEngine', 'shiki-themes']],
      ['mermaid (eager)', ['mermaidAPI']],
    ]

    const jsLeaks = []

    for (const asset of jsAssets) {
      for (const [lib, markers] of forbiddenJsMarkers) {
        for (const marker of markers) {
          if (asset.content.includes(marker)) {
            jsLeaks.push(`${lib} marker "${marker}" found in startup chunk ${asset.name}`)
          }
        }
      }
    }

    const forbiddenCssMarkers = [
      ['@fortawesome/*', '.svg-inline--fa'],
      ['katex', '.katex-display'],
      ['@xterm/xterm', '.xterm-viewport'],
      ['@xyflow/react', '.react-flow__pane'],
    ]

    const cssLeaks = []

    for (const asset of cssAssets) {
      for (const [lib, marker] of forbiddenCssMarkers) {
        if (asset.content.includes(marker)) {
          cssLeaks.push(`${lib} selector "${marker}" found in startup CSS ${asset.name}`)
        }
      }
    }

    assert.deepEqual(jsLeaks, [], `Heavy libraries leaked into startup JS:\n${jsLeaks.join('\n')}`)
    assert.deepEqual(
      cssLeaks,
      [],
      `Heavy libraries leaked into startup CSS:\n${cssLeaks.join('\n')}`,
    )
  })

  test('T2-03: All 9 non-English i18n locales split out of ALL startup JS chunks into async chunks (F1)', () => {
    const i18nIndex = stripJsComments(
      fs.readFileSync(path.join(DESKTOP_DIR, 'src', 'i18n', 'index.ts'), 'utf8'),
    )

    const hasStaticLocaleImport = i18nIndex
      .split('\n')
      .some((line) => line.trimStart().startsWith('import ') && line.includes('./locales/'))

    assert.equal(
      hasStaticLocaleImport,
      false,
      'apps/desktop/src/i18n/index.ts must not statically import ./locales/*.json',
    )

    const { jsAssets: startupJsAssets } = readStartupAssetsFromIndexHtml()
    const startupJsNames = new Set(startupJsAssets.map((a) => a.name))
    const otherChunks = fs
      .readdirSync(DIST_ASSETS_DIR)
      .filter((name) => name.endsWith('.js') && !startupJsNames.has(name))
      .map((name) => ({
        name,
        content: fs.readFileSync(path.join(DIST_ASSETS_DIR, name), 'utf8'),
      }))

    const inStartup = []
    const missingAsyncChunk = []

    for (const loc of NON_EN_LOCALES) {
      const localeFile = path.join(DESKTOP_DIR, 'src', 'i18n', 'locales', `${loc}.json`)
      const sample = pickCleanLocaleSample(localeFile)

      for (const asset of startupJsAssets) {
        if (asset.content.includes(sample)) {
          inStartup.push(`${loc} in ${asset.name} (sample "${sample.slice(0, 32)}...")`)
        }
      }
      const hasChunk = otherChunks.some(
        (chunk) => chunk.name.startsWith(`${loc}-`) || chunk.content.includes(sample),
      )

      if (!hasChunk) {
        missingAsyncChunk.push(loc)
      }
    }

    assert.deepEqual(
      inStartup,
      [],
      `Non-English locale catalogs still bundled in startup JS chunks:\n${inStartup.join('\n')}`,
    )
    assert.deepEqual(
      missingAsyncChunk,
      [],
      `Non-English locales missing separate async chunks in dist/assets/: ${missingAsyncChunk.join(', ')}`,
    )
  })

  test('T2-04: Main process static import graph has zero eager heavy externals and zero inlined tldts-core (F7)', () => {
    const mainJsPath = path.join(DIST_ELECTRON_DIR, 'main.js')

    assert.ok(
      fs.existsSync(mainJsPath),
      `Missing ${mainJsPath} — run pnpm --dir apps/desktop build first`,
    )

    const visited = new Set()
    const queue = [mainJsPath]
    const eagerHits = []
    const tldtsInlineHits = []

    while (queue.length > 0) {
      const current = queue.shift()

      if (visited.has(current) || !fs.existsSync(current)) continue
      visited.add(current)

      const src = fs.readFileSync(current, 'utf8')
      const rel = path.relative(DESKTOP_DIR, current)

      if (/tldts-core/i.test(src)) {
        tldtsInlineHits.push(rel)
      }

      const specifiers = extractTopLevelModuleSpecifiers(src)

      for (const spec of specifiers) {
        if (spec.startsWith('./') || spec.startsWith('../')) {
          const target = path.resolve(path.dirname(current), spec)

          queue.push(/\.[cm]?js$/.test(target) ? target : `${target}.js`)
          continue
        }
        const matchesForbidden = FORBIDDEN_MAIN_EXTERNALS.some(
          (pkg) => spec === pkg || spec.startsWith(`${pkg}/`),
        )

        if (matchesForbidden) {
          eagerHits.push(`${rel} -> "${spec}"`)
        }
      }
    }

    assert.deepEqual(
      eagerHits,
      [],
      `Main process eagerly imports/requires heavy externals at startup:\n${eagerHits.join('\n')}`,
    )
    assert.deepEqual(
      tldtsInlineHits,
      [],
      `Main process still inlines tldts-core into eager bundle(s): ${tldtsInlineHits.join(', ')}`,
    )
  })

  test('T2-05: electron/main.ts preserves app-paths first import and reorders whenReady() around restoreWindows() (F8)', () => {
    const mainTs = stripJsComments(
      fs.readFileSync(path.join(DESKTOP_DIR, 'electron', 'main.ts'), 'utf8'),
    )
    const firstImportLine = mainTs
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.startsWith('import '))
    const firstImport = firstImportLine?.match(/from\s+['"]([^'"]+)['"]/)

    assert.ok(firstImport, 'electron/main.ts must start with an import statement')
    assert.equal(
      firstImport[1],
      './main/app-paths',
      `First import in electron/main.ts must be "./main/app-paths", got "${firstImport[1]}"`,
    )

    const whenReadyIdx = mainTs.search(/app\s*\.\s*whenReady\s*\(\s*\)\s*\.\s*then\s*\(/)

    assert.notEqual(whenReadyIdx, -1, 'electron/main.ts must call app.whenReady().then(...)')
    const whenReadyBody = resolveWhenReadyBody(mainTs, whenReadyIdx)
    const restoreIdx = whenReadyBody.indexOf('restoreWindows(')
    const routeFetchIdx = whenReadyBody.indexOf('routeFetchThroughChromium(')
    const registerProtoIdx = whenReadyBody.indexOf('registerAppProtocolHandler(')

    assert.notEqual(restoreIdx, -1, 'whenReady() must call restoreWindows()')
    assert.ok(
      routeFetchIdx !== -1 && routeFetchIdx < restoreIdx,
      'routeFetchThroughChromium() must run before restoreWindows()',
    )
    assert.ok(
      registerProtoIdx !== -1 && registerProtoIdx < restoreIdx,
      'registerAppProtocolHandler() must run before restoreWindows()',
    )

    const beforeRestore = whenReadyBody.slice(0, restoreIdx)
    const deferredFns = [
      'resolveShellEnv(',
      'installTray(',
      'initAutoUpdaterEvents(',
      'startUpdatePolling(',
      'initBrowserExtensions(',
      'installApplicationMenu(',
    ]
    const prematureCalls = deferredFns.filter((fn) => beforeRestore.includes(fn))

    assert.deepEqual(
      prematureCalls,
      [],
      `Heavy work still runs before restoreWindows() in app.whenReady(): ${prematureCalls.join(', ')}`,
    )

    if (beforeRestore.includes('initBrowserSessions(')) {
      const browserSessionsTs = stripJsComments(
        fs.readFileSync(path.join(DESKTOP_DIR, 'electron', 'main', 'browser-sessions.ts'), 'utf8'),
      )
      const fnIdx = browserSessionsTs.search(/\bfunction\s+initBrowserSessions\s*\(/)
      const fnBody =
        fnIdx === -1 ? browserSessionsTs : extractBalancedBlock(browserSessionsTs, fnIdx)

      assert.ok(
        !fnBody.includes('initBrowserExtensions('),
        'initBrowserSessions() called before restoreWindows() must not eagerly invoke initBrowserExtensions()',
      )
    }

    const fullReadyScope = collectDelegatedText(mainTs, whenReadyBody)
    const installCallIdx = fullReadyScope.search(/\binstallApplicationMenu\s*\(\s*\)/)
    const localeChangeIdx = fullReadyScope.search(/\bonMainLocaleChange\s*\(/)
    const initLocaleIdx = fullReadyScope.search(/\binitMainLocale\s*\(/)
    const doubleMenuBug =
      installCallIdx !== -1 &&
      initLocaleIdx !== -1 &&
      (installCallIdx < initLocaleIdx ||
        (localeChangeIdx !== -1 && localeChangeIdx < initLocaleIdx))

    assert.equal(
      doubleMenuBug,
      false,
      'electron/main.ts must not invoke installApplicationMenu() or register onMainLocaleChange() before initMainLocale() alongside an unconditional installApplicationMenu() call',
    )
  })

  test('T2-06a: app:// protocol static zero-copy net.fetch streaming contract (F9)', () => {
    const appProtoPath = path.join(DESKTOP_DIR, 'electron', 'main', 'app-protocol.ts')
    const src = stripJsComments(fs.readFileSync(appProtoPath, 'utf8'))

    assert.ok(src.includes('net.fetch('), 'app-protocol.ts must stream files via net.fetch(...)')
    assert.ok(
      src.includes('pathToFileURL('),
      'app-protocol.ts must convert resolved path via pathToFileURL(...)',
    )
    assert.ok(
      !/\bfs\.readFile\b|\breadFile\s*\(/.test(src),
      'app-protocol.ts must not buffer renderer files in memory with fs.readFile',
    )
    assert.ok(
      src.includes('decodeURIComponent'),
      'app-protocol.ts must decode URL-encoded paths via decodeURIComponent',
    )
    assert.ok(
      /(?:\bpath\.)?sep\b|(?:\bpath\.)?relative\s*\(/.test(src),
      'app-protocol.ts must enforce strict distRoot directory boundary (path.sep or path.relative)',
    )
  })

  test('T2-06b: app:// protocol behavioral path-traversal and prefix-sibling boundary security (F9)', () => {
    const mainDir = path.join(DESKTOP_DIR, 'electron', 'main')
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mexerica-app-proto-'))

    try {
      const distElectron = path.join(tmpDir, 'dist-electron')
      const distDir = path.join(tmpDir, 'dist')
      const distAssetsDir = path.join(distDir, 'assets')
      const distEvilDir = path.join(tmpDir, 'dist-evil')

      fs.mkdirSync(distElectron, { recursive: true })
      fs.mkdirSync(distAssetsDir, { recursive: true })
      fs.mkdirSync(distEvilDir, { recursive: true })
      fs.copyFileSync(
        path.join(mainDir, 'app-protocol.ts'),
        path.join(distElectron, 'app-protocol.ts'),
      )
      fs.writeFileSync(
        path.join(distElectron, 'env.ts'),
        `export * from ${JSON.stringify(path.join(mainDir, 'env.ts'))}\n`,
      )
      fs.writeFileSync(
        path.join(distDir, 'index.html'),
        '<!doctype html><html><body>ok</body></html>',
      )
      fs.writeFileSync(path.join(distEvilDir, 'secret.txt'), 'SECRET_OUTSIDE_DIST')
      fs.writeFileSync(path.join(tmpDir, 'package.json'), '{"name":"outside-dist"}')
      fs.symlinkSync(path.join(distEvilDir, 'secret.txt'), path.join(distDir, 'escape-link.txt'))

      const tempAppProtoPath = path.join(distElectron, 'app-protocol.ts')
      const probeCode = `
        import { mock } from 'bun:test'
        let handler = null
        const fetchedUrls = []
        mock.module('electron', () => ({
          protocol: {
            registerSchemesAsPrivileged() {},
            handle(scheme, fn) {
              if (scheme === 'app') handler = fn
            },
          },
          net: {
            async fetch(url) {
              fetchedUrls.push(String(url))
              return new Response('ok:' + String(url), { status: 200 })
            },
          },
        }))
        const mod = await import(${JSON.stringify(tempAppProtoPath)})
        mod.registerAppProtocolHandler()
        if (typeof handler !== 'function') {
          throw new Error('registerAppProtocolHandler did not register app:// handler')
        }
        const cases = [
          'app://-/index.html',
          'app://./',
          'app://./index.html?v=1#hash',
          'app://-/%2e%2e%2fpackage.json',
          'app://-/%2e%2e%2f%2e%2e%2fetc/passwd',
          'app://-/%2e%2e%2fdist-evil/secret.txt',
          'app://-/%2e%2e%5cpackage.json',
          'app://-/index.html%00.js',
          'app://-/%252e%252e%252fpackage.json',
          'app://-/escape-link.txt',
          'app://-/assets',
          'https://evil.com/index.html',
          'app://-/%E0%A4%A',
        ]
        const results = []
        for (const url of cases) {
          const before = fetchedUrls.length
          const res = await handler({ url })
          results.push({
            url,
            status: res.status,
            fetched: fetchedUrls.slice(before),
          })
        }
        process.stdout.write(JSON.stringify(results))
      `

      const run = spawnSync('bun', ['-e', probeCode], {
        cwd: REPO_ROOT,
        env: { ...process.env, VITE_DEV_SERVER_URL: '' },
        encoding: 'utf8',
        timeout: 15_000,
      })

      assert.equal(
        run.status,
        0,
        `app-protocol behavioral probe crashed (exit ${String(run.status)}):\n${run.stderr}`,
      )

      const results = JSON.parse(run.stdout)
      const byUrl = new Map(results.map((r) => [r.url, r]))

      for (const validUrl of ['app://-/index.html', 'app://./', 'app://./index.html?v=1#hash']) {
        const okCase = byUrl.get(validUrl)

        assert.equal(okCase.status, 200, `${validUrl} must return 200`)
        assert.equal(okCase.fetched.length, 1, `${validUrl} must stream via net.fetch`)
        assert.match(
          okCase.fetched[0],
          /^file:\/\/\/.*\/dist\/index\.html$/,
          `Expected file:///.../dist/index.html for ${validUrl}, got ${okCase.fetched[0]}`,
        )
      }

      for (const forbiddenUrl of [
        'app://-/%2e%2e%2fpackage.json',
        'app://-/%2e%2e%2f%2e%2e%2fetc/passwd',
        'app://-/%2e%2e%2fdist-evil/secret.txt',
        'app://-/%2e%2e%5cpackage.json',
        'app://-/index.html%00.js',
        'app://-/escape-link.txt',
      ]) {
        const res = byUrl.get(forbiddenUrl)

        assert.equal(
          res.status,
          403,
          `Forbidden URL ${forbiddenUrl} must return 403, got ${res.status}`,
        )
        assert.deepEqual(
          res.fetched,
          [],
          `Forbidden URL ${forbiddenUrl} must NEVER invoke net.fetch (got ${res.fetched.join(', ')})`,
        )
      }

      for (const notFoundUrl of ['app://-/assets', 'app://-/%252e%252e%252fpackage.json']) {
        const res = byUrl.get(notFoundUrl)

        assert.equal(
          res.status,
          404,
          `Directory/missing URL ${notFoundUrl} must return 404, got ${res.status}`,
        )
        assert.deepEqual(
          res.fetched,
          [],
          `Directory/missing URL ${notFoundUrl} must NEVER invoke net.fetch`,
        )
      }

      for (const badReqUrl of ['https://evil.com/index.html', 'app://-/%E0%A4%A']) {
        const res = byUrl.get(badReqUrl)

        assert.equal(
          res.status,
          400,
          `Invalid scheme/URI ${badReqUrl} must return 400, got ${res.status}`,
        )
        assert.deepEqual(
          res.fetched,
          [],
          `Invalid scheme/URI ${badReqUrl} must NEVER invoke net.fetch`,
        )
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  test('T2-07: Zero boot-path ipcRenderer.sendSync and zero top-level blocking await in main.tsx (F10)', () => {
    const preloadFiles = [
      path.join(DESKTOP_DIR, 'electron', 'preload.ts'),
      ...walkFiles(
        path.join(DESKTOP_DIR, 'electron', 'preload-parts'),
        (_, name) => name.endsWith('.ts') && !name.includes('.test.'),
      ),
    ]
    const sendSyncHits = []

    for (const file of preloadFiles) {
      if (!fs.existsSync(file)) continue
      const stripped = stripJsComments(fs.readFileSync(file, 'utf8'))

      if (/\bipcRenderer\.sendSync\s*\(/.test(stripped)) {
        sendSyncHits.push(path.relative(REPO_ROOT, file))
      }
    }

    assert.deepEqual(
      sendSyncHits,
      [],
      `Preload still calls synchronous ipcRenderer.sendSync(): ${sendSyncHits.join(', ')}`,
    )

    const mainTsx = stripJsComments(
      fs.readFileSync(path.join(DESKTOP_DIR, 'src', 'main.tsx'), 'utf8'),
    )
    const createRootIdx = mainTsx.indexOf('createRoot(')

    assert.notEqual(createRootIdx, -1, 'apps/desktop/src/main.tsx must call createRoot(...)')
    const beforeMount = mainTsx.slice(0, createRootIdx)

    assert.ok(
      !/await\s+window\.api\.claimFirstLaunchIntro/.test(mainTsx),
      'main.tsx must not block render with top-level await window.api.claimFirstLaunchIntro()',
    )
    assert.equal(
      hasTopLevelAwait(beforeMount),
      false,
      'main.tsx must not execute top-level blocking await statements before createRoot()',
    )
  })

  test('T2-08: Wave 2 reproducible benchmark report proves >= 40% loading improvement (F11)', () => {
    const candidatePaths = [
      process.env.DESKTOP_BENCH_REPORT,
      path.join(THIS_DIR, 'benchmark-report.json'),
    ].filter(Boolean)

    const reportPath = candidatePaths.find((p) => fs.existsSync(p))

    assert.ok(
      reportPath,
      `Missing Wave 2 reproducible benchmark report; checked: ${candidatePaths.join(', ')}`,
    )

    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'))

    assert.ok(
      typeof report.baselineCommit === 'string' && report.baselineCommit.startsWith('f83031f3'),
      `benchmark-report.json baselineCommit must reference f83031f3..., got ${String(report.baselineCommit)}`,
    )
    assert.ok(
      typeof report.runs === 'number' && report.runs >= 3,
      `benchmark-report.json must record runs >= 3, got ${String(report.runs)}`,
    )

    const baseMs = report.boot?.baselineMedianMs
    const optMs = report.boot?.optimizedMedianMs

    assert.ok(
      Number.isFinite(baseMs) && baseMs > 0 && Number.isFinite(optMs) && optMs > 0,
      `benchmark-report.json boot.baselineMedianMs (${String(baseMs)}) and optimizedMedianMs (${String(optMs)}) must be positive finite numbers`,
    )

    const computedImprovementPct = ((baseMs - optMs) / baseMs) * 100

    assert.ok(
      computedImprovementPct >= 40.0,
      `Measured loading improvement ${computedImprovementPct.toFixed(1)}% (${baseMs}ms -> ${optMs}ms) is below required >= 40.0%`,
    )

    if (report.boot?.baselineRunsMs !== undefined) {
      const runs = report.boot.baselineRunsMs

      assert.ok(
        Array.isArray(runs) && runs.length === report.runs && runs.every((n) => Number.isFinite(n)),
        `boot.baselineRunsMs must be an array of ${report.runs} finite numbers`,
      )
      const recomputed = computeMedian(runs)

      assert.ok(
        Math.abs(recomputed - baseMs) <= 0.15,
        `boot.baselineMedianMs (${baseMs}) disagrees with recomputed median (${recomputed}) of baselineRunsMs`,
      )
    }

    if (report.boot?.optimizedRunsMs !== undefined) {
      const runs = report.boot.optimizedRunsMs

      assert.ok(
        Array.isArray(runs) && runs.length === report.runs && runs.every((n) => Number.isFinite(n)),
        `boot.optimizedRunsMs must be an array of ${report.runs} finite numbers`,
      )
      const recomputed = computeMedian(runs)

      assert.ok(
        Math.abs(recomputed - optMs) <= 0.15,
        `boot.optimizedMedianMs (${optMs}) disagrees with recomputed median (${recomputed}) of optimizedRunsMs`,
      )
    }

    const baseJs = report.bundle?.baselineIndexJsBytes
    const optJs = report.bundle?.optimizedIndexJsBytes

    assert.ok(
      Number.isFinite(baseJs) && baseJs > 0 && Number.isFinite(optJs) && optJs > 0,
      'benchmark-report.json must include valid bundle.baselineIndexJsBytes and optimizedIndexJsBytes',
    )
    assert.ok(
      Math.abs(baseJs - BASELINE_INDEX_JS_RAW) / BASELINE_INDEX_JS_RAW <= 0.02,
      `Benchmark baselineIndexJsBytes (${baseJs}) must match baseline ${BASELINE_INDEX_JS_RAW} within 2%`,
    )
    assert.ok(
      optJs <= MAX_INDEX_JS_RAW,
      `Benchmark optimizedIndexJsBytes (${optJs}) exceeds ${MAX_INDEX_JS_RAW} budget`,
    )
    const bundleReductionPct = ((baseJs - optJs) / baseJs) * 100

    assert.ok(
      bundleReductionPct >= 75.0,
      `Benchmark bundle index-*.js reduction ${bundleReductionPct.toFixed(1)}% is below required >= 75.0%`,
    )

    if (report.bundle?.optimizedIndexCssBytes !== undefined) {
      const optCss = report.bundle.optimizedIndexCssBytes

      assert.ok(
        Number.isFinite(optCss) && optCss > 0 && optCss <= MAX_INDEX_CSS_RAW,
        `Benchmark optimizedIndexCssBytes (${String(optCss)}) exceeds ${MAX_INDEX_CSS_RAW} budget`,
      )
    }

    if (report.bundle?.optimizedEagerForbiddenExternals !== undefined) {
      assert.deepEqual(
        report.bundle.optimizedEagerForbiddenExternals,
        [],
        `Benchmark recorded eager forbidden externals: ${JSON.stringify(report.bundle.optimizedEagerForbiddenExternals)}`,
      )
    }

    if (!process.env.DESKTOP_BENCH_REPORT) {
      const diskJs = findLatestAsset('.js').stat.size
      const diskCss = findLatestAsset('.css').stat.size
      const diskMain = fs.statSync(path.join(DIST_ELECTRON_DIR, 'main.js')).size

      assert.equal(
        optJs,
        diskJs,
        `Canonical benchmark-report.json optimizedIndexJsBytes (${optJs}) is stale vs on-disk ${diskJs} — re-run benchmark-boot.mjs`,
      )
      assert.equal(
        report.bundle?.optimizedIndexCssBytes,
        diskCss,
        `Canonical benchmark-report.json optimizedIndexCssBytes (${String(report.bundle?.optimizedIndexCssBytes)}) is stale vs on-disk ${diskCss}`,
      )
      assert.equal(
        report.bundle?.optimizedMainJsBytes,
        diskMain,
        `Canonical benchmark-report.json optimizedMainJsBytes (${String(report.bundle?.optimizedMainJsBytes)}) is stale vs on-disk ${diskMain}`,
      )
    }
  })
})
