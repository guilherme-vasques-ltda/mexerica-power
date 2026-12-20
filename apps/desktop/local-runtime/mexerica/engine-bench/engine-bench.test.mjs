import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { rmSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { promisify } from 'node:util'

import { main, parseArgs, defaultDriver } from './engine-bench.mjs'
import { writeFakeDriver } from './fake-driver.mjs'
import {
  deniedPermission,
  frontCheck,
  frontmostFrom,
  pointerCheck,
  renderReport,
  resultCheck,
  summary,
  treeStrings,
  verdict,
} from './verdict.mjs'

const timing = { callMs: 5000, pollMs: 10, windowTries: 3, clickWaitMs: 50 }
const posix = { skip: process.platform === 'win32' && 'the fake driver is a shebang script' }

async function bench(scenario, args = [], platform = 'darwin') {
  const fake = writeFakeDriver(scenario)
  const lines = []

  try {
    const code = await main(['--driver', fake.file, ...args], {
      platform,
      env: process.env,
      write: (text) => lines.push(text),
      timing,
    })

    return { code, output: lines.join('\n'), calls: fake.calls() }
  } finally {
    rmSync(fake.dir, { recursive: true, force: true })
  }
}

const statuses = (output) =>
  Object.fromEntries(JSON.parse(output).checks.map((item) => [item.id, item.status]))

describe('engine bench against a fake driver', posix, () => {
  it('passes every check and exits 0', async () => {
    const { code, output } = await bench({})

    assert.equal(code, 0)
    assert.match(output, /\[PASSOU\] resultado/)
    assert.match(output, /\[PASSOU\] cursor/)
    assert.match(output, /\[PASSOU\] app da frente/)
    assert.match(output, /cua-driver 0\.76\.7-fake/)
  })

  it('fails with exit 1 when the pointer moved', async () => {
    const { code, output } = await bench({ pointerMoves: true }, ['--json'])

    assert.equal(code, 1)
    assert.equal(statuses(output).pointer, 'failed')
  })

  it('fails with exit 1 when 84 never appears', async () => {
    const { code, output } = await bench({ wrongResult: true }, ['--json'])

    assert.equal(code, 1)
    assert.equal(statuses(output).result, 'failed')
  })

  it('skips an unreadable tree, exits 0 and does not count it as passed', async () => {
    const { code, output } = await bench({ unreadableTree: true }, ['--json'])
    const report = JSON.parse(output)

    assert.equal(code, 0)
    assert.equal(statuses(output).result, 'skipped')
    assert.deepEqual(report.summary, { passed: 2, failed: 0, skipped: 1 })
  })

  it('skips the front app when the driver marks none', async () => {
    const { code, output } = await bench({ noFrontField: true }, ['--json'])

    assert.equal(code, 0)
    assert.equal(statuses(output).front, 'skipped')
  })

  it('exits 2 when a required tool is missing', async () => {
    const { code, output } = await bench({ missingTool: 'press_key' }, ['--json'])

    assert.equal(code, 2)
    assert.match(JSON.parse(output).error, /press_key/)
  })

  it('exits 2 when a permission is denied', async () => {
    const { code, output, calls } = await bench({ permissionDenied: true }, ['--json'])

    assert.equal(code, 2)
    assert.match(JSON.parse(output).error, /accessibility/)
    assert.ok(!calls.some((call) => call.name === 'launch_app'))
  })

  it('exits 2 when the driver crashes mid-run and still reports', async () => {
    const { code, output } = await bench({ crashOn: 'type_text' }, ['--json'])

    assert.equal(code, 2)
    assert.equal(JSON.parse(output).verdict, 'error')
    assert.match(JSON.parse(output).error, /driver caiu/)
  })

  it('prints one JSON object with checks, timings, version, platform and verdict', async () => {
    const { output } = await bench({}, ['--json'])
    const report = JSON.parse(output)

    assert.deepEqual(Object.keys(report).sort(), [
      'checks',
      'driverVersion',
      'exitCode',
      'platform',
      'summary',
      'timings',
      'verdict',
    ])
    assert.equal(report.verdict, 'passed')
    assert.equal(report.platform.os, 'darwin')
    assert.deepEqual(
      report.timings.map((item) => item.action),
      ['1', '2', '×', '7', '='],
    )
    assert.ok(report.timings.every((item) => Number.isInteger(item.ms) && item.ok))
    assert.ok(!output.includes('Calculator'))
  })

  it('sends every key in background mode, one call each', async () => {
    const { calls } = await bench({})
    const keys = calls.filter((call) => ['type_text', 'press_key'].includes(call.name))

    assert.equal(keys.length, 5)
    assert.ok(keys.every((call) => call.arguments.delivery_mode === 'background'))
  })

  it('closes the calculator by default and keeps it with --keep-open', async () => {
    const closed = await bench({})
    const kept = await bench({}, ['--keep-open'])

    assert.deepEqual(
      closed.calls.filter((call) => call.name === 'kill_app').map((call) => call.arguments),
      [{ pid: 4242 }],
    )
    assert.ok(!kept.calls.some((call) => call.name === 'kill_app'))
  })

  it('skips the front app on Windows when nobody clicks another window', async () => {
    const { code, output } = await bench({}, ['--json', '--no-wait'], 'win32')

    assert.equal(code, 0)
    assert.equal(statuses(output).front, 'skipped')
  })

  it('skips the result on Linux without a history line', async () => {
    const { output } = await bench({}, ['--json'], 'linux')

    assert.equal(statuses(output).result, 'skipped')
    assert.equal(statuses(output).front, 'skipped')
  })

  it('exits 2 through the real CLI when the driver is missing', async () => {
    const cli = path.join(import.meta.dirname, 'engine-bench.mjs')
    const error = await promisify(execFile)(process.execPath, [
      cli,
      '--json',
      '--driver',
      path.join(import.meta.dirname, 'no-such-driver'),
    ]).catch((failure) => failure)

    assert.equal(error.code, 2)
    assert.match(JSON.parse(error.stdout).error, /driver não encontrado/)
  })
})

describe('engine bench pure logic', () => {
  it('reads tree text without element indexes or coordinates', () => {
    const strings = treeStrings({
      data: null,
      text: '- [84] AXButton "7"\n  x=84 y=2 window_id: 84',
    })

    assert.equal(resultCheck(['0'], strings, 'darwin').status, 'failed')
    assert.equal(resultCheck(['0'], ['Display is 84'], 'win32').status, 'passed')
    assert.equal(resultCheck(['0'], ['184'], 'darwin').status, 'failed')
  })

  it('reads labels from a JSON tree', () => {
    const strings = treeStrings({
      data: { tree: [{ role: 'text', value: '84', x: 84 }] },
      text: '',
    })

    assert.deepEqual(strings, ['84'])
  })

  it('skips the result when 84 was already there or nothing was readable', () => {
    assert.equal(resultCheck(['84'], ['84'], 'darwin').status, 'skipped')
    assert.equal(resultCheck([], ['84'], 'darwin').status, 'skipped')
    assert.equal(resultCheck(['0'], ['84'], 'linux').status, 'skipped')
    assert.equal(resultCheck(['0'], ['12×7', '84'], 'linux').status, 'passed')
  })

  it('judges the pointer to the pixel', () => {
    assert.equal(pointerCheck({ x: 1, y: 1 }, { x: 1, y: 1 }).status, 'passed')
    assert.equal(pointerCheck({ x: 1, y: 1 }, { x: 2, y: 1 }).status, 'failed')
    assert.equal(pointerCheck(null, { x: 1, y: 1 }).status, 'skipped')
  })

  it('finds the frontmost app only from a known field', () => {
    assert.deepEqual(frontmostFrom({ apps: [{ pid: 1, name: 'A', active: true }] }), {
      pid: 1,
      name: 'A',
    })
    assert.equal(frontmostFrom({ apps: [{ pid: 1, name: 'A' }] }), undefined)
    assert.equal(frontmostFrom({ apps: [{ pid: 1, frontmost: false }] }), null)
    assert.equal(frontCheck({ pid: 1 }, { pid: 2 }).status, 'failed')
    assert.equal(frontCheck(undefined, { pid: 2 }).status, 'skipped')
  })

  it('reads denied permissions', () => {
    assert.equal(deniedPermission({ accessibility: false }), 'accessibility')
    assert.equal(deniedPermission({ uia: true, post_message: true }), null)
  })

  it('never counts a skip as a pass', () => {
    const checks = [
      { id: 'result', status: 'skipped', reason: '' },
      { id: 'pointer', status: 'passed', reason: '' },
    ]

    assert.deepEqual(summary(checks), { passed: 1, failed: 0, skipped: 1 })
    assert.deepEqual(verdict(checks), { verdict: 'passed', exitCode: 0 })
    assert.deepEqual(verdict([...checks, { id: 'front', status: 'failed', reason: '' }]), {
      verdict: 'failed',
      exitCode: 1,
    })
  })

  it('renders PASSOU, FALHOU and PULOU with reasons', () => {
    const text = renderReport({
      platform: { os: 'darwin', arch: 'arm64' },
      driverVersion: 'v',
      checks: [
        { id: 'result', status: 'passed', reason: 'ok' },
        { id: 'pointer', status: 'failed', reason: 'andou' },
        { id: 'front', status: 'skipped', reason: 'sem campo' },
      ],
      timings: [{ action: '1', ms: 3, ok: true }],
      summary: { passed: 1, failed: 1, skipped: 1 },
      verdict: 'failed',
      exitCode: 1,
    })

    assert.match(text, /\[PASSOU\] resultado: ok/)
    assert.match(text, /\[FALHOU\] cursor: andou/)
    assert.match(text, /\[PULOU\] app da frente: sem campo/)
  })

  it('parses flags and finds the installed driver', () => {
    assert.deepEqual(parseArgs(['--json', '--keep-open', '--no-wait', '--driver', 'd']), {
      json: true,
      keepOpen: true,
      noWait: true,
      virtualDisplay: false,
      help: false,
      driver: 'd',
    })
    assert.throws(() => parseArgs(['--nope']))
    assert.match(
      defaultDriver('darwin', {}),
      /Mexerica\.app\/Contents\/Resources\/local-runtime\/cua-driver$/,
    )
    assert.match(
      defaultDriver('win32', { LOCALAPPDATA: 'C:\\L' }),
      /local-runtime\\cua-driver\.exe$/,
    )
    assert.equal(defaultDriver('linux', {}), undefined)
  })

  it('exits 2 for --virtual-display', async () => {
    const lines = []
    const code = await main(['--virtual-display', '--json'], { write: (text) => lines.push(text) })

    assert.equal(code, 2)
    assert.match(JSON.parse(lines[0]).error, /virtual-display/)
  })
})
