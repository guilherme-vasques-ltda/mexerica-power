// Run from a reviewed checkout in a disposable, loopback-only Linux environment.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { benchmark } from './benchmark.mjs'
import { rehearse } from './rehearse.mjs'
import { checkPair, completed, installation } from './upgrade-inputs.mjs'

const executable = realpathSync(process.execPath)

function run(cwd, args, env = process.env) {
  const child = spawnSync(executable, args, {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 240_000,
    maxBuffer: 8 * 1024 * 1024,
  })

  if (child.status !== 0) {
    // Keep diagnostics local. No transcripts or child output in the machine-readable report.
    process.stderr.write(child.stderr ?? '')
    process.stderr.write(child.stdout ?? '')
    throw new Error('An upgrade check failed')
  }
  const stat = (name) => {
    const match = new RegExp('^(?:ℹ|#) ' + name + ' (\\d+)$', 'mu').exec(child.stdout)
    assert.ok(match, 'Missing test result')
    return Number(match[1])
  }
  return completed({
    tests: stat('tests'),
    pass: stat('pass'),
    skipped: stat('skipped'),
    todo: stat('todo'),
    cancelled: stat('cancelled'),
    fail: stat('fail'),
  })
}

function contracts(suite) {
  const flags = [
    '--experimental-strip-types',
    '--experimental-test-module-mocks',
    '--test',
    '--test-concurrency=2',
  ]
  const desktop = run(suite, [
    ...flags,
    'electron/main/mexerica/engine/*.test.ts',
    'electron/mexerica/engine*.test.ts',
    'electron/main/mexerica/compatible-provider-bridge.test.ts',
    'electron/main/mexerica/provider-key-proof.test.ts',
    'local-runtime/engine-*.test.mjs',
  ])
  const external = run(path.resolve(suite, '../runtime'), [
    ...flags,
    'test/mexerica-opencode*.test.mjs',
    'test/opencode-login.test.mjs',
    'test/opencode-session.test.mjs',
  ])

  return { source: 'candidate', desktop, external }
}

function sessions(bundle, external) {
  const lab = mkdtempSync(path.join(tmpdir(), 'engine-matrix-'))
  try {
    const marker = path.join(lab, 'invoked')
    if (external !== 'absent') {
      const result = external === 'unavailable' ? 'exit 1' : 'echo ' + external
      for (const cli of ['pi', 'opencode'])
        writeFileSync(
          path.join(lab, cli),
          '#!/bin/sh\ntouch_marker="${0%/*}/invoked"\n: > "$touch_marker"\n' + result + '\n',
          { mode: 0o700 },
        )
    }
    const original = readFileSync(bundle.file)
    const counts = run(
      bundle.root,
      ['local-runtime/mexerica/engine/session.test.mjs', '--prepared', path.dirname(bundle.file)],
      {
        HOME: lab,
        PATH: lab,
        TMPDIR: lab,
        XDG_CONFIG_HOME: lab,
        XDG_CACHE_HOME: lab,
        XDG_DATA_HOME: lab,
      },
    )

    assert.equal(existsSync(marker), false, 'An external command was invoked')
    assert.ok(original.equals(readFileSync(bundle.file)), 'The engine changed during checks')
    assert.ok(counts.pass >= 8 && counts.skipped === 0)
    return { version: bundle.version, external, ...counts }
  } finally {
    rmSync(lab, { recursive: true, force: true })
  }
}

async function main() {
  const [oldRoot, newRoot] = process.argv.slice(2)
  assert.ok(process.platform === 'linux' && !process.versions.electron)
  assert.ok(oldRoot && newRoot && process.argv.length === 4, 'Pass both absolute Desktop roots')
  const before = await installation(oldRoot)
  const after = await installation(newRoot)
  checkPair(before, after)
  const checks = contracts(after.root)
  const matrix = []
  const artifacts = []
  for (const bundle of [before, after]) {
    const { version, sha256, noticesSha256, bytes } = bundle
    artifacts.push({ version, sha256, noticesSha256, bytes })
    for (const external of ['absent', '1.0.0', '2.0.0', 'unavailable']) {
      const row = sessions(bundle, external)
      matrix.push(row)
      console.error('Verified', version, sha256, 'external', external, 'passed', row.pass)
    }
  }
  const rollback = await rehearse(before, after)
  const performance = await benchmark(before, after)
  const platform = { target: before.target, node: process.version }

  console.log(
    JSON.stringify({ platform, artifacts, checks, matrix, rollback, performance }, null, 2),
  )
}

await main()
