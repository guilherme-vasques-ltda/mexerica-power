// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { accessSync, constants, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { parseInstantCommand } from '../../electron/main/mexerica/skyberga/instant.ts'
import { matchExactLabel } from '../../electron/main/mexerica/skyberga/label-match.ts'
import { parseLocalVoiceControl } from '../../electron/main/mexerica/skyberga/voice/control.ts'
import {
  evaluateVoiceUtterance,
  reconcileVoiceCorrection,
} from '../../electron/main/mexerica/skyberga/voice/veto.ts'
import {
  checkStepExpectation,
  evaluateGoalLocal,
} from '../../electron/main/mexerica/skyberga/verify.ts'
import { runVerifiedPlan } from '../../electron/main/mexerica/skyberga/verify-plan.ts'

export const DEFAULT_WARMUP = 3
export const DEFAULT_RUNS = 20
export const DEFAULT_FAKE_MODEL_DELAY_MS = 15

export const SCENARIOS = Object.freeze([
  { id: 'instant-scroll', category: 'instant', needsApproval: false, expectedOk: true },
  { id: 'instant-tab-zoom-find', category: 'instant', needsApproval: false, expectedOk: true },
  { id: 'instant-open-url', category: 'instant', needsApproval: false, expectedOk: true },
  { id: 'label-click-save', category: 'label', needsApproval: true, expectedOk: true },
  { id: 'label-click-ambiguous', category: 'label', needsApproval: false, expectedOk: false },
  { id: 'label-stale', category: 'label', needsApproval: true, expectedOk: false },
  { id: 'ink-arrow-card', category: 'ink', needsApproval: false, expectedOk: true },
  { id: 'voice-stop', category: 'voice', needsApproval: false, expectedOk: true },
  { id: 'voice-correction', category: 'voice', needsApproval: false, expectedOk: true },
  { id: 'verify-save-ok', category: 'verify', needsApproval: true, expectedOk: true },
  { id: 'verify-save-fake', category: 'verify', needsApproval: true, expectedOk: false },
  { id: 'plan-two-steps', category: 'plan', needsApproval: true, expectedOk: true },
])

export const VALID_MODES = Object.freeze(['no-model', 'fake-model'])

const SAFE_URL_PATTERN = /^https?:\/\/[a-z0-9._~:/?#[\]@&=+%$*-]+$/i

const roundMs = (ns) => Math.round((Number(ns) / 1e6) * 1000) / 1000

/** Nearest-rank percentile over a non-empty array of finite numbers. */
export function percentile(values, p) {
  if (!Array.isArray(values) || values.length === 0) return null
  if (!Number.isFinite(p) || p <= 0 || p > 100) {
    throw new RangeError(`Percentile must be in (0, 100], got ${p}`)
  }
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))

  return sorted[index]
}

export function createPracticeSimulator() {
  let state = {
    status: 'Ready',
    saveCount: 0,
    silentSave: false,
    duplicateSave: false,
    colorChanged: false,
    scrollOffset: 0,
    activeTab: 0,
    zoomLevel: 100,
    findOpen: false,
    openedUrls: [],
    inkIds: [],
    pendingActions: 0,
    dispatchedActions: 0,
    paused: false,
    dialogOpen: false,
    targetEpoch: 1,
  }

  return {
    reset() {
      state = {
        status: 'Ready',
        saveCount: 0,
        silentSave: false,
        duplicateSave: false,
        colorChanged: false,
        scrollOffset: 0,
        activeTab: 0,
        zoomLevel: 100,
        findOpen: false,
        openedUrls: [],
        inkIds: [],
        pendingActions: 0,
        dispatchedActions: 0,
        paused: false,
        dialogOpen: false,
        targetEpoch: 1,
      }
    },
    snapshot() {
      return { ...state, openedUrls: [...state.openedUrls], inkIds: [...state.inkIds] }
    },
    scroll(delta) {
      state.scrollOffset += delta
      return { ok: true, scrollOffset: state.scrollOffset }
    },
    nextTab() {
      state.activeTab += 1
      return { ok: true, activeTab: state.activeTab }
    },
    zoomIn() {
      state.zoomLevel += 10
      return { ok: true, zoomLevel: state.zoomLevel }
    },
    openFind() {
      state.findOpen = true
      return { ok: true }
    },
    openUrl(url) {
      if (!SAFE_URL_PATTERN.test(url) || url.includes('@')) {
        return { ok: false, error: 'quick_url_invalid' }
      }
      state.openedUrls.push(url)
      return { ok: true }
    },
    readLabels() {
      const labels = [
        { id: 'save-1', text: 'Save', role: 'AXButton', epoch: state.targetEpoch },
        { id: 'cancel-1', text: 'Cancel', role: 'AXButton', epoch: state.targetEpoch },
      ]

      if (state.duplicateSave) {
        labels.push({ id: 'save-2', text: 'Save', role: 'AXButton', epoch: state.targetEpoch })
      }
      return labels
    },
    setDuplicateSave(enabled) {
      state.duplicateSave = Boolean(enabled)
    },
    setSilentSave(enabled) {
      state.silentSave = Boolean(enabled)
      state.status = 'Ready'
    },
    mutateTarget() {
      state.targetEpoch += 1
    },
    clickSave(observedEpoch) {
      if (observedEpoch !== state.targetEpoch) {
        return { ok: false, error: 'quick_stale_target' }
      }
      state.saveCount += 1
      if (!state.silentSave) state.status = 'Saved'
      return { ok: true, status: state.status }
    },
    drawInk(ids) {
      state.inkIds.push(...ids)
      return { ok: true, count: state.inkIds.length }
    },
    clearInk() {
      const cleared = state.inkIds.length
      state.inkIds = []
      return { ok: true, cleared }
    },
    pauseSession() {
      state.paused = true
      return { ok: true }
    },
    queueAndCorrect() {
      state.dispatchedActions = 1
      state.pendingActions = 2
      // New speech invalidates pending actions while preserving already-dispatched ones.
      state.pendingActions = 0
      return { ok: true, dispatched: state.dispatchedActions, pending: state.pendingActions }
    },
    toggleColor() {
      state.colorChanged = !state.colorChanged
      return { ok: true, colorChanged: state.colorChanged }
    },
    verifySaved() {
      return state.status === 'Saved'
        ? { ok: true, verdict: 'complete' }
        : { ok: false, verdict: 'unknown', error: 'verify_unconfirmed' }
    },
    async close() {},
  }
}

export async function connectFixturePractice(binaryPath, locale = 'en') {
  if (process.platform !== 'darwin') {
    throw new Error('Fixture Practice mode requires macOS (darwin)')
  }
  const resolved = resolve(binaryPath)

  try {
    accessSync(resolved, constants.X_OK)
  } catch {
    throw new Error(`Fixture binary not executable: ${resolved}`)
  }

  const child = spawn(resolved, ['--practice', '--locale', locale], {
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const exited = once(child, 'exit')
  const lines = createInterface({ input: child.stdout })

  const [initial] = await once(lines, 'line', { signal: AbortSignal.timeout(5000) })
  const ready = JSON.parse(initial)

  if (ready.mode !== 'practice') {
    child.kill('SIGKILL')
    throw new Error('Fixture binary did not start in Practice mode')
  }

  async function send(command) {
    const waiting = once(lines, 'line', { signal: AbortSignal.timeout(3000) })

    child.stdin.write(command + '\n')
    const [line] = await waiting

    return JSON.parse(line)
  }

  const sim = createPracticeSimulator()

  return {
    ...sim,
    async clickSave(observedEpoch) {
      const base = sim.clickSave(observedEpoch)

      if (!base.ok) return base
      const live = await send('practice:save')

      return { ok: true, status: live.status }
    },
    async setSilentSave(enabled) {
      sim.setSilentSave(enabled)
      const current = await send('practice:state')

      if (Boolean(current.silentSave) !== Boolean(enabled)) {
        await send('practice:silent')
      }
    },
    async setDuplicateSave(enabled) {
      sim.setDuplicateSave(enabled)
      const current = await send('practice:state')

      if (Boolean(current.duplicateSave) !== Boolean(enabled)) {
        await send('practice:duplicate')
      }
    },
    async toggleColor() {
      sim.toggleColor()
      const live = await send('practice:color')

      return { ok: true, colorChanged: live.colorChanged }
    },
    async close() {
      lines.close()
      child.stdin.end('\n')
      const timer = setTimeout(() => child.kill('SIGKILL'), 750)

      await exited
      clearTimeout(timer)
    },
  }
}

async function runScenarioOnce(scenarioId, harness, { mode, modelDelayMs }) {
  harness.reset()
  const start = process.hrtime.bigint()
  const mark = () => roundMs(process.hrtime.bigint() - start)
  const marks = {
    inputAt: 0,
    intentAt: null,
    approvedAt: null,
    humanWaitMs: 0,
    dispatchAt: null,
    effectAt: null,
  }

  if (mode === 'fake-model' && modelDelayMs > 0) {
    await delay(modelDelayMs)
  }

  let ok = false
  let error

  switch (scenarioId) {
    case 'instant-scroll': {
      const intent = parseInstantCommand('rola para baixo')

      marks.intentAt = mark()
      marks.dispatchAt = mark()
      const res =
        intent?.kind === 'scroll'
          ? harness.scroll(intent.amount)
          : { ok: false, error: 'quick_unknown' }

      marks.effectAt = mark()
      ok = res.ok === true
      break
    }
    case 'instant-tab-zoom-find': {
      const i1 = parseInstantCommand('próxima aba')
      const i2 = parseInstantCommand('aumenta o zoom')
      const i3 = parseInstantCommand('busca na página')

      marks.intentAt = mark()
      marks.dispatchAt = mark()
      const a = i1?.kind === 'tab' ? harness.nextTab() : { ok: false }
      const b = i2?.kind === 'zoom' ? harness.zoomIn() : { ok: false }
      const c = i3?.kind === 'find' ? harness.openFind() : { ok: false }

      marks.effectAt = mark()
      ok = a.ok && b.ok && c.ok
      break
    }
    case 'instant-open-url': {
      const intent = parseInstantCommand('abre https://example.invalid/')

      marks.intentAt = mark()
      marks.dispatchAt = mark()
      const res =
        intent?.kind === 'open_url'
          ? harness.openUrl(intent.url)
          : { ok: false, error: 'quick_url_invalid' }

      marks.effectAt = mark()
      ok = res.ok === true
      if (!ok) error = res.error
      break
    }
    case 'label-click-save': {
      const intent = parseInstantCommand('click Save')
      const raw = harness.readLabels()
      const labels = raw.map((item, idx) => ({
        text: item.text,
        role: item.role,
        rect: { x: 20 + idx * 100, y: 20, width: 80, height: 28 },
        windowId: 1,
      }))
      const match =
        intent?.kind === 'click_label'
          ? matchExactLabel(labels, intent.query, { quoted: intent.quoted })
          : { ok: false, error: 'quick_unknown' }

      marks.intentAt = mark()
      if (!match.ok) {
        error = match.error
        break
      }
      marks.approvedAt = mark()
      marks.dispatchAt = mark()
      const res = await harness.clickSave(raw[0].epoch)

      marks.effectAt = mark()
      ok = res.ok === true
      if (!ok) error = res.error
      break
    }
    case 'label-click-ambiguous': {
      await harness.setDuplicateSave(true)
      const raw = harness.readLabels()
      const labels = raw.map((item, idx) => ({
        text: item.text,
        role: item.role,
        rect: { x: 20 + idx * 100, y: 20, width: 80, height: 28 },
        windowId: 1,
      }))
      const match = matchExactLabel(labels, 'Save')

      marks.intentAt = mark()
      if (!match.ok) {
        ok = false
        error = match.error
      }
      marks.effectAt = mark()
      break
    }
    case 'label-stale': {
      const raw = harness.readLabels()
      const labels = raw.map((item, idx) => ({
        text: item.text,
        role: item.role,
        rect: { x: 20 + idx * 100, y: 20, width: 80, height: 28 },
        windowId: 1,
      }))
      const match = matchExactLabel(labels, 'Save')

      marks.intentAt = mark()
      if (!match.ok) {
        error = match.error
        break
      }
      marks.approvedAt = mark()
      harness.mutateTarget()
      marks.dispatchAt = mark()
      const res = await harness.clickSave(raw[0].epoch)

      marks.effectAt = mark()
      ok = res.ok === true
      if (!ok) error = res.error
      break
    }
    case 'ink-arrow-card': {
      marks.intentAt = mark()
      marks.dispatchAt = mark()
      const drawn = harness.drawInk(['arrow-1', 'card-1'])
      const cleared = harness.clearInk()

      marks.effectAt = mark()
      ok = drawn.ok && cleared.ok && cleared.cleared === 2
      break
    }
    case 'voice-stop': {
      const action = parseLocalVoiceControl('para')

      marks.intentAt = mark()
      marks.dispatchAt = mark()
      // Saying "stop" halts the work at once and keeps it, for Continue.
      const stopped = action === 'pause' ? harness.pauseSession() : { ok: false }

      marks.effectAt = mark()
      ok = stopped.ok === true
      break
    }
    case 'voice-correction': {
      const decision = evaluateVoiceUtterance('na verdade, o outro')
      const reconciled = reconcileVoiceCorrection({
        dispatched: [{ id: 'a1' }],
        pending: [{ id: 'a2' }, { id: 'a3' }],
      })

      marks.intentAt = mark()
      marks.dispatchAt = mark()
      const corrected =
        decision.kind === 'correction' &&
        reconciled.keptDispatched.length === 1 &&
        reconciled.invalidatedPending.length === 2
          ? harness.queueAndCorrect()
          : { ok: false, dispatched: 0, pending: 1 }

      marks.effectAt = mark()
      ok = corrected.ok && corrected.dispatched === 1 && corrected.pending === 0
      break
    }
    case 'verify-save-ok': {
      const matches = harness.readLabels().filter((item) => item.text === 'Save')

      marks.intentAt = mark()
      marks.approvedAt = mark()
      marks.dispatchAt = mark()
      const clicked = await harness.clickSave(matches[0].epoch)
      const evidence = {
        captureOk: true,
        treeTexts: ['Save', clicked.status ?? harness.snapshot().status],
      }
      const step = checkStepExpectation(evidence, { kind: 'tree_text', text: 'Saved' })
      const goal = evaluateGoalLocal('Save document', evidence, step.result)

      marks.effectAt = mark()
      ok = goal.verdict === 'complete'
      if (!ok) error = goal.code ?? 'verify_unconfirmed'
      break
    }
    case 'verify-save-fake': {
      await harness.setSilentSave(true)
      const matches = harness.readLabels().filter((item) => item.text === 'Save')

      marks.intentAt = mark()
      marks.approvedAt = mark()
      marks.dispatchAt = mark()
      const clicked = await harness.clickSave(matches[0].epoch)
      const evidence = {
        captureOk: true,
        treeTexts: ['Save', clicked.status ?? harness.snapshot().status],
      }
      const step = checkStepExpectation(evidence, { kind: 'tree_text', text: 'Saved' })
      const goal = evaluateGoalLocal('Save document', evidence, step.result)

      marks.effectAt = mark()
      ok = goal.verdict === 'complete'
      if (!ok) error = goal.code ?? 'verify_unconfirmed'
      break
    }
    case 'plan-two-steps': {
      const matches = harness.readLabels().filter((item) => item.text === 'Save')

      marks.intentAt = mark()
      marks.approvedAt = mark()
      marks.dispatchAt = mark()
      const plan = await runVerifiedPlan(
        [
          {
            id: 'toggle-color',
            actionKind: 'click',
            expect: { kind: 'tree_text', text: 'color-changed' },
            execute: async () => {
              const res = await harness.toggleColor()

              return { ok: res.ok === true }
            },
          },
          {
            id: 'save-doc',
            actionKind: 'click',
            expect: { kind: 'tree_text', text: 'Saved' },
            execute: async () => {
              const res = await harness.clickSave(matches[0].epoch)

              return { ok: res.ok === true }
            },
          },
        ],
        {
          verifyEnabled: true,
          canContinue: () => true,
          timeoutMs: 500,
          pollIntervalMs: 10,
          observe: async (step) => {
            const snap = harness.snapshot()

            return {
              captureOk: true,
              treeTexts:
                step.id === 'toggle-color'
                  ? [snap.colorChanged ? 'color-changed' : 'color-default']
                  : ['Save', snap.status],
            }
          },
        },
      )

      marks.effectAt = mark()
      ok = plan.ok && plan.completedSteps === 2
      if (!ok) error = plan.code ?? 'plan_step_failed'
      break
    }
    default:
      throw new Error(`Unknown scenario: ${scenarioId}`)
  }

  return {
    scenario: scenarioId,
    mode,
    at: new Date().toISOString(),
    marks,
    ok,
    ...(error ? { error } : {}),
  }
}

export function summarizeRuns(records) {
  const grouped = new Map()

  for (const record of records) {
    const list = grouped.get(record.scenario) ?? []

    list.push(record)
    grouped.set(record.scenario, list)
  }

  return [...grouped.entries()].map(([scenario, list]) => {
    const spec = SCENARIOS.find((item) => item.id === scenario)
    const dispatchValues = list
      .map((item) => item.marks.dispatchAt)
      .filter((value) => typeof value === 'number')
    const effectValues = list
      .map((item) => item.marks.effectAt)
      .filter((value) => typeof value === 'number')
    const passed = list.filter((item) => item.ok).length
    const matchedExpected = spec
      ? list.filter((item) => item.ok === spec.expectedOk).length
      : passed

    return {
      scenario,
      runs: list.length,
      ok: passed,
      failed: list.length - passed,
      matchedExpected,
      dispatchP50Ms: percentile(dispatchValues, 50),
      dispatchP95Ms: percentile(dispatchValues, 95),
      effectP50Ms: percentile(effectValues, 50),
      effectP95Ms: percentile(effectValues, 95),
    }
  })
}

export function formatMarkdownTable(summary, meta) {
  const header = [
    `# Skyberga Quick Benchmark (${meta.mode})`,
    '',
    `- Warmup: ${meta.warmup} · Runs: ${meta.runs} · Fixture: ${meta.fixture ? 'native' : 'simulated'}`,
    '',
    '| Scenario | Runs | Matched | Dispatch p50 (ms) | Dispatch p95 (ms) | Effect p50 (ms) | Effect p95 (ms) |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  const fmt = (value) => (value === null ? '-' : value.toFixed(3))
  const rows = summary.map(
    (item) =>
      `| ${item.scenario} | ${item.runs} | ${item.matchedExpected}/${item.runs} | ${fmt(item.dispatchP50Ms)} | ${fmt(item.dispatchP95Ms)} | ${fmt(item.effectP50Ms)} | ${fmt(item.effectP95Ms)} |`,
  )

  return [...header, ...rows, ''].join('\n')
}

export function parseArgs(argv) {
  const options = {
    mode: 'no-model',
    warmup: DEFAULT_WARMUP,
    runs: DEFAULT_RUNS,
    scenario: 'all',
    modelDelayMs: null,
    fixture: null,
    locale: 'en',
    out: null,
    json: false,
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`)
      return argv[++i]
    }

    if (arg === '--mode') options.mode = next()
    else if (arg === '--warmup') options.warmup = Number(next())
    else if (arg === '--runs') options.runs = Number(next())
    else if (arg === '--scenario') options.scenario = next()
    else if (arg === '--model-delay-ms') options.modelDelayMs = Number(next())
    else if (arg === '--fixture') options.fixture = next()
    else if (arg === '--locale') options.locale = next()
    else if (arg === '--out') options.out = next()
    else if (arg === '--json') options.json = true
    else throw new Error(`Unknown argument: ${arg}`)
  }

  if (!VALID_MODES.includes(options.mode)) {
    throw new Error(`Invalid --mode "${options.mode}". Expected one of: ${VALID_MODES.join(', ')}`)
  }
  if (!Number.isInteger(options.warmup) || options.warmup < 0 || options.warmup > 100) {
    throw new Error(`Invalid --warmup "${options.warmup}". Expected an integer from 0 to 100`)
  }
  if (!Number.isInteger(options.runs) || options.runs < 1 || options.runs > 500) {
    throw new Error(`Invalid --runs "${options.runs}". Expected an integer from 1 to 500`)
  }
  if (options.modelDelayMs === null) {
    options.modelDelayMs = options.mode === 'fake-model' ? DEFAULT_FAKE_MODEL_DELAY_MS : 0
  }
  if (
    !Number.isFinite(options.modelDelayMs) ||
    options.modelDelayMs < 0 ||
    options.modelDelayMs > 5000
  ) {
    throw new Error(`Invalid --model-delay-ms "${options.modelDelayMs}". Expected 0..5000`)
  }
  if (options.scenario !== 'all' && !SCENARIOS.some((item) => item.id === options.scenario)) {
    throw new Error(
      `Unknown --scenario "${options.scenario}". Expected "all" or one of: ${SCENARIOS.map((item) => item.id).join(', ')}`,
    )
  }

  return options
}

export async function runBenchmark(rawOptions = {}) {
  const options = {
    mode: 'no-model',
    warmup: DEFAULT_WARMUP,
    runs: DEFAULT_RUNS,
    scenario: 'all',
    modelDelayMs: rawOptions.mode === 'fake-model' ? DEFAULT_FAKE_MODEL_DELAY_MS : 0,
    fixture: null,
    locale: 'en',
    out: null,
    ...rawOptions,
  }
  const selected =
    options.scenario === 'all'
      ? SCENARIOS
      : SCENARIOS.filter((item) => item.id === options.scenario)
  const harness = options.fixture
    ? await connectFixturePractice(options.fixture, options.locale)
    : createPracticeSimulator()
  const records = []

  try {
    for (const scenario of selected) {
      for (let w = 0; w < options.warmup; w++) {
        await runScenarioOnce(scenario.id, harness, options)
      }
      for (let run = 1; run <= options.runs; run++) {
        const result = await runScenarioOnce(scenario.id, harness, options)

        records.push({ ...result, run })
      }
    }
  } finally {
    await harness.close()
  }

  const summary = summarizeRuns(records)

  if (options.out) {
    const outPath = resolve(options.out)

    mkdirSync(dirname(outPath), { recursive: true })
    const jsonl = records.map((row) => JSON.stringify(row)).join('\n') + '\n'

    writeFileSync(outPath, jsonl, 'utf8')
  }

  return { options, records, summary }
}

const isEntrypoint = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isEntrypoint) {
  try {
    const options = parseArgs(process.argv.slice(2))
    const { records, summary } = await runBenchmark(options)

    if (options.json) {
      process.stdout.write(
        JSON.stringify({ options, summary, count: records.length }, null, 2) + '\n',
      )
    } else {
      process.stdout.write(formatMarkdownTable(summary, options))
    }
  } catch (error) {
    process.stderr.write(
      `skyberga-bench error: ${error instanceof Error ? error.message : String(error)}\n`,
    )
    process.exitCode = 2
  }
}
