// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

import { _electron } from 'playwright'

import {
  ensureLinuxDisplay,
  measureBundleStats,
  median,
  round1,
  round2,
  seedIsolatedProfile,
  startBenchBackend,
} from './benchmark-boot-env.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '../../..')
const DESKTOP_DIR = path.join(REPO_ROOT, 'apps', 'desktop')
const ELECTRON_BIN = path.join(DESKTOP_DIR, 'node_modules', '.bin', 'electron')
const DEFAULT_BASELINE = 'f83031f34ae3f8790058d4a2391b45a9efeb7932'
const DEFAULT_OUT = path.join(HERE, 'benchmark-report.json')

function parseCliArgs(argv) {
  const opts = {
    runs: 5,
    authDelayMs: 600,
    baselineCommit: DEFAULT_BASELINE,
    outPath: DEFAULT_OUT,
  }

  for (const arg of argv) {
    if (arg.startsWith('--runs=')) opts.runs = Number.parseInt(arg.slice('--runs='.length), 10)
    else if (arg.startsWith('--auth-delay='))
      opts.authDelayMs = Number.parseInt(arg.slice('--auth-delay='.length), 10)
    else if (arg.startsWith('--baseline-commit='))
      opts.baselineCommit = arg.slice('--baseline-commit='.length)
    else if (arg.startsWith('--out='))
      opts.outPath = path.resolve(REPO_ROOT, arg.slice('--out='.length))
  }
  if (!Number.isInteger(opts.runs) || opts.runs < 3) throw new Error('--runs must be >= 3')
  if (!Number.isInteger(opts.authDelayMs) || opts.authDelayMs < 0)
    throw new Error('--auth-delay must be >= 0')

  return opts
}

const gitOutput = (args) => execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' }).trim()

function electronVersion() {
  const pkgPath = path.join(DESKTOP_DIR, 'node_modules', 'electron', 'package.json')

  return `v${String(JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version)}`
}

async function closeElectronApp(electronApp) {
  if (!electronApp) return
  let proc = null

  try {
    proc = electronApp.process()
  } catch {
    // Process handle unavailable.
  }
  let timer = null

  try {
    await Promise.race([
      electronApp.close(),
      new Promise((resolve) => {
        timer = setTimeout(resolve, 5000)
      }),
    ])
  } catch {
    // Fall through to SIGKILL if still running.
  } finally {
    if (timer) clearTimeout(timer)
    if (proc && proc.exitCode === null) proc.kill('SIGKILL')
  }
}

async function measureColdBoot(targetDesktopDir, ctx) {
  const runDir = fs.mkdtempSync(path.join(ctx.tmpRoot, `${ctx.label}-`))
  let electronApp = null

  try {
    const env = {
      ...process.env,
      ...seedIsolatedProfile(runDir, ctx.apiOrigin),
      ...(ctx.display ? { DISPLAY: ctx.display } : {}),
    }
    const t0 = performance.now()

    electronApp = await _electron.launch({
      executablePath: ELECTRON_BIN,
      args: ['--no-sandbox', '--disable-gpu', targetDesktopDir],
      env,
      timeout: 30_000,
    })
    const page = await electronApp.firstWindow({ timeout: 25_000 })
    const firstWindowMs = performance.now() - t0

    await page.waitForFunction(
      () => (globalThis.document.getElementById('root')?.childElementCount ?? 0) > 0,
      null,
      { timeout: 20_000 },
    )
    const rootPopulatedMs = performance.now() - t0

    await page.waitForFunction(
      () => globalThis.document.querySelector('[data-workspace-split-pane]') !== null,
      null,
      { timeout: 20_000 },
    )
    const workspaceInteractiveMs = performance.now() - t0

    return {
      firstWindowMs: round1(firstWindowMs),
      rootPopulatedMs: round1(rootPopulatedMs),
      workspaceInteractiveMs: round1(workspaceInteractiveMs),
    }
  } finally {
    await closeElectronApp(electronApp)
    fs.rmSync(runDir, { recursive: true, force: true })
  }
}

function buildBaselineWorktree(tmpRoot, baselineCommit) {
  const baselineWt = path.join(tmpRoot, 'baseline-wt')
  const baselineDesktop = path.join(baselineWt, 'apps', 'desktop')
  const rootModulesLink = path.join(baselineWt, 'node_modules')
  const desktopModulesLink = path.join(baselineDesktop, 'node_modules')
  const wtInfo = { baselineWt, baselineDesktop, symlinks: [desktopModulesLink, rootModulesLink] }

  execFileSync('git', ['worktree', 'add', '--detach', baselineWt, baselineCommit], {
    cwd: REPO_ROOT,
    stdio: 'pipe',
  })
  try {
    fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), rootModulesLink, 'dir')
    fs.symlinkSync(path.join(DESKTOP_DIR, 'node_modules'), desktopModulesLink, 'dir')
    execFileSync(path.join(DESKTOP_DIR, 'node_modules', '.bin', 'vite'), ['build'], {
      cwd: baselineDesktop,
      env: { ...process.env, POSTHOG_KEY: '' },
      stdio: 'pipe',
    })
  } catch (err) {
    cleanupBaselineWorktree(wtInfo, tmpRoot)
    throw err
  }

  return wtInfo
}

function cleanupBaselineWorktree(wtInfo, tmpRoot) {
  if (wtInfo) {
    for (const link of wtInfo.symlinks) fs.rmSync(link, { force: true })
    try {
      execFileSync('git', ['worktree', 'remove', '--force', wtInfo.baselineWt], {
        cwd: REPO_ROOT,
        stdio: 'pipe',
      })
    } catch {
      // Fall through to prune and tmpRoot removal.
    }
    try {
      execFileSync('git', ['worktree', 'prune'], { cwd: REPO_ROOT, stdio: 'pipe' })
    } catch {
      // Best-effort prune.
    }
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true })
}

async function writeFormattedReport(outPath, report) {
  const prettier = await import('prettier')
  const cfg = await prettier.resolveConfig(outPath)
  const formatted = await prettier.format(JSON.stringify(report, null, 2), {
    ...cfg,
    filepath: outPath,
  })

  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, formatted, 'utf8')
}

const pct = (a, b) => round2(((a - b) / a) * 100)

function buildReport(opts, base, opt, bootSamples) {
  const baseMs = median(bootSamples.baseline.map((s) => s.workspaceInteractiveMs))
  const optMs = median(bootSamples.optimized.map((s) => s.workspaceInteractiveMs))

  return {
    baselineCommit: opts.baselineCommit,
    optimizedCommit: gitOutput(['rev-parse', 'HEAD']),
    generatedAt: new Date().toISOString(),
    runs: opts.runs,
    environment: {
      node: process.version,
      electron: electronVersion(),
      platform: process.platform,
      arch: process.arch,
    },
    bundle: {
      baselineIndexJsBytes: base.indexJsBytes,
      optimizedIndexJsBytes: opt.indexJsBytes,
      indexJsReductionPct: pct(base.indexJsBytes, opt.indexJsBytes),
      baselineIndexJsGzipBytes: base.indexJsGzipBytes,
      optimizedIndexJsGzipBytes: opt.indexJsGzipBytes,
      baselineIndexCssBytes: base.indexCssBytes,
      optimizedIndexCssBytes: opt.indexCssBytes,
      indexCssReductionPct: pct(base.indexCssBytes, opt.indexCssBytes),
      baselineMainJsBytes: base.mainJsBytes,
      optimizedMainJsBytes: opt.mainJsBytes,
      baselineStartupJsChunkCount: base.startupJsChunkCount,
      optimizedStartupJsChunkCount: opt.startupJsChunkCount,
      baselineEagerForbiddenExternals: base.eagerForbiddenExternals,
      optimizedEagerForbiddenExternals: opt.eagerForbiddenExternals,
      baselineMainExternalsImportMs: base.eagerExternalsImportMs,
      optimizedMainExternalsImportMs: opt.eagerExternalsImportMs,
    },
    boot: {
      metric: 'processStartToWorkspaceInteractiveMs',
      authMeDelayMs: opts.authDelayMs,
      baselineMedianMs: baseMs,
      optimizedMedianMs: optMs,
      improvementPct: pct(baseMs, optMs),
      baselineRunsMs: bootSamples.baseline.map((s) => s.workspaceInteractiveMs),
      optimizedRunsMs: bootSamples.optimized.map((s) => s.workspaceInteractiveMs),
      baselineFirstWindowMedianMs: median(bootSamples.baseline.map((s) => s.firstWindowMs)),
      optimizedFirstWindowMedianMs: median(bootSamples.optimized.map((s) => s.firstWindowMs)),
      baselineRootPopulatedMedianMs: median(bootSamples.baseline.map((s) => s.rootPopulatedMs)),
      optimizedRootPopulatedMedianMs: median(bootSamples.optimized.map((s) => s.rootPopulatedMs)),
    },
  }
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2))

  if (!fs.existsSync(path.join(DESKTOP_DIR, 'dist-electron', 'main.js'))) {
    throw new Error('Optimized build missing. Run `pnpm --dir apps/desktop build` first.')
  }
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mexerica-bench-'))
  let wtInfo = null
  let displayCtx = null
  let backend = null

  try {
    console.log(`[bench] Building unmodified baseline ${opts.baselineCommit.slice(0, 8)}...`)
    wtInfo = buildBaselineWorktree(tmpRoot, opts.baselineCommit)
    const baselineBundle = measureBundleStats(wtInfo.baselineDesktop)
    const optimizedBundle = measureBundleStats(DESKTOP_DIR)

    displayCtx = await ensureLinuxDisplay()
    backend = await startBenchBackend(opts.authDelayMs)
    const bootSamples = { baseline: [], optimized: [] }

    for (let i = 0; i < opts.runs; i += 1) {
      const shared = { tmpRoot, apiOrigin: backend.origin, display: displayCtx.display }
      const baseSample = await measureColdBoot(wtInfo.baselineDesktop, {
        ...shared,
        label: `base-${String(i + 1)}`,
      })
      const optSample = await measureColdBoot(DESKTOP_DIR, {
        ...shared,
        label: `opt-${String(i + 1)}`,
      })

      bootSamples.baseline.push(baseSample)
      bootSamples.optimized.push(optSample)
      console.log(
        `[bench] run ${String(i + 1)}/${String(opts.runs)}: baseline=${String(baseSample.workspaceInteractiveMs)}ms optimized=${String(optSample.workspaceInteractiveMs)}ms`,
      )
    }

    const report = buildReport(opts, baselineBundle, optimizedBundle, bootSamples)

    await writeFormattedReport(opts.outPath, report)
    console.log(
      `[bench] Done! JS: -${String(report.bundle.indexJsReductionPct)}% | Boot TTI: ${String(report.boot.baselineMedianMs)}ms -> ${String(report.boot.optimizedMedianMs)}ms (-${String(report.boot.improvementPct)}%)`,
    )
    console.log(`[bench] Wrote ${path.relative(REPO_ROOT, opts.outPath)}`)
  } finally {
    if (backend) await backend.close()
    if (displayCtx) await displayCtx.cleanup()
    cleanupBaselineWorktree(wtInfo, tmpRoot)
  }
}

await main()
