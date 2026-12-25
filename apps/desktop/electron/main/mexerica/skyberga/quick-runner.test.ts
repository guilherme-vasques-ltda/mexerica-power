// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { FRAME_GRID } from './capture-adapter.ts'
import { createQuickRunner } from './quick-runner.ts'

import type { QuickRunnerDeps, QuickTelemetryEvent } from './quick-runner.ts'
import type { Surface } from './safety-gate.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

const grant = (mode: SkybergaGrant['mode'] = 'act', generation = 1): SkybergaGrant => ({
  sessionId: 'sess-1',
  generation,
  deviceId: 'dev-1',
  userId: 'usr-1',
  conversationId: 'conv-1',
  mode,
})

const surface = (overrides: Partial<Surface> = {}): Surface => ({
  windowId: 101,
  appPid: 555,
  identity: 'win-101',
  bundleId: 'com.example.practice',
  appName: 'Skyberga Practice',
  windowTitle: 'Practice',
  category: 'ordinary',
  focused: true,
  ...overrides,
})

const makeGrid = (fill: number) =>
  new Uint8Array(FRAME_GRID.width * FRAME_GRID.height * 4).fill(fill)

function makeHarness(overrides: Partial<QuickRunnerDeps> = {}) {
  const calls: string[] = []
  const telemetry: QuickTelemetryEvent[] = []
  const state = {
    flags: { quick: true, instant: true, instantInShow: true },
    session: { grant: grant('act'), paused: false, screenLocked: false } as ReturnType<
      QuickRunnerDeps['session']
    >,
    surfaceState: { kind: 'allowed' as const, surface: surface() } as ReturnType<
      QuickRunnerDeps['inspectSurface']
    >,
    gridPixel: 20,
    resumes: true,
    approval: 'approved' as 'approved' | 'cancelled' | 'expired',
    labels: [
      {
        text: 'Salvar',
        role: 'AXButton',
        rect: { x: 20, y: 30, width: 80, height: 28 },
        windowId: 101,
      },
      {
        text: 'Cancelar',
        role: 'AXButton',
        rect: { x: 120, y: 30, width: 80, height: 28 },
        windowId: 101,
      },
    ],
  }

  const runner = createQuickRunner({
    platform: 'darwin',
    flags: () => state.flags,
    session: () => state.session,
    inspectSurface: () => state.surfaceState,
    safetyCheck: () => {
      calls.push('safetyCheck')

      return { kind: 'allowed' }
    },
    clearInk: async () => {
      calls.push('clearInk')

      return { cleared: 2 }
    },
    pauseSession: () => {
      calls.push('pause')
    },
    resumeSession: async () => {
      calls.push('resume')

      return state.resumes
    },
    stopSession: () => {
      calls.push('stop')
    },
    cancelPending: () => {
      calls.push('cancel')
    },
    scroll: async (args) => {
      calls.push(`scroll:${args.direction}:${args.unit}:${args.amount}`)

      return { ok: true }
    },
    pressKeys: async (args) => {
      calls.push(`keys:${args.shortcut}`)

      return { ok: true }
    },
    findInPage: async (args) => {
      calls.push(`find:${args.query ?? ''}`)

      return { ok: true }
    },
    resolveApp: async (name) => {
      if (name.toLowerCase() === 'safari')
        return { name: 'Safari', bundleId: 'com.apple.Safari', sensitive: false, ownApp: false }
      if (name.toLowerCase() === '1password')
        return {
          name: '1Password',
          bundleId: 'com.1password.1password',
          sensitive: true,
          ownApp: false,
        }
      if (name.toLowerCase() === 'mexerica')
        return {
          name: 'Mexerica',
          bundleId: 'com.mexerica.desktop',
          sensitive: false,
          ownApp: true,
        }

      return null
    },
    openApp: async (app) => {
      calls.push(`openApp:${app.bundleId}`)

      return { ok: true }
    },
    openUrl: async (url) => {
      calls.push(`openUrl:${url}`)

      return { ok: true }
    },
    readLabels: async () => {
      calls.push('readLabels')

      return { ok: true, observationId: 'obs-1', labels: state.labels }
    },
    captureRegion: async () => makeGrid(state.gridPixel),
    requestLabelApproval: async (req) => {
      calls.push(`approve:${req.label}`)

      return state.approval
    },
    clickLabel: async (args) => {
      calls.push(`click:${args.label.text}`)

      return { ok: true }
    },
    telemetry: (event) => telemetry.push(event),
    ...overrides,
  })

  return { runner, calls, telemetry, state }
}

test('does nothing when quick or instant flag is off', async () => {
  const h = makeHarness()

  h.state.flags.instant = false
  assert.deepEqual(await h.runner.run('rola para baixo'), { handled: false })
  h.state.flags = { quick: false, instant: true, instantInShow: true }
  assert.deepEqual(await h.runner.run('limpa a tela'), { handled: false })
  assert.equal(h.calls.length, 0)
})

test('Option B: allows light navigation in Show me only when instantInShow is enabled, keeps act-only restricted', async () => {
  const h = makeHarness()

  h.state.session = { grant: grant('show'), paused: false, screenLocked: false }

  // With instantInShow = true, light navigation works in Show me.
  const scrollOk = await h.runner.run('rola para baixo')

  assert.equal(scrollOk.handled && scrollOk.ok, true)
  const tabOk = await h.runner.run('próxima aba')

  assert.equal(tabOk.handled && tabOk.ok, true)

  // Act-only actions (undo, open_app, open_url, click_label) stay forbidden in Show me.
  const undoBlocked = await h.runner.run('desfaz')

  assert.equal(undoBlocked.handled && !undoBlocked.ok && undoBlocked.error, 'quick_not_allowed')
  const appBlocked = await h.runner.run('abre o Safari')

  assert.equal(appBlocked.handled && !appBlocked.ok && appBlocked.error, 'quick_not_allowed')
  const clickBlocked = await h.runner.run('clica em Salvar')

  assert.equal(clickBlocked.handled && !clickBlocked.ok && clickBlocked.error, 'quick_not_allowed')

  // With instantInShow = false, navigation in Show me is blocked while clear/stop still work.
  h.state.flags.instantInShow = false
  const scrollDenied = await h.runner.run('rola para baixo')

  assert.equal(scrollDenied.handled && !scrollDenied.ok && scrollDenied.error, 'quick_not_allowed')
  const clearOk = await h.runner.run('limpa a tela')

  assert.equal(clearOk.handled && clearOk.ok, true)
})

test('stop and continue mean the same written, whatever is on, and only when they can', async () => {
  const h = makeHarness()
  const session = (paused: boolean) => ({ grant: grant('act'), paused, screenLocked: false })

  assert.deepEqual(await h.runner.run('pare'), { handled: true, ok: true, intent: 'control' })
  assert.equal(h.calls.at(-1), 'pause')
  // Nothing is paused: it is an answer to the conversation.
  assert.deepEqual(await h.runner.run('continua'), { handled: false })
  h.state.session = session(true)
  h.state.flags.instant = false
  assert.deepEqual(await h.runner.run('continua'), { handled: true, ok: true, intent: 'control' })
  assert.equal(h.calls.at(-1), 'resume')
  assert.deepEqual(await h.runner.run('rola para baixo'), { handled: false })
  h.state.resumes = false
  const held = await h.runner.run('continue')

  assert.equal(held.handled && !held.ok && held.error, 'quick_paused')
})

test('enforces protected app, own HUD, locked screen, paused session and missing grant', async () => {
  const h = makeHarness()

  // Protected app blocks scroll/keys/click, but clear and stop still work.
  h.state.surfaceState = { kind: 'protected' }
  const blocked = await h.runner.run('rola para baixo')

  assert.equal(blocked.handled && !blocked.ok && blocked.error, 'quick_protected_app')
  const stopOk = await h.runner.run('para')

  assert.equal(stopOk.handled && stopOk.ok, true)

  // Own HUD never targeted.
  h.state.surfaceState = { kind: 'own_hud' }
  const hudBlocked = await h.runner.run('clica em Salvar')

  assert.equal(hudBlocked.handled && !hudBlocked.ok && hudBlocked.error, 'quick_protected_app')

  // Locked screen rejects actions.
  h.state.surfaceState = { kind: 'allowed', surface: surface() }
  h.state.session = { grant: grant('act'), paused: false, screenLocked: true }
  const locked = await h.runner.run('próxima aba')

  assert.equal(locked.handled && !locked.ok && locked.error, 'computer_screen_locked')

  // Paused session rejects actions, allows stop.
  h.state.session = { grant: grant('act'), paused: true, screenLocked: false }
  const paused = await h.runner.run('aumenta o zoom')

  assert.equal(paused.handled && !paused.ok && paused.error, 'quick_paused')

  // Missing session/grant rejects everything.
  h.state.session = null
  const noGrant = await h.runner.run('rola para baixo')

  assert.equal(noGrant.handled && !noGrant.ok && noGrant.error, 'quick_not_allowed')
})

test('open_app refuses sensitive/own apps and open_url rejects unsafe URLs without logging text', async () => {
  const h = makeHarness()

  const safeApp = await h.runner.run('abre o Safari')

  assert.equal(safeApp.handled && safeApp.ok, true)
  const sensitiveApp = await h.runner.run('abre o 1Password')

  assert.equal(
    sensitiveApp.handled && !sensitiveApp.ok && sensitiveApp.error,
    'quick_protected_app',
  )
  const ownApp = await h.runner.run('abre Mexerica')

  assert.equal(ownApp.handled && !ownApp.ok && ownApp.error, 'quick_protected_app')
  const unsafeUrl = `${'javascript'}:alert(1)`
  const badUrl = await h.runner.run(`abre ${unsafeUrl}`)

  assert.equal(badUrl.handled && !badUrl.ok && badUrl.error, 'quick_url_invalid')
  if (badUrl.handled) assert.equal(badUrl.preview, unsafeUrl)

  // Telemetry never contains typed/searched/URL text.
  const findRes = await h.runner.run('busca por segredo123')

  assert.equal(findRes.handled && findRes.ok, true)
  const serialized = JSON.stringify(h.telemetry)

  assert.equal(serialized.includes('segredo123'), false)
  assert.equal(serialized.includes(unsafeUrl), false)
})

test('label click requires approval card, revalidates pixels and rejects stale or ambiguous targets', async () => {
  const h = makeHarness()
  const checkout = {
    kind: 'allowed' as const,
    surface: surface({ windowTitle: 'PayPal Checkout' }),
  }

  h.state.surfaceState = checkout
  // Happy path at the fixed lock: SafetyGate -> OCR -> approval -> pixel match -> click.
  const ok = await h.runner.run('clica em Salvar')

  assert.equal(ok.handled && ok.ok, true)
  assert.deepEqual(h.calls, [
    'safetyCheck',
    'readLabels',
    'approve:Salvar',
    'safetyCheck',
    'click:Salvar',
  ])

  // User cancels approval card -> never clicks.
  h.calls.length = 0
  h.state.approval = 'cancelled'
  const cancelled = await h.runner.run('clica em Salvar')

  assert.equal(cancelled.handled && !cancelled.ok && cancelled.error, 'quick_review_cancelled')
  assert.equal(h.calls.includes('click:Salvar'), false)

  // Pixels change between approval card and dispatch -> quick_stale_target, never clicks.
  h.calls.length = 0
  h.state.approval = 'approved'
  let captureCount = 0
  const staleHarness = makeHarness({
    captureRegion: async () => {
      captureCount += 1

      return makeGrid(captureCount === 1 ? 20 : 200)
    },
  })

  staleHarness.state.surfaceState = checkout
  const stale = await staleHarness.runner.run('clica em Salvar')

  assert.equal(stale.handled && !stale.ok && stale.error, 'quick_stale_target')
  assert.equal(staleHarness.calls.includes('click:Salvar'), false)

  // Ambiguous duplicate labels -> refused before approval card.
  h.calls.length = 0
  h.state.labels = [
    {
      text: 'Salvar',
      role: 'AXButton',
      rect: { x: 20, y: 30, width: 80, height: 28 },
      windowId: 101,
    },
    {
      text: 'Salvar',
      role: 'AXButton',
      rect: { x: 140, y: 30, width: 80, height: 28 },
      windowId: 101,
    },
  ]
  const ambiguous = await h.runner.run('clica em Salvar')

  assert.equal(ambiguous.handled && !ambiguous.ok && ambiguous.error, 'quick_ambiguous')
  assert.equal(h.calls.includes('approve:Salvar'), false)
})

test('a label click acts without asking, except at the fixed lock (MEP-1220)', async () => {
  const h = makeHarness()
  const ordinary = await h.runner.run('clica em Salvar')

  assert.equal(ordinary.handled && ordinary.ok, true)
  assert.deepEqual(h.calls, ['safetyCheck', 'readLabels', 'safetyCheck', 'click:Salvar'])

  for (const [label, title] of [
    ['Senha', 'Practice'],
    ['CVV', 'Practice'],
    ['Salvar', 'Mercado Pago'],
    ['Salvar', 'Cofre'],
  ]) {
    const locked = makeHarness()

    locked.state.labels = [
      {
        text: label,
        role: 'AXButton',
        rect: { x: 20, y: 30, width: 80, height: 28 },
        windowId: 101,
      },
    ]
    locked.state.surfaceState = { kind: 'allowed', surface: surface({ windowTitle: title }) }
    locked.state.approval = 'cancelled'
    const refused = await locked.runner.run(`clica em ${label}`)

    assert.equal(refused.handled && !refused.ok && refused.error, 'quick_review_cancelled', label)
    assert.ok(locked.calls.includes(`approve:${label}`), label)
    assert.equal(locked.calls.includes(`click:${label}`), false, label)
  }
})

test('repeat scroll remembers last direction in session and non-Mac OCR returns quick_unsupported', async () => {
  const h = makeHarness()

  // Repeat before any scroll returns quick_unknown.
  const noPrev = await h.runner.run('mais um pouco')

  assert.equal(noPrev.handled && !noPrev.ok && noPrev.error, 'quick_unknown')

  await h.runner.run('sobe uma página')
  const repeated = await h.runner.run('mais um pouco')

  assert.equal(repeated.handled && repeated.ok, true)
  assert.equal(h.calls.at(-1), 'scroll:up:page:1')

  // Ending clears last scroll memory.
  await h.runner.run('encerrar')
  const afterStop = await h.runner.run('mais um pouco')

  assert.equal(afterStop.handled && !afterStop.ok && afterStop.error, 'quick_unknown')

  // Non-macOS returns quick_unsupported for OCR label click (never fakes success).
  const winHarness = makeHarness({ platform: 'win32' })
  const unsupported = await winHarness.runner.run('clica em Salvar')

  assert.equal(unsupported.handled && !unsupported.ok && unsupported.error, 'quick_unsupported')
})
