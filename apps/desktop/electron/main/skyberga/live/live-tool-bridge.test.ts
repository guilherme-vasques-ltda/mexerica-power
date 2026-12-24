// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LIVE_TOOLS } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { makeLiveSnapshot } from './live-snapshot.ts'
import { actionOutcome, createLiveToolBridge } from './live-tool-bridge.ts'
import { toolInstructions, toolSchema } from './live-tools-schema.ts'
import { TOOL_REFUSALS } from './live-transport.ts'
import { directLine, liveStepText } from './live-step-copy.ts'
import type { LiveStepLine } from './live-step-copy.ts'

for (const tool of LIVE_TOOLS) {
  test(
    'Live routes ' + tool + ' to SessionController and binds execution to its grant',
    async () => {
      const write = tool === 'act' || tool === 'background'
      const grant: SkybergaGrant = {
        userId: 'owner',
        conversationId: 'chat',
        deviceId: 'mac',
        sessionId: 'session',
        generation: 1,
        mode: write ? tool : 'show',
      }
      const bounds = { x: 1, y: 1, width: 10, height: 10 }
      const snapshot = makeLiveSnapshot(
        grant,
        1,
        {
          provider: 'gemini_live',
          credentialSource: 'cloud',
          voiceEnabled: true,
          videoEnabled: false,
          maxFps: 0,
        },
        { speaking: false, muted: false, connecting: false, pause: null },
        { framesSent: 0, lastBargeInMs: 0 },
      )
      let allowAct = !write
      let generation = 1
      let calls = 0
      const bridge = createLiveToolBridge({
        context: () => ({
          grant: { ...grant, generation },
          allowAct,
          target: {
            appPid: 10,
            windowId: 20,
            appName: 'Test',
            redactedWindowTitle: null,
            snapshotId: 'main',
            bounds,
            scale: 1,
            displayId: 'screen',
            semantic: {
              role: 'AXWindow',
              redactedLabel: '',
              hierarchy: [],
              relativeBounds: bounds,
            },
          },
        }),
        submit: async (intent) => {
          assert.deepEqual(intent.grant, grant)
          assert.equal(intent.action, write ? 'click' : 'show')
          assert.equal(intent.target.windowId, 20)
          assert.equal(intent.target.semantic.redactedLabel, 'Save')
          calls++

          return { ok: true }
        },
      })
      const signal = new AbortController().signal
      const call = { id: 'tool-1', tool, input: { role: 'AXButton', label: 'Save' } }

      if (write)
        assert.deepEqual(await bridge(snapshot, grant, call, signal), {
          ok: false,
          reason: 'actions_disabled',
        })
      allowAct = true
      assert.deepEqual(await bridge(snapshot, grant, call, signal), { ok: true })
      assert.deepEqual(await bridge(snapshot, grant, call, signal), {
        ok: false,
        reason: 'already_handled',
      })
      assert.deepEqual(
        await bridge(
          snapshot,
          grant,
          { ...call, id: 'tool-2', input: { role: 'AXButton', label: 'Save', windowId: 200 } },
          signal,
        ),
        { ok: false, reason: 'invalid_request' },
      )
      // A long connection keeps working, and a recent call sent again still runs once.
      for (let i = 0; i < 300; i++)
        assert.deepEqual(
          await bridge(snapshot, grant, { ...call, id: 'long-' + String(i) }, signal),
          {
            ok: true,
          },
        )
      assert.deepEqual(await bridge(snapshot, grant, { ...call, id: 'long-200' }, signal), {
        ok: false,
        reason: 'already_handled',
      })
      assert.equal(calls, 301)
      generation++
      assert.deepEqual(await bridge(snapshot, grant, { ...call, id: 'stale' }, signal), {
        ok: false,
        reason: 'screen_unavailable',
      })
      assert.equal(calls, 301)
    },
  )
}

test('Live check reuses Phase 4 verification rules without generating input', async () => {
  const grant: SkybergaGrant = {
    userId: 'owner',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'show',
  }
  const bounds = { x: 1, y: 1, width: 100, height: 100 }
  const snapshot = makeLiveSnapshot(
    grant,
    1,
    {
      provider: 'gemini_live',
      credentialSource: 'cloud',
      voiceEnabled: true,
      videoEnabled: true,
      maxFps: 1,
    },
    { speaking: false, muted: false, connecting: false, pause: null },
    { framesSent: 1, lastBargeInMs: 0 },
  )
  const target = {
    appPid: 10,
    windowId: 20,
    appName: 'Test',
    redactedWindowTitle: null,
    snapshotId: 'main',
    bounds,
    scale: 1,
    displayId: 'screen',
    semantic: { role: 'AXWindow', redactedLabel: '', hierarchy: [], relativeBounds: bounds },
  }
  let submits = 0
  let evidence = {
    captureOk: true,
    treeTexts: ['Save', 'Cancel'] as readonly string[],
    afterModalOpen: false,
  }
  const bridge = createLiveToolBridge({
    context: () => ({ grant, allowAct: false, target }),
    submit: async () => {
      submits++

      return { ok: true }
    },
    verifyCheck: async () => evidence,
  })
  const signal = new AbortController().signal

  // Bare "Save" button without receipt is NEVER confirmed complete.
  assert.deepEqual(
    await bridge(
      snapshot,
      grant,
      { id: 'c1', tool: 'check', input: { role: 'AXButton', label: 'Save' } },
      signal,
    ),
    { ok: false, reason: 'not_found' },
  )
  // Visible receipt confirms Save check.
  evidence = { captureOk: true, treeTexts: ['Save', 'Saved'], afterModalOpen: false }
  assert.deepEqual(
    await bridge(
      snapshot,
      grant,
      { id: 'c2', tool: 'check', input: { role: 'AXButton', label: 'Save' } },
      signal,
    ),
    { ok: true },
  )
  // Unexpected modal dialog rejects check.
  evidence = { captureOk: true, treeTexts: ['Save', 'Saved'], afterModalOpen: true }
  assert.deepEqual(
    await bridge(
      snapshot,
      grant,
      { id: 'c3', tool: 'check', input: { role: 'AXButton', label: 'Save' } },
      signal,
    ),
    { ok: false, reason: 'not_found' },
  )
  // Capture failure rejects check.
  evidence = { captureOk: false, treeTexts: ['Saved'], afterModalOpen: false }
  assert.deepEqual(
    await bridge(
      snapshot,
      grant,
      { id: 'c4', tool: 'check', input: { role: 'AXButton', label: 'Save' } },
      signal,
    ),
    { ok: false, reason: 'not_found' },
  )
  // Strictly read-only: zero submit calls.
  assert.equal(submits, 0)
})

test('an act in a session that only shows is refused with show_mode, never sent', async () => {
  const grant: SkybergaGrant = {
    userId: 'owner',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'show',
  }
  const bounds = { x: 1, y: 1, width: 10, height: 10 }
  const snapshot = makeLiveSnapshot(
    grant,
    1,
    {
      provider: 'gemini_live',
      credentialSource: 'cloud',
      voiceEnabled: true,
      videoEnabled: false,
      maxFps: 0,
    },
    { speaking: false, muted: false, connecting: false, pause: null },
    { framesSent: 0, lastBargeInMs: 0 },
  )
  let submits = 0
  const bridge = createLiveToolBridge({
    context: () => ({
      grant,
      allowAct: true,
      target: {
        appPid: 10,
        windowId: 20,
        appName: 'Test',
        redactedWindowTitle: null,
        snapshotId: 'main',
        bounds,
        scale: 1,
        displayId: 'screen',
        semantic: { role: 'AXWindow', redactedLabel: '', hierarchy: [], relativeBounds: bounds },
      },
    }),
    submit: async () => {
      submits++

      return { ok: true }
    },
  })
  const signal = new AbortController().signal
  const call = { id: 'a1', tool: 'act' as const, input: { role: 'AXButton', label: 'Save' } }

  assert.deepEqual(await bridge(snapshot, grant, call, signal), { ok: false, reason: 'show_mode' })
  assert.equal(submits, 0)
})

test('a finished action becomes done or the closest plain reason', () => {
  assert.deepEqual(actionOutcome({ status: 'completed' }), { ok: true })
  const cases = {
    approval_expired: 'approval_expired',
    cancelled: 'cancelled',
    approval_invalid: 'cancelled',
    busy_human: 'person_busy',
    policy_denied: 'protected_app',
    forbidden_surface: 'protected_app',
    secure_input: 'protected_app',
    target_changed: 'target_changed',
    tap_lost: 'live_paused',
    stale_generation: 'live_paused',
    driver_error: 'failed',
    verification_failed: 'unconfirmed',
  } as const

  for (const [error, reason] of Object.entries(cases))
    assert.deepEqual(actionOutcome({ status: 'failed', error }), { ok: false, reason })
  // Cut in the middle by the person: part of the text may be there, so it is never written again blindly.
  assert.deepEqual(
    actionOutcome({ status: 'failed', error: 'busy_human', uncertainExecution: true }),
    { ok: false, reason: 'failed' },
  )
})

test('a Live act carries exactly one step: click, right click, typing or scrolling', async () => {
  const grant: SkybergaGrant = {
    userId: 'owner',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'act',
  }
  const bounds = { x: 1, y: 1, width: 10, height: 10 }
  const snapshot = makeLiveSnapshot(
    grant,
    1,
    {
      provider: 'gemini_live',
      credentialSource: 'cloud',
      voiceEnabled: true,
      videoEnabled: false,
      maxFps: 0,
    },
    { speaking: false, muted: false, connecting: false, pause: null },
    { framesSent: 0, lastBargeInMs: 0 },
  )
  const sent: { action: string; args: unknown; role: string; label: string }[] = []
  const bridge = createLiveToolBridge({
    context: () => ({
      grant,
      allowAct: true,
      target: {
        appPid: 10,
        windowId: 20,
        appName: 'Test',
        redactedWindowTitle: null,
        snapshotId: 'main',
        bounds,
        scale: 1,
        displayId: 'screen',
        semantic: { role: 'AXWindow', redactedLabel: '', hierarchy: [], relativeBounds: bounds },
      },
    }),
    submit: async (intent) => {
      sent.push({
        action: intent.action,
        args: intent.args,
        role: intent.target.semantic.role,
        label: intent.target.semantic.redactedLabel,
      })

      return { ok: true }
    },
  })
  const signal = new AbortController().signal
  let id = 0
  const act = (input: object) =>
    bridge(snapshot, grant, { id: 'a' + String(++id), tool: 'act', input }, signal)

  assert.deepEqual(await act({ role: 'AXButton', label: 'Save' }), { ok: true })
  assert.deepEqual(await act({ role: 'AXButton', label: 'Save', action: 'right_click' }), {
    ok: true,
  })
  assert.deepEqual(
    await act({ role: 'AXTextField', label: 'Subject', action: 'type', text: 'Olá, tudo bem?' }),
    { ok: true },
  )
  assert.deepEqual(await act({ role: 'AXTextArea', action: 'type', text: 'um\ndois' }), {
    ok: true,
  })
  assert.deepEqual(
    await act({ role: 'AXScrollArea', label: 'Inbox', action: 'scroll', direction: 'down' }),
    {
      ok: true,
    },
  )
  assert.deepEqual(sent, [
    { action: 'click', args: { button: 'left' }, role: 'AXButton', label: 'Save' },
    { action: 'click', args: { button: 'right' }, role: 'AXButton', label: 'Save' },
    {
      action: 'type_text',
      args: { text: 'Olá, tudo bem?' },
      role: 'AXTextField',
      label: 'Subject',
    },
    { action: 'type_text', args: { text: 'um\ndois' }, role: 'AXTextArea', label: '' },
    {
      action: 'scroll',
      args: { direction: 'down', amount: 3 },
      role: 'AXScrollArea',
      label: 'Inbox',
    },
  ])
  const malformed = [
    { role: 'AXTextField', label: 'Subject', action: 'type' },
    { role: 'AXTextArea', label: 'Body', action: 'type', text: 'tab\there' },
    { role: 'AXButton', action: 'click' },
    { role: 'AXTextField', label: 'Subject', action: 'type', text: 'line\nbreak' },
    { role: 'AXTextField', label: 'Subject', action: 'type', text: 'x'.repeat(2001) },
    { role: 'AXButton', label: 'Save', action: 'click', text: 'extra' },
    { role: 'AXScrollArea', label: 'Inbox', action: 'scroll', direction: 'left' },
    { role: 'AXScrollArea', label: 'Inbox', action: 'scroll', direction: 'down', amount: 11 },
    { role: 'AXButton', label: 'Save', action: 'press_key' },
    { role: 'Button', label: 'Save' },
  ]

  for (const input of malformed)
    assert.deepEqual(
      await act(input),
      { ok: false, reason: 'invalid_request' },
      JSON.stringify(input),
    )
  assert.equal(sent.length, 5)
  // A read tool never takes a step.
  assert.deepEqual(
    await bridge(
      snapshot,
      grant,
      { id: 'f1', tool: 'find', input: { role: 'AXButton', label: 'Save', action: 'click' } },
      signal,
    ),
    { ok: false, reason: 'invalid_request' },
  )
})

test('the write tools tell the model every step, show a selector and a note, draw its shapes, the rest a selector', () => {
  for (const tool of toolSchema) {
    const keys = Object.keys(tool.parameters.properties).sort()

    if (tool.name === 'act' || tool.name === 'background')
      assert.deepEqual(keys, [
        'action',
        'amount',
        'app',
        'direction',
        'keys',
        'label',
        'role',
        'text',
        'url',
      ])
    else if (tool.name === 'ask_bot') assert.deepEqual(keys, [])
    else if (tool.name === 'draw') assert.deepEqual(keys, ['shapes'])
    else if (tool.name === 'show') assert.deepEqual(keys, ['label', 'note', 'role'])
    else assert.deepEqual(keys, ['label', 'role'])
  }
})

test('Live keys, window scroll, apps and web addresses go to main, never to a control', async () => {
  const grant: SkybergaGrant = {
    userId: 'owner',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'act',
  }
  const bounds = { x: 1, y: 1, width: 10, height: 10 }
  const snapshot = makeLiveSnapshot(
    grant,
    1,
    {
      provider: 'gemini_live',
      credentialSource: 'cloud',
      voiceEnabled: true,
      videoEnabled: false,
      maxFps: 0,
    },
    { speaking: false, muted: false, connecting: false, pause: null },
    { framesSent: 0, lastBargeInMs: 0 },
  )
  let mode: SkybergaGrant['mode'] = 'act'
  let empty = false
  let submits = 0
  const steps: unknown[] = []
  const lines: LiveStepLine[] = []
  const bridge = createLiveToolBridge({
    step: (_grant, line) => lines.push(line),
    context: () => ({
      grant: { ...grant, mode },
      allowAct: true,
      target: empty
        ? null
        : {
            appPid: 10,
            windowId: 20,
            appName: 'Test',
            redactedWindowTitle: null,
            snapshotId: 'main',
            bounds,
            scale: 1,
            displayId: 'screen',
            semantic: {
              role: 'AXWindow',
              redactedLabel: '',
              hierarchy: [],
              relativeBounds: bounds,
            },
          },
    }),
    submit: async () => {
      submits++

      return { ok: true }
    },
    direct: async (step, current) => {
      assert.deepEqual(current, { ...grant, mode })
      steps.push(step)

      return { ok: true }
    },
  })
  const signal = new AbortController().signal
  let id = 0
  const call = (input: object, tool: 'act' | 'background' = 'act') =>
    bridge(snapshot, { ...grant, mode }, { id: 'd' + String(++id), tool, input }, signal)
  const valid = [
    { action: 'keys', keys: 'return' },
    { action: 'keys', keys: 'cmd+q' },
    { action: 'window_scroll', direction: 'down' },
    { action: 'open_app', app: 'Safari' },
    { action: 'switch_app', app: 'com.apple.Safari' },
    { action: 'open_url', url: 'https://example.com' },
  ]

  for (const input of valid)
    assert.deepEqual(await call(input), { ok: true }, JSON.stringify(input))
  assert.deepEqual(steps, [
    { action: 'keys', keys: 'return' },
    { action: 'keys', keys: 'cmd+q' },
    { action: 'window_scroll', direction: 'down', amount: 3 },
    { action: 'open_app', app: 'Safari' },
    { action: 'switch_app', app: 'com.apple.Safari' },
    { action: 'open_url', url: 'https://example.com' },
  ])
  assert.deepEqual(
    lines.map((line) => liveStepText(line, 'pt-BR')),
    [
      'Apertando ↩',
      'Pronto',
      'Apertando ⌘Q',
      'Pronto',
      'Rolando…',
      'Pronto',
      'Abrindo Safari',
      'Pronto',
      'Indo para com.apple.Safari',
      'Pronto',
      'Abrindo site…',
      'Pronto',
    ],
  )
  assert.doesNotMatch(JSON.stringify(lines), /example\.com/)
  const malformed = [
    { action: 'keys', keys: 'ctrl+cmd+q' },
    { action: 'keys', keys: 'cmd+shift+q' },
    { action: 'keys', keys: 'cmd+opt+escape' },
    { action: 'keys', keys: 'return', role: 'AXButton', label: 'Send' },
    { action: 'keys' },
    { action: 'window_scroll', direction: 'left' },
    { action: 'window_scroll', direction: 'up', amount: 11 },
    { action: 'open_app', app: 'Safari\nrm' },
    { action: 'open_url', url: 'https://example.com', text: 'x' },
  ]

  for (const input of malformed)
    assert.deepEqual(
      await call(input),
      { ok: false, reason: 'invalid_request' },
      JSON.stringify(input),
    )
  assert.deepEqual(
    await bridge(
      snapshot,
      grant,
      { id: 'f9', tool: 'find', input: { action: 'keys', keys: 'return' } },
      signal,
    ),
    { ok: false, reason: 'invalid_request' },
  )
  empty = true
  for (const input of valid)
    assert.deepEqual(
      await call(input),
      input.action === 'keys' || input.action === 'window_scroll'
        ? { ok: false, reason: 'screen_unavailable' }
        : { ok: true },
      JSON.stringify(input),
    )
  assert.deepEqual(await call({ role: 'AXButton', label: 'Save' }), {
    ok: false,
    reason: 'screen_unavailable',
  })
  empty = false
  mode = 'show'
  assert.deepEqual(await call({ action: 'keys', keys: 'return' }), {
    ok: false,
    reason: 'show_mode',
  })
  assert.equal(steps.length, valid.length + 3)
  assert.equal(submits, 0)
})

test('the model hears what every refusal means, and locked and act_only come with a sentence to say', () => {
  for (const reason of TOOL_REFUSALS.filter(
    (r) => !['invalid_request', 'already_handled', 'target_changed', 'failed'].includes(r),
  ))
    assert.match(toolInstructions, new RegExp(`\\b${reason} means`), reason)
  assert.match(
    toolInstructions,
    /locked means [^;]*"I stopped: this is a payment \(or Vault\) screen\. This part is yours\." in the language the user speaks/,
  )
  assert.match(
    toolInstructions,
    /act_only means [^;]*"I can only press keys or scroll in Act; switch this session to Act\." in the language the user speaks/,
  )
})

test('locked and act_only reach the step line as plain sentences, and keys as signs', () => {
  assert.equal(
    liveStepText({ kind: 'failed', reason: 'locked' }, 'pt-BR'),
    'Parei: é uma tela de pagamento ou do Cofre. Essa parte é com você.',
  )
  assert.equal(
    liveStepText({ kind: 'failed', reason: 'act_only' }, 'pt-BR'),
    'Teclas e rolagem só no modo Agir.',
  )
  assert.equal(liveStepText(directLine({ action: 'keys', keys: 'cmd+l' }), 'pt-BR'), 'Apertando ⌘L')
  assert.equal(
    liveStepText(directLine({ action: 'keys', keys: 'ctrl+shift+tab' }), 'en'),
    'Pressing ⌃⇧⇥',
  )
})

test('in Act with the apps switch off, Live sees but every tool says why it does not act', async () => {
  const grant: SkybergaGrant = {
    userId: 'owner',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'act',
  }
  const bounds = { x: 1, y: 1, width: 10, height: 10 }
  const snapshot = makeLiveSnapshot(
    grant,
    1,
    {
      provider: 'openai_realtime',
      credentialSource: 'byok',
      voiceEnabled: true,
      videoEnabled: true,
      maxFps: 1,
    },
    { speaking: false, muted: false, connecting: false, pause: null },
    { framesSent: 0, lastBargeInMs: 0 },
  )
  let submitted = 0
  const bridge = createLiveToolBridge({
    context: () => ({
      grant,
      allowAct: true,
      appsOff: true,
      target: {
        appPid: 10,
        windowId: 20,
        appName: 'Test',
        redactedWindowTitle: null,
        snapshotId: 'main',
        bounds,
        scale: 1,
        displayId: 'screen',
        semantic: { role: 'AXWindow', redactedLabel: '', hierarchy: [], relativeBounds: bounds },
      },
    }),
    submit: async () => {
      submitted++

      return { ok: true }
    },
  })
  const signal = new AbortController().signal

  for (const tool of ['act', 'show'] as const)
    assert.deepEqual(
      await bridge(
        snapshot,
        grant,
        { id: 'apps-' + tool, tool, input: { role: 'AXButton', label: 'Save' } },
        signal,
      ),
      { ok: false, reason: 'apps_off' },
    )
  assert.equal(submitted, 0)
  assert.match(toolInstructions, /apps_off means/)
  assert.equal(
    liveStepText({ kind: 'failed', reason: 'apps_off' }, 'pt-BR'),
    'Para agir, ligue “Abrir e usar apps” em Configurações do computador.',
  )
})

test('a step whose control was never chosen is not reported as one that may have happened', () => {
  for (const error of ['consent_required', 'budget_exhausted', 'cloud_unavailable'])
    assert.deepEqual(actionOutcome({ status: 'failed', error }), {
      ok: false,
      reason: 'target_changed',
    })
  assert.deepEqual(actionOutcome({ status: 'failed', error: 'driver_error' }), {
    ok: false,
    reason: 'failed',
  })
})
