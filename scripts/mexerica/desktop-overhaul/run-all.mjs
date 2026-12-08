// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath } from 'node:url'

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..', '..')
const DESKTOP_NODE_MODULES = path.join(REPO_ROOT, 'apps', 'desktop', 'node_modules')

const TIERS = [
  {
    tier: 1,
    name: 'Tier 1 — Static Contracts & WCAG',
    file: 'scripts/mexerica/desktop-overhaul/tier1-contracts-wcag.test.mjs',
    cmd: process.execPath,
    args: ['--test', 'scripts/mexerica/desktop-overhaul/tier1-contracts-wcag.test.mjs'],
    extraEnv: {},
  },
  {
    tier: 2,
    name: 'Tier 2 — Bundle, Boot & Security Budgets',
    file: 'scripts/mexerica/desktop-overhaul/tier2-bundle-boot-perf.test.mjs',
    cmd: process.execPath,
    args: ['--test', 'scripts/mexerica/desktop-overhaul/tier2-bundle-boot-perf.test.mjs'],
    extraEnv: {},
  },
  {
    tier: 3,
    name: 'Tier 3 — UI Interactions & Streaming Stability',
    file: 'scripts/mexerica/desktop-overhaul/tier3-ui-interactions.test.tsx',
    cmd: 'bun',
    args: ['test', 'scripts/mexerica/desktop-overhaul/tier3-ui-interactions.test.tsx'],
    extraEnv: { NODE_PATH: DESKTOP_NODE_MODULES },
  },
  {
    tier: 4,
    name: 'Tier 4 — Real Electron & Chromium E2E',
    file: 'scripts/mexerica/desktop-overhaul/tier4-electron-e2e.test.mjs',
    cmd: process.execPath,
    args: ['--test', 'scripts/mexerica/desktop-overhaul/tier4-electron-e2e.test.mjs'],
    extraEnv: {},
  },
  {
    tier: 5,
    name: 'Tier 5 — Adversarial Hardening Regressions',
    file: 'scripts/mexerica/desktop-overhaul/tier5-adversarial-hardening.test.mjs',
    cmd: process.execPath,
    args: ['--test', 'scripts/mexerica/desktop-overhaul/tier5-adversarial-hardening.test.mjs'],
    extraEnv: {},
  },
]

function parseCliArgs(argv) {
  let jsonMode = false
  let selectedTiers = [1, 2, 3, 4, 5]

  for (const arg of argv) {
    if (arg === '--json') {
      jsonMode = true
      continue
    }
    if (arg.startsWith('--tier=')) {
      const raw = arg.slice('--tier='.length)
      const tokens = raw.split(',').map((s) => s.trim())

      if (tokens.length === 0 || tokens.some((tok) => !/^[1-5]$/.test(tok))) {
        throw new Error(
          `Invalid --tier value "${raw}"; expected 1, 2, 3, 4, 5, or comma-separated list`,
        )
      }
      selectedTiers = [...new Set(tokens.map(Number))].sort((a, b) => a - b)
      continue
    }
    throw new Error(`Unknown argument: ${arg}. Supported flags: --tier=1[,2,3,4,5] --json`)
  }

  return { jsonMode, selectedTiers }
}

function runTier(spec, jsonMode) {
  const fullPath = path.join(REPO_ROOT, spec.file)
  const t0 = performance.now()

  if (!fs.existsSync(fullPath)) {
    return {
      tier: spec.tier,
      name: spec.name,
      status: 'FAIL',
      exitCode: 1,
      durationMs: 0,
      error: `Missing test file: ${spec.file}`,
    }
  }

  if (!jsonMode) {
    process.stdout.write(`\n=== ${spec.name} ===\n`)
  }

  const res = spawnSync(spec.cmd, spec.args, {
    cwd: REPO_ROOT,
    env: { ...process.env, ...spec.extraEnv },
    stdio: jsonMode ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: jsonMode ? 'utf8' : undefined,
  })

  if (jsonMode) {
    if (res.stdout) process.stderr.write(res.stdout)
    if (res.stderr) process.stderr.write(res.stderr)
  }

  const durationMs = Math.round(performance.now() - t0)
  const exitCode = res.status ?? 1
  const passed = exitCode === 0 && !res.error

  return {
    tier: spec.tier,
    name: spec.name,
    status: passed ? 'PASS' : 'FAIL',
    exitCode,
    durationMs,
    ...(res.error ? { error: String(res.error) } : {}),
  }
}

function printSummaryTable(results) {
  process.stdout.write('\n============================================================\n')
  process.stdout.write('Mexerica Desktop Overhaul E2E Summary\n')
  process.stdout.write('============================================================\n')

  for (const row of results) {
    const secs = `${(row.durationMs / 1000).toFixed(2)}s`.padStart(7)

    process.stdout.write(`[${row.status}] ${row.name.padEnd(48)} ${secs} (exit ${row.exitCode})\n`)
    if (row.error) process.stdout.write(`       error: ${row.error}\n`)
  }
  process.stdout.write('============================================================\n')
}

function main() {
  const { jsonMode, selectedTiers } = parseCliArgs(process.argv.slice(2))
  const toRun = TIERS.filter((t) => selectedTiers.includes(t.tier))
  const results = toRun.map((spec) => runTier(spec, jsonMode))
  const allPassed = results.every((r) => r.status === 'PASS')

  if (jsonMode) {
    process.stdout.write(`${JSON.stringify({ allPassed, results }, null, 2)}\n`)
  } else {
    printSummaryTable(results)
  }

  process.exit(allPassed ? 0 : 1)
}

try {
  main()
} catch (err) {
  process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`)
  process.exit(1)
}
